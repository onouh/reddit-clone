const mongoose = require('mongoose');
const Report = require('../models/Report');
const Community = require('../models/Community');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const { generateModAssist } = require('../services/aiService');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

function ensureValidObjectId(id, label = 'ID') {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(`Invalid ${label}.`, 400, 'INVALID_ID');
  }
}

function isUserModerator(community, userId) {
  if (!community || !userId || !Array.isArray(community.moderators)) {
    return false;
  }
  return community.moderators.some((mod) => {
    const idStr = mod && mod._id ? mod._id.toString() : mod?.toString?.();
    return idStr === userId;
  });
}

function tryCreateNotification(payload) {
  try {
    const notificationService = require('../services/notificationService');
    if (notificationService && typeof notificationService.createNotification === 'function') {
      notificationService.createNotification(payload).catch((err) => {
        console.warn('[reportController] Notification failed:', err?.message || 'error');
      });
    }
  } catch {
    // notificationService may not be loaded yet in partial environments
  }
}

async function resolveCommunityForMod(nameParam, userId) {
  const nameLower = String(nameParam || '').trim().toLowerCase();
  const community = await Community.findOne({ nameLower })
    .select('_id name moderators rules')
    .lean();

  if (!community) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }
  if (!isUserModerator(community, userId)) {
    throw new AppError('Only community moderators can access moderation reports.', 403, 'MOD_REQUIRED');
  }
  return community;
}

const createReport = asyncHandler(async (req, res) => {
  const { targetType, targetId } = req.body;
  const reason = String(req.body.reason || '').trim().slice(0, 500);

  if (targetType !== 'Post' && targetType !== 'Comment') {
    throw new AppError('targetType must be "Post" or "Comment".', 400, 'INVALID_TARGET_TYPE');
  }
  ensureValidObjectId(targetId, 'targetId');

  if (reason.length < 3) {
    throw new AppError('Please provide a report reason (at least 3 characters).', 400, 'VALIDATION_ERROR');
  }

  let communityId = null;
  let targetObjectId = null;

  if (targetType === 'Post') {
    const post = await Post.findById(targetId).select('_id community status').lean();
    if (!post) {
      throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
    }
    if (post.status !== 'active') {
      throw new AppError('Cannot report a removed post.', 409, 'TARGET_INACTIVE');
    }
    communityId = post.community;
    targetObjectId = post._id;
  } else {
    const comment = await Comment.findById(targetId).select('_id post status').lean();
    if (!comment) {
      throw new AppError('Comment not found.', 404, 'COMMENT_NOT_FOUND');
    }
    if (comment.status !== 'active') {
      throw new AppError('Cannot report a deleted or removed comment.', 409, 'TARGET_INACTIVE');
    }
    const parentPost = await Post.findById(comment.post).select('_id community').lean();
    if (!parentPost) {
      throw new AppError('Parent post not found.', 404, 'POST_NOT_FOUND');
    }
    communityId = parentPost.community;
    targetObjectId = comment._id;
  }

  // Prevent duplicate open report by same user on same target
  const existing = await Report.findOne({
    reporter: req.user._id,
    targetType,
    targetId: targetObjectId,
    status: 'open',
  })
    .select('_id')
    .lean();

  if (existing) {
    throw new AppError('You already have an open report for this item.', 409, 'REPORT_EXISTS');
  }

  const report = await Report.create({
    community: communityId,
    reporter: req.user._id,
    targetType,
    targetId: targetObjectId,
    reason,
    status: 'open',
  });

  return res.status(201).json({
    report: {
      ...report.toJSON(),
      id: report._id.toString(),
    },
  });
});

const listCommunityReports = asyncHandler(async (req, res) => {
  const community = await resolveCommunityForMod(req.params.name, req.user.id);
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 50 });

  const statusParam = String(req.query.status || 'open').toLowerCase();
  const filter = { community: community._id };
  if (statusParam === 'open' || statusParam === 'resolved' || statusParam === 'dismissed') {
    filter.status = statusParam;
  }

  const [reports, totalItems] = await Promise.all([
    Report.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('reporter', '_id username displayName avatarFileId')
      .populate('resolvedBy', '_id username displayName')
      .lean(),
    Report.countDocuments(filter),
  ]);

  const postIds = [];
  const commentIds = [];
  for (const r of reports) {
    if (r.targetType === 'Post') postIds.push(r.targetId);
    else if (r.targetType === 'Comment') commentIds.push(r.targetId);
  }

  const [posts, comments] = await Promise.all([
    postIds.length
      ? Post.find({ _id: { $in: postIds } })
          .select('_id title body type status author community createdAt')
          .populate('author', '_id username displayName')
          .lean()
      : [],
    commentIds.length
      ? Comment.find({ _id: { $in: commentIds } })
          .select('_id body post status author createdAt')
          .populate('author', '_id username displayName')
          .lean()
      : [],
  ]);

  const postMap = new Map(posts.map((p) => [p._id.toString(), p]));
  const commentMap = new Map(comments.map((c) => [c._id.toString(), c]));

  const items = reports.map((r) => {
    const targetKey = r.targetId.toString();
    const target = r.targetType === 'Post' ? postMap.get(targetKey) || null : commentMap.get(targetKey) || null;
    return {
      ...r,
      id: r._id.toString(),
      target,
    };
  });

  return res.status(200).json({
    community: community.name,
    items,
    pagination: buildPagination(page, limit, totalItems),
  });
});

const resolveReport = asyncHandler(async (req, res) => {
  const community = await resolveCommunityForMod(req.params.name, req.user.id);
  const { reportId } = req.params;
  ensureValidObjectId(reportId, 'report ID');

  const status = String(req.body.status || '').toLowerCase();
  if (status !== 'resolved' && status !== 'dismissed') {
    throw new AppError('status must be "resolved" or "dismissed".', 400, 'VALIDATION_ERROR');
  }

  const resolutionAction =
    req.body.resolutionAction !== undefined
      ? String(req.body.resolutionAction).trim().slice(0, 200)
      : status === 'dismissed'
        ? 'dismiss'
        : 'keep';

  const report = await Report.findOne({ _id: reportId, community: community._id });
  if (!report) {
    throw new AppError('Report not found in this community.', 404, 'REPORT_NOT_FOUND');
  }

  if (status === 'resolved' && resolutionAction.toLowerCase() === 'remove') {
    if (report.targetType === 'Post') {
      const removedPost = await Post.findOneAndUpdate(
        { _id: report.targetId, community: community._id, status: 'active' },
        {
          $set: {
            status: 'removed',
            removedBy: req.user._id,
            aiSummary: null,
            aiSummaryHash: null,
            aiSummaryGeneratedAt: null,
            aiSummaryProvider: null,
          },
        },
        { new: true }
      ).select('_id title author');

      if (removedPost && removedPost.author && removedPost.author.toString() !== req.user.id) {
        tryCreateNotification({
          recipient: removedPost.author,
          actor: req.user._id,
          type: 'mod_action',
          title: `Your post in r/${community.name} was removed`,
          body: `Removed by moderator following report review: ${report.reason}`.slice(0, 240),
          link: `/r/${community.name}/posts/${removedPost._id}`,
          post: removedPost._id,
        });
      }
    } else if (report.targetType === 'Comment') {
      // Defense-in-depth: confirm the reported comment's parent post belongs to this community
      const targetComment = await Comment.findById(report.targetId).select('_id post').lean();
      const parentPost = targetComment
        ? await Post.findOne({ _id: targetComment.post, community: community._id }).select('_id').lean()
        : null;

      if (!targetComment || !parentPost) {
        throw new AppError('Reported comment does not belong to this community.', 404, 'COMMENT_NOT_FOUND');
      }

      const removedComment = await Comment.findOneAndUpdate(
        { _id: report.targetId, status: 'active' },
        {
          $set: {
            status: 'removed',
            body: '[removed by moderator]',
            removedBy: req.user._id,
            editedAt: null,
          },
        },
        { new: true }
      ).select('_id post author');

      if (removedComment) {
        await Post.updateOne(
          { _id: removedComment.post, commentCount: { $gt: 0 } },
          { $inc: { commentCount: -1 } }
        );
        if (removedComment.author && removedComment.author.toString() !== req.user.id) {
          tryCreateNotification({
            recipient: removedComment.author,
            actor: req.user._id,
            type: 'mod_action',
            title: `Your comment in r/${community.name} was removed`,
            body: `Removed by moderator following report review: ${report.reason}`.slice(0, 240),
            link: `/r/${community.name}/posts/${removedComment.post}`,
            post: removedComment.post,
            comment: removedComment._id,
          });
        }
      }
    }
  }

  report.status = status;
  report.resolvedBy = req.user._id;
  report.resolutionAction = resolutionAction;
  await report.save();

  return res.status(200).json({
    report: {
      ...report.toJSON(),
      id: report._id.toString(),
    },
  });
});

const assistReport = asyncHandler(async (req, res) => {
  const community = await resolveCommunityForMod(req.params.name, req.user.id);
  const { reportId } = req.params;
  ensureValidObjectId(reportId, 'report ID');

  const report = await Report.findOne({ _id: reportId, community: community._id });
  if (!report) {
    throw new AppError('Report not found in this community.', 404, 'REPORT_NOT_FOUND');
  }

  if (report.aiAssistCache && report.aiAssistCache.suggestedAction && report.aiAssistCache.rationale) {
    return res.status(200).json({
      assist: report.aiAssistCache,
      provider: report.aiAssistCache.provider || 'local-extractive',
      cached: true,
    });
  }

  let targetTitle = '';
  let targetBody = '';

  if (report.targetType === 'Post') {
    const post = await Post.findById(report.targetId).select('title body').lean();
    if (post) {
      targetTitle = post.title || '';
      targetBody = post.body || '';
    }
  } else {
    const comment = await Comment.findById(report.targetId).select('body').lean();
    if (comment) {
      targetBody = comment.body || '';
    }
  }

  const assist = await generateModAssist({
    targetType: report.targetType,
    targetTitle,
    targetBody,
    reason: report.reason,
    rules: community.rules || [],
  });

  report.aiAssistCache = assist;
  report.markModified('aiAssistCache');
  await report.save();

  return res.status(200).json({
    assist,
    provider: assist.provider,
    cached: false,
  });
});

module.exports = {
  createReport,
  listCommunityReports,
  resolveReport,
  assistReport,
};
