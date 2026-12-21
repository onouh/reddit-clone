const mongoose = require('mongoose');
const Comment = require('../models/Comment');
const Post = require('../models/Post');
const Community = require('../models/Community');
const Vote = require('../models/Vote');
const { buildCommentTree, serializeCommentAuthor } = require('../services/commentTreeService');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const MAX_COMMENT_DEPTH = 12;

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

function isUserBanned(community, userId) {
  if (!community || !userId || !Array.isArray(community.bannedUsers)) {
    return false;
  }
  return community.bannedUsers.some((id) => id.toString() === userId);
}

function tryCreateNotification(payload) {
  try {
    const notificationService = require('../services/notificationService');
    if (notificationService && typeof notificationService.createNotification === 'function') {
      notificationService.createNotification(payload).catch((err) => {
        console.warn('[commentController] Notification failed:', err?.message || 'error');
      });
    }
  } catch {
    // notificationService may not be loaded yet in partial environments
  }
}

function buildHiddenStub(comment) {
  const status = comment.status === 'removed' ? 'removed' : 'deleted';
  return {
    _id: comment._id,
    id: comment._id.toString(),
    post: comment.post ? comment.post.toString() : null,
    parentComment: comment.parentComment ? comment.parentComment.toString() : null,
    depth: comment.depth || 0,
    status,
    body: status === 'deleted' ? '[deleted]' : '[removed by moderator]',
    author: null,
    score: Number(comment.score) || 0,
    userVote: 0,
    isOp: false,
    isMod: false,
    isDeleted: status === 'deleted',
    isRemoved: status === 'removed',
    editedAt: null,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
  };
}

const getPostComments = asyncHandler(async (req, res) => {
  const { postId } = req.params;
  ensureValidObjectId(postId, 'post ID');

  const sortParam = String(req.query.sort || 'best').toLowerCase();
  const sort = sortParam === 'top' || sortParam === 'new' ? sortParam : 'best';

  const post = await Post.findById(postId).select('_id author community status').lean();
  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }

  const [community, flatComments] = await Promise.all([
    Community.findById(post.community).select('moderators').lean(),
    Comment.find({ post: post._id })
      .sort({ createdAt: 1 })
      .populate('author', '_id username displayName avatarFileId')
      .lean(),
  ]);

  let voteMap = new Map();
  if (req.user && flatComments.length > 0) {
    const commentIds = flatComments.map((c) => c._id);
    const votes = await Vote.find({
      user: req.user.id,
      targetType: 'Comment',
      targetId: { $in: commentIds },
    })
      .select('targetId value')
      .lean();
    voteMap = new Map(votes.map((v) => [v.targetId.toString(), v.value]));
  }

  const tree = buildCommentTree(flatComments, {
    voteMap,
    postAuthorId: post.author,
    moderatorIds: community ? community.moderators : [],
    sort,
  });

  const activeCount = flatComments.reduce((acc, c) => acc + (c.status === 'active' ? 1 : 0), 0);

  return res.status(200).json({
    postId: post._id.toString(),
    sort,
    totalComments: activeCount,
    comments: tree,
    items: tree,
  });
});

const createComment = asyncHandler(async (req, res) => {
  const { postId } = req.params;
  ensureValidObjectId(postId, 'post ID');

  const body = String(req.body.body || '').trim();
  if (!body) {
    throw new AppError('Comment body cannot be empty.', 400, 'VALIDATION_ERROR');
  }

  const post = await Post.findById(postId).select('_id title author community status').lean();
  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }

  if (post.status !== 'active') {
    throw new AppError('Cannot comment on a removed post.', 409, 'POST_REMOVED');
  }

  const community = await Community.findById(post.community)
    .select('_id name moderators bannedUsers')
    .lean();

  if (isUserBanned(community, req.user.id)) {
    throw new AppError(
      `You are banned from commenting in r/${community ? community.name : 'this community'}.`,
      403,
      'BANNED_FROM_COMMUNITY'
    );
  }

  const parentCommentId = req.body.parentCommentId || null;
  let parentObjectId = null;
  let parentAuthorId = null;
  let depth = 0;

  if (parentCommentId) {
    ensureValidObjectId(parentCommentId, 'parentCommentId');
    const parent = await Comment.findById(parentCommentId)
      .select('_id post author depth status')
      .lean();

    if (!parent) {
      throw new AppError('Parent comment not found.', 404, 'PARENT_COMMENT_NOT_FOUND');
    }

    if (parent.post.toString() !== post._id.toString()) {
      throw new AppError(
        'Parent comment does not belong to this post.',
        400,
        'INVALID_PARENT_COMMENT'
      );
    }

    if (parent.status !== 'active') {
      throw new AppError('Cannot reply to a deleted or removed comment.', 409, 'PARENT_INACTIVE');
    }

    depth = (Number(parent.depth) || 0) + 1;
    if (depth > MAX_COMMENT_DEPTH) {
      throw new AppError(
        `Maximum reply nesting depth of ${MAX_COMMENT_DEPTH} reached.`,
        400,
        'MAX_DEPTH_EXCEEDED'
      );
    }

    parentObjectId = parent._id;
    parentAuthorId = parent.author;
  }

  const comment = await Comment.create({
    post: post._id,
    author: req.user._id,
    parentComment: parentObjectId,
    depth,
    body: body.slice(0, 10000),
    score: 0,
    status: 'active',
  });

  await Post.updateOne({ _id: post._id }, { $inc: { commentCount: 1 } });

  const postLink = community ? `/r/${community.name}/posts/${post._id}` : `/`;

  if (parentAuthorId && parentAuthorId.toString() !== req.user.id) {
    tryCreateNotification({
      recipient: parentAuthorId,
      actor: req.user._id,
      type: 'comment_reply',
      title: `u/${req.user.username} replied to your comment`,
      body: body.slice(0, 160),
      link: postLink,
      post: post._id,
      comment: comment._id,
    });
  } else if (!parentAuthorId && post.author && post.author.toString() !== req.user.id) {
    tryCreateNotification({
      recipient: post.author,
      actor: req.user._id,
      type: 'post_comment',
      title: `u/${req.user.username} commented on "${post.title}"`.slice(0, 120),
      body: body.slice(0, 160),
      link: postLink,
      post: post._id,
      comment: comment._id,
    });
  }

  const populated = await Comment.findById(comment._id)
    .populate('author', '_id username displayName avatarFileId')
    .lean();

  const formatted = {
    _id: populated._id,
    id: populated._id.toString(),
    post: post._id.toString(),
    parentComment: populated.parentComment ? populated.parentComment.toString() : null,
    depth: populated.depth,
    status: populated.status,
    body: populated.body,
    author: serializeCommentAuthor(populated.author),
    score: 0,
    userVote: 0,
    isOp: post.author && post.author.toString() === req.user.id,
    isMod: isUserModerator(community, req.user.id),
    isDeleted: false,
    isRemoved: false,
    editedAt: null,
    createdAt: populated.createdAt,
    updatedAt: populated.updatedAt,
    replies: [],
  };

  return res.status(201).json({ comment: formatted });
});

const updateComment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'comment ID');

  const body = String(req.body.body || '').trim();
  if (!body) {
    throw new AppError('Comment body cannot be empty.', 400, 'VALIDATION_ERROR');
  }

  const comment = await Comment.findById(id);
  if (!comment) {
    throw new AppError('Comment not found.', 404, 'COMMENT_NOT_FOUND');
  }

  if (comment.author.toString() !== req.user.id) {
    throw new AppError('You can only edit your own comments.', 403, 'FORBIDDEN');
  }

  if (comment.status !== 'active') {
    throw new AppError('Cannot edit a deleted or removed comment.', 409, 'COMMENT_INACTIVE');
  }

  comment.body = body.slice(0, 10000);
  comment.editedAt = new Date();
  await comment.save();

  const [populated, post, vote] = await Promise.all([
    Comment.findById(comment._id)
      .populate('author', '_id username displayName avatarFileId')
      .lean(),
    Post.findById(comment.post).select('author community').lean(),
    Vote.findOne({ user: req.user.id, targetType: 'Comment', targetId: comment._id })
      .select('value')
      .lean(),
  ]);

  const community = post
    ? await Community.findById(post.community).select('moderators').lean()
    : null;

  return res.status(200).json({
    comment: {
      _id: populated._id,
      id: populated._id.toString(),
      post: populated.post.toString(),
      parentComment: populated.parentComment ? populated.parentComment.toString() : null,
      depth: populated.depth,
      status: populated.status,
      body: populated.body,
      author: serializeCommentAuthor(populated.author),
      voteVersion: populated.voteVersion || 0,
      score: Number(populated.score) || 0,
      userVote: vote ? vote.value : 0,
      isOp: Boolean(post && post.author && post.author.toString() === req.user.id),
      isMod: isUserModerator(community, req.user.id),
      isDeleted: false,
      isRemoved: false,
      editedAt: populated.editedAt,
      createdAt: populated.createdAt,
      updatedAt: populated.updatedAt,
    },
  });
});

const deleteComment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'comment ID');

  const existing = await Comment.findById(id).select('_id author post status').lean();
  if (!existing) {
    throw new AppError('Comment not found.', 404, 'COMMENT_NOT_FOUND');
  }

  if (existing.author.toString() !== req.user.id) {
    throw new AppError('You can only delete your own comments.', 403, 'FORBIDDEN');
  }

  const transitioned = await Comment.findOneAndUpdate(
    { _id: existing._id, author: req.user._id, status: 'active' },
    { $set: { status: 'deleted', body: '[deleted]', editedAt: null } },
    { new: true }
  );

  let finalComment = transitioned;
  if (transitioned) {
    await Post.updateOne(
      { _id: transitioned.post, commentCount: { $gt: 0 } },
      { $inc: { commentCount: -1 } }
    );
  } else {
    finalComment = await Comment.findById(existing._id);
  }

  return res.status(200).json({
    message: 'Comment deleted.',
    comment: buildHiddenStub(finalComment),
  });
});

const removeCommentByModerator = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'comment ID');

  const existing = await Comment.findById(id).select('_id post author status').lean();
  if (!existing) {
    throw new AppError('Comment not found.', 404, 'COMMENT_NOT_FOUND');
  }

  const post = await Post.findById(existing.post).select('_id community').lean();
  const community = post
    ? await Community.findById(post.community).select('name moderators').lean()
    : null;

  if (!community || !isUserModerator(community, req.user.id)) {
    throw new AppError('Only community moderators can remove comments.', 403, 'MOD_REQUIRED');
  }

  const transitioned = await Comment.findOneAndUpdate(
    { _id: existing._id, status: 'active' },
    {
      $set: {
        status: 'removed',
        body: '[removed by moderator]',
        removedBy: req.user._id,
        editedAt: null,
      },
    },
    { new: true }
  );

  let finalComment = transitioned;
  if (transitioned) {
    await Post.updateOne(
      { _id: transitioned.post, commentCount: { $gt: 0 } },
      { $inc: { commentCount: -1 } }
    );
    if (existing.author && existing.author.toString() !== req.user.id) {
      tryCreateNotification({
        recipient: existing.author,
        actor: req.user._id,
        type: 'mod_action',
        title: `Your comment in r/${community.name} was removed`,
        body: 'A moderator removed your comment.',
        link: `/r/${community.name}/posts/${transitioned.post}`,
        post: transitioned.post,
        comment: transitioned._id,
      });
    }
  } else {
    finalComment = await Comment.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          status: 'removed',
          body: '[removed by moderator]',
          removedBy: req.user._id,
          editedAt: null,
        },
      },
      { new: true }
    );
  }

  return res.status(200).json({
    message: 'Comment removed by moderator.',
    comment: buildHiddenStub(finalComment),
  });
});

module.exports = {
  MAX_COMMENT_DEPTH,
  getPostComments,
  createComment,
  updateComment,
  deleteComment,
  removeCommentByModerator,
};
