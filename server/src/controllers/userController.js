const User = require('../models/User');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Community = require('../models/Community');
const Vote = require('../models/Vote');
const { uploadBuffer, deleteFileById } = require('../services/gridfsService');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const { serializeAuthUser } = require('./authController');
const { enrichPosts } = require('./postController');

const MAX_PAGE = 100000;

function parsePagination(query, defaultLimit = 10, maxLimit = 50) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, MAX_PAGE) : 1;
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

function buildPagination(page, limit, totalItems) {
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));
  return {
    page,
    limit,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
}

function serializePublicUser(user) {
  return {
    id: user._id.toString(),
    _id: user._id,
    username: user.username,
    displayName: user.displayName || user.username,
    bio: user.bio || '',
    avatarFileId: user.avatarFileId || null,
    postKarma: user.postKarma || 0,
    commentKarma: user.commentKarma || 0,
    karma: (user.postKarma || 0) + (user.commentKarma || 0),
    createdAt: user.createdAt,
  };
}

const getProfile = asyncHandler(async (req, res) => {
  const usernameLower = String(req.params.username || '').trim().toLowerCase();
  if (!usernameLower) {
    throw new AppError('Username is required.', 400, 'VALIDATION_ERROR');
  }

  const user = await User.findOne({ usernameLower })
    .select('_id username displayName bio avatarFileId postKarma commentKarma createdAt')
    .lean();

  if (!user) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  const [postCount, commentCount, moderated] = await Promise.all([
    Post.countDocuments({ author: user._id, status: 'active' }),
    Comment.countDocuments({ author: user._id, status: 'active' }),
    Community.find({ moderators: user._id }).select('name iconFileId').lean(),
  ]);

  return res.status(200).json({
    user: {
      ...serializePublicUser(user),
      postCount,
      commentCount,
      moderatedCommunities: moderated.map((c) => c.name),
    },
  });
});

const getUserPosts = asyncHandler(async (req, res) => {
  const usernameLower = String(req.params.username || '').trim().toLowerCase();
  const targetUser = await User.findOne({ usernameLower }).select('_id username').lean();
  if (!targetUser) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  const { page, limit, skip } = parsePagination(req.query, 10, 50);
  const sortParam = String(req.query.sort || 'new').toLowerCase();
  const sortSpec = sortParam === 'top' ? { score: -1, createdAt: -1 } : { createdAt: -1 };

  const filter = { author: targetUser._id, status: 'active' };

  const [items, totalItems] = await Promise.all([
    Post.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate('author', '_id username displayName avatarFileId')
      .populate('community', '_id name iconFileId moderators')
      .lean(),
    Post.countDocuments(filter),
  ]);

  const enriched = await enrichPosts(items, req.user);

  return res.status(200).json({
    items: enriched,
    pagination: buildPagination(page, limit, totalItems),
  });
});

const getUserComments = asyncHandler(async (req, res) => {
  const usernameLower = String(req.params.username || '').trim().toLowerCase();
  const targetUser = await User.findOne({ usernameLower }).select('_id username').lean();
  if (!targetUser) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  const { page, limit, skip } = parsePagination(req.query, 10, 50);
  const sortParam = String(req.query.sort || 'new').toLowerCase();
  const sortSpec = sortParam === 'top' ? { score: -1, createdAt: -1 } : { createdAt: -1 };

  const filter = { author: targetUser._id, status: 'active' };

  const [items, totalItems] = await Promise.all([
    Comment.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate('author', '_id username displayName avatarFileId')
      .populate({
        path: 'post',
        select: '_id title status community author',
        populate: {
          path: 'community',
          select: '_id name iconFileId',
        },
      })
      .lean(),
    Comment.countDocuments(filter),
  ]);

  let voteMap = new Map();
  if (req.user && items.length > 0) {
    const commentIds = items.map((c) => c._id);
    const votes = await Vote.find({
      user: req.user.id,
      targetType: 'Comment',
      targetId: { $in: commentIds },
    })
      .select('targetId value')
      .lean();
    voteMap = new Map(votes.map((v) => [v.targetId.toString(), v.value]));
  }

  const enriched = items.map((comment) => ({
    ...comment,
    id: comment._id.toString(),
    userVote: voteMap.get(comment._id.toString()) || 0,
  }));

  return res.status(200).json({
    items: enriched,
    pagination: buildPagination(page, limit, totalItems),
  });
});

const updateMyProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  // Strictly whitelist editable fields
  if (req.body.displayName !== undefined) {
    user.displayName = String(req.body.displayName).trim().slice(0, 60);
  }
  if (req.body.bio !== undefined) {
    user.bio = String(req.body.bio).trim().slice(0, 300);
  }

  let oldAvatarId = null;
  if (req.file && req.file.buffer) {
    oldAvatarId = user.avatarFileId;
    const newAvatarId = await uploadBuffer(req.file.buffer, {
      filename: `avatar-${user.username}-${Date.now()}`,
      contentType: req.file.detectedMimeType || req.file.mimetype,
      metadata: {
        kind: 'avatar',
        owner: user._id.toString(),
      },
    });
    user.avatarFileId = newAvatarId;
  }

  await user.save();

  if (oldAvatarId) {
    deleteFileById(oldAvatarId).catch((err) => {
      console.warn('[userController] Failed to delete old avatar:', err.message);
    });
  }

  return res.status(200).json({
    user: serializeAuthUser(user),
  });
});

const getSavedPosts = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).select('savedPosts').lean();
  if (!user) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  const { page, limit, skip } = parsePagination(req.query, 10, 50);
  const savedIds = Array.isArray(user.savedPosts) ? user.savedPosts : [];
  if (savedIds.length === 0) {
    return res.status(200).json({
      items: [],
      pagination: buildPagination(page, limit, 0),
    });
  }

  const filter = { _id: { $in: savedIds }, status: 'active' };
  const [items, totalItems] = await Promise.all([
    Post.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('author', '_id username displayName avatarFileId')
      .populate('community', '_id name iconFileId moderators')
      .lean(),
    Post.countDocuments(filter),
  ]);

  const enriched = await enrichPosts(items, req.user);

  return res.status(200).json({
    items: enriched,
    pagination: buildPagination(page, limit, totalItems),
  });
});

module.exports = {
  getProfile,
  getUserPosts,
  getUserComments,
  updateMyProfile,
  getSavedPosts,
};
