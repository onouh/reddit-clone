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

/**
 * Pure helper computing the exact vote state transition and net score delta.
 * Exported separately so unit tests can verify transition math without a DB.
 *
 * Rules:
 * - requestedValue === 0 removes any existing vote (nextValue = 0).
 * - requestedValue === prevValue toggles off the existing vote (nextValue = 0).
 * - Otherwise sets vote to requestedValue (-1 or 1).
 * - delta = nextValue - prevValue (always in [-2, -1, 0, 1, 2]).
 *
 * @param {number} prevValue - Current persisted vote (-1, 0, or 1)
 * @param {number} requestedValue - Incoming requested vote (-1, 0, or 1)
 * @returns {{ prevValue: number, nextValue: number, delta: number, action: 'create'|'update'|'delete'|'noop' }}
 */
function computeVoteTransition(prevValue, requestedValue) {
  const prev = prevValue === 1 ? 1 : prevValue === -1 ? -1 : 0;

  if (!Number.isInteger(requestedValue) || !VALID_VOTE_VALUES.has(requestedValue)) {
    throw new AppError('Vote value must be -1, 0, or 1.', 400, 'INVALID_VOTE_VALUE');
  }

  let nextValue;
  if (requestedValue === 0 || requestedValue === prev) {
    nextValue = 0;
  } else {
    nextValue = requestedValue;
  }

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

/**
 * Casts, flips, or removes a vote inside a MongoDB ACID transaction using
 * snapshot isolation and majority write concern, with bounded retries for
 * write conflicts, transient transaction errors, unknown commit results, and
 * unique-index duplicate-key races.
 */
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

  let lastError = null;

  for (let attempt = 0; attempt < MAX_TXN_RETRIES; attempt += 1) {
    const session = await mongoose.startSession();
    let result = null;

    try {
      await session.withTransaction(async () => {
        // 1. Read target inside the snapshot transaction
        const selectFields =
          targetType === 'Post'
            ? '_id author community score status createdAt hotScore'
            : '_id author post score status createdAt';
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

        // 2. Read existing vote inside the same snapshot transaction
        const existingVote = await Vote.findOne({
          user: userObjectId,
          targetType,
          targetId: targetObjectId,
        }).session(session);

        // 3. Compute exact transition and delta (-2..+2)
        const transition = computeVoteTransition(
          existingVote ? existingVote.value : 0,
          value
        );

        // 4. Upsert/delete vote document enforcing unique (user, targetType, targetId)
        if (transition.action === 'create') {
          await Vote.create(
            [
              {
                user: userObjectId,
                targetType,
                targetId: targetObjectId,
                value: transition.nextValue,
              },
            ],
            { session }
          );
        } else if (transition.action === 'update') {
          existingVote.value = transition.nextValue;
          await existingVote.save({ session });
        } else if (transition.action === 'delete') {
          await Vote.deleteOne({ _id: existingVote._id }, { session });
        }

        let updatedScore = target.score || 0;
        let updatedHotScore = targetType === 'Post' ? (target.hotScore || 0) : undefined;

        // 5. Atomically apply score, hotScore (for Posts), and author karma delta
        if (transition.delta !== 0) {
          const updatedTarget = await TargetModel.findOneAndUpdate(
            { _id: targetObjectId },
            { $inc: { score: transition.delta } },
            { new: true, session }
          );

          updatedScore = updatedTarget ? updatedTarget.score : updatedScore + transition.delta;

          if (targetType === 'Post') {
            updatedHotScore = computeHotScore(
              updatedScore,
              updatedTarget ? updatedTarget.createdAt : target.createdAt
            );
            await Post.updateOne(
              { _id: targetObjectId },
              { $set: { hotScore: updatedHotScore } },
              { session }
            );
          }

          if (target.author) {
            await User.updateOne(
              { _id: target.author },
              { $inc: { [karmaField]: transition.delta } },
              { session }
            );
          }
        }

        result = {
          targetType,
          targetId: targetObjectId.toString(),
          score: updatedScore,
          userVote: transition.nextValue,
          prevValue: transition.prevValue,
          delta: transition.delta,
          ...(targetType === 'Post' ? { hotScore: updatedHotScore } : {}),
        };
      }, txOptions);

      return result;
    } catch (err) {
      lastError = err;

      if (isRetryableVoteError(err) && attempt < MAX_TXN_RETRIES - 1) {
        const backoffMs = 15 * (attempt + 1) + Math.floor(Math.random() * 25);
        await sleep(backoffMs);
        continue;
      }

      if (isRetryableVoteError(err)) {
        throw new AppError(
          'Could not record vote due to concurrent updates. Please try again.',
          409,
          'VOTE_CONFLICT'
        );
      }

      throw err;
    } finally {
      await session.endSession();
    }
  }

  throw lastError || new AppError('Vote failed after maximum retries.', 409, 'VOTE_CONFLICT');
}

module.exports = {
  MAX_TXN_RETRIES,
  computeVoteTransition,
  isRetryableVoteError,
  castVote,
};
