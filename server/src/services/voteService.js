const mongoose = require('mongoose');
const Vote = require('../models/Vote');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Community = require('../models/Community');
const User = require('../models/User');
const { computeHotScore } = require('../utils/hotScore');
const { AppError } = require('../middleware/errorHandler');

const MAX_TXN_RETRIES = 8;
const VALID_TARGET_TYPES = new Set(['Post', 'Comment']);
const VALID_VOTE_VALUES = new Set([-1, 0, 1]);

// An identical request is a no-op. Only an explicit zero removes a vote.
function computeVoteTransition(prevValue, requestedValue) {
  const prev = prevValue === 1 ? 1 : prevValue === -1 ? -1 : 0;
  if (!VALID_VOTE_VALUES.has(requestedValue)) {
    throw new AppError('Vote value must be -1, 0, or 1.', 400, 'INVALID_VOTE_VALUE');
  }

  const nextValue = requestedValue;
  const delta = nextValue - prev;

  let action = 'noop';
  if (prev === 0 && nextValue !== 0) {
    action = 'create';
  } else if (prev !== 0 && nextValue === 0) {
    action = 'delete';
  } else if (prev !== nextValue) {
    action = 'update';
  }

  return {
    prevValue: prev,
    nextValue,
    delta,
    action,
  };
}

function hasErrorLabel(err, label) {
  if (!err) {
    return false;
  }
  if (typeof err.hasErrorLabel === 'function' && err.hasErrorLabel(label)) {
    return true;
  }
  if (Array.isArray(err.errorLabels) && err.errorLabels.includes(label)) {
    return true;
  }
  return false;
}

function isRetryableVoteError(err) {
  if (!err || err.isOperational) {
    return false;
  }
  return (
    hasErrorLabel(err, 'TransientTransactionError') ||
    hasErrorLabel(err, 'UnknownTransactionCommitResult') ||
    err.code === 112 || // WriteConflict
    err.code === 11000 || // Unique index race on (user, targetType, targetId)
    err.codeName === 'WriteConflict'
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toObjectId(value, label) {
  if (value instanceof mongoose.Types.ObjectId) {
    return value;
  }
  if (typeof value === 'string' && mongoose.isValidObjectId(value)) {
    return new mongoose.Types.ObjectId(value);
  }
  throw new AppError(`Invalid ${label}.`, 400, 'INVALID_ID');
}

// MongoDB returns the pre-image of the very write that claimed this key.
// Preserve the entire document (including timestamps) on a duplicate request.
async function writeVote(key, value, session) {
  if (value === 0) {
    return Vote.findOneAndDelete(key, { session }).lean();
  }
  return Vote.findOneAndUpdate(
    key,
    [{
      $replaceWith: {
        $cond: [
          { $eq: ['$value', value] },
          '$$ROOT',
          {
            $mergeObjects: [
              '$$ROOT',
              // Supply the legacy unique key on inserts only.
              { $cond: [{ $eq: [{ $type: '$value' }, 'missing'] }, { userId: '$user' }, {}] },
              {
                value,
                createdAt: { $ifNull: ['$createdAt', '$$NOW'] },
                updatedAt: '$$NOW',
              },
            ],
          },
        ],
      },
    }],
    { upsert: true, returnDocument: 'before', timestamps: false, session }
  ).lean();
}

async function castVote({ userId, targetType, targetId, value }) {
  if (!VALID_TARGET_TYPES.has(targetType)) {
    throw new AppError('targetType must be "Post" or "Comment".', 400, 'INVALID_TARGET_TYPE');
  }

  if (typeof value !== 'number' || !Number.isInteger(value) || !VALID_VOTE_VALUES.has(value)) {
    throw new AppError('value must be the integer -1, 0, or 1.', 400, 'INVALID_VOTE_VALUE');
  }

  const userObjectId = toObjectId(userId, 'userId');
  const targetObjectId = toObjectId(targetId, 'targetId');

  const TargetModel = targetType === 'Post' ? Post : Comment;
  const karmaField = targetType === 'Post' ? 'postKarma' : 'commentKarma';

  const txOptions = {
    readPreference: 'primary',
    readConcern: { level: 'snapshot' },
    writeConcern: { w: 'majority' },
  };

  for (let attempt = 0; attempt < MAX_TXN_RETRIES; attempt += 1) {
    const session = await mongoose.startSession();
    try {
      return await session.withTransaction(async () => {
        // 1. Read target inside the snapshot transaction
        const selectFields =
          targetType === 'Post'
            ? '_id author community score voteVersion status createdAt hotScore'
            : '_id author post score voteVersion status createdAt';
        const target = await TargetModel.findById(targetObjectId)
          .select(selectFields)
          .session(session);

        if (!target) {
          throw new AppError(`${targetType} not found.`, 404, 'TARGET_NOT_FOUND');
        }

        if (target.status !== 'active') {
          throw new AppError(
            `Cannot vote on a ${target.status} ${targetType.toLowerCase()}.`,
            409,
            'TARGET_INACTIVE'
          );
        }

        // 1b. Block voting by users banned from the target's community
        let communityId = targetType === 'Post' ? target.community : null;
        if (targetType === 'Comment' && target.post) {
          const parentPost = await Post.findById(target.post)
            .select('community')
            .session(session);
          communityId = parentPost ? parentPost.community : null;
        }
        if (communityId) {
          const community = await Community.findById(communityId)
            .select('bannedUsers')
            .session(session);
          if (
            community &&
            Array.isArray(community.bannedUsers) &&
            community.bannedUsers.some((id) => String(id) === userObjectId.toString())
          ) {
            throw new AppError(
              'You are banned from voting in this community.',
              403,
              'BANNED_FROM_COMMUNITY'
            );
          }
        }

        const key = { user: userObjectId, targetType, targetId: targetObjectId };
        const previous = await writeVote(key, value, session);
        const transition = computeVoteTransition(previous?.value ?? 0, value);

        let updatedScore = target.score || 0;
        let voteVersion = target.voteVersion || 0;
        let updatedHotScore = targetType === 'Post' ? (target.hotScore || 0) : undefined;

        if (transition.delta !== 0) {
          // A concurrent target write invalidates this snapshot and retries the
          // entire transaction, including the previous vote and hot score.
          const update = { $inc: { score: transition.delta, voteVersion: 1 } };
          if (targetType === 'Post') {
            updatedHotScore = computeHotScore(updatedScore + transition.delta, target.createdAt);
            update.$set = { hotScore: updatedHotScore };
          }
          const updatedTarget = await TargetModel.findByIdAndUpdate(targetObjectId, update, {
            new: true, session, select: 'score voteVersion',
          });
          updatedScore = updatedTarget.score;
          voteVersion = updatedTarget.voteVersion;

          if (target.author) {
            await User.updateOne(
              { _id: target.author },
              { $inc: { [karmaField]: transition.delta } },
              { session }
            );
          }
        }

        return {
          targetType,
          targetId: targetObjectId.toString(),
          score: updatedScore,
          voteVersion,
          userVote: transition.nextValue,
          prevValue: transition.prevValue,
          delta: transition.delta,
          ...(targetType === 'Post' ? { hotScore: updatedHotScore } : {}),
        };
      }, txOptions);
    } catch (err) {
      // The driver retries commit. Replaying an ambiguous transaction could
      // overwrite a later selection from another tab.
      if (hasErrorLabel(err, 'UnknownTransactionCommitResult')) {
        throw new AppError('Vote outcome is uncertain. Refresh to verify.', 503, 'VOTE_COMMIT_UNKNOWN');
      }
      if (!isRetryableVoteError(err)) throw err;
      if (attempt < MAX_TXN_RETRIES - 1) {
        await sleep(15 * (attempt + 1) + Math.floor(Math.random() * 25));
      }
    } finally {
      await session.endSession();
    }
  }

  throw new AppError('Could not record vote due to concurrent updates. Please retry.', 409, 'VOTE_CONFLICT');
}

module.exports = {
  MAX_TXN_RETRIES,
  computeVoteTransition,
  isRetryableVoteError,
  castVote,
};
