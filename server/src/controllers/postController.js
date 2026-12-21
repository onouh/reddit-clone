const mongoose = require('mongoose');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Community = require('../models/Community');
const CommunityMember = require('../models/CommunityMember');
const Vote = require('../models/Vote');
const User = require('../models/User');
const { uploadBuffer, deleteFileById } = require('../services/gridfsService');
const { summarizePost, summarizeThread } = require('../services/aiService');
const { computeHotScore } = require('../utils/hotScore');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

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
  return community.bannedUsers.some((id) => String(id) === userId);
}

function validateHttpUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new AppError('Link URL must be a valid http(s) URL (max 2048 characters).', 400, 'INVALID_URL');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError('Invalid link URL format.', 400, 'INVALID_URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('Only http:// and https:// links are allowed.', 400, 'INVALID_URL');
  }
  return parsed.toString();
}

function parseFlairInput(rawFlair) {
  if (rawFlair === undefined || rawFlair === null || rawFlair === '') {
    return null;
  }
  let obj = rawFlair;
  if (typeof rawFlair === 'string') {
    const trimmed = rawFlair.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('{')) {
      try {
        obj = JSON.parse(trimmed);
      } catch {
        return { text: trimmed.slice(0, 32), color: '#0045AC' };
      }
    } else {
      return { text: trimmed.slice(0, 32), color: '#0045AC' };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return null;
  }
  const text = String(obj.text || '').trim().slice(0, 32);
  if (!text) return null;
  const rawColor = String(obj.color || '#0045AC').trim();
  const color = HEX_COLOR_RE.test(rawColor) ? rawColor : '#0045AC';
  return { text, color };
}

function tryCreateNotification(payload) {
  try {
    const notificationService = require('../services/notificationService');
    if (notificationService && typeof notificationService.createNotification === 'function') {
      notificationService.createNotification(payload).catch((err) => {
        console.warn('[postController] Notification failed:', err?.message || 'error');
      });
    }
  } catch {
    // notificationService may not be loaded yet
  }
}

function formatPost(post, { userVote = 0, isSaved = false, viewerId = null } = {}) {
  const id = post._id ? post._id.toString() : post.id;
  const isRemoved = post.status === 'removed';
  const authorId =
    post.author && post.author._id
      ? post.author._id.toString()
      : post.author?.toString?.() || null;

  const isAuthor = Boolean(viewerId && authorId && viewerId === authorId);
  const isMod = Boolean(viewerId && isUserModerator(post.community, viewerId));

  const communityObj =
    post.community && typeof post.community === 'object' && post.community.name
      ? {
          _id: post.community._id,
          id: post.community._id ? post.community._id.toString() : post.community.id,
          name: post.community.name,
          description: post.community.description || '',
          iconFileId: post.community.iconFileId || null,
          bannerFileId: post.community.bannerFileId || null,
          iconUrl: post.community.iconFileId ? `/api/media/${post.community.iconFileId}` : null,
          memberCount: post.community.memberCount ?? undefined,
          moderators: Array.isArray(post.community.moderators)
            ? post.community.moderators.filter(Boolean).map((m) => String(m._id || m))
            : [],
          rules: Array.isArray(post.community.rules) ? post.community.rules : undefined,
          flairs: Array.isArray(post.community.flairs) ? post.community.flairs : undefined,
        }
      : post.community;

  const authorObj = isRemoved
    ? null
    : post.author && typeof post.author === 'object' && post.author.username
      ? {
          _id: post.author._id,
          id: post.author._id ? post.author._id.toString() : post.author.id,
          username: post.author.username,
          displayName: post.author.displayName || post.author.username,
          avatarFileId: post.author.avatarFileId || null,
        }
      : post.author;

  return {
    _id: post._id,
    id,
    community: communityObj,
    author: authorObj,
    title: post.title,
    type: post.type,
    body: isRemoved ? '[removed by moderator]' : post.body || '',
    imageFileId: isRemoved ? null : post.imageFileId || null,
    imageUrl: !isRemoved && post.imageFileId ? `/api/media/${post.imageFileId}` : null,
    linkUrl: isRemoved ? null : post.linkUrl || null,
    flair: post.flair && post.flair.text ? post.flair : null,
    voteVersion: post.voteVersion || 0,
    score: Number(post.score) || 0,
    hotScore: Number(post.hotScore) || 0,
    commentCount: Math.max(0, Number(post.commentCount) || 0),
    status: post.status || 'active',
    aiSummary: isRemoved ? null : post.aiSummary || null,
    aiSummaryGeneratedAt: isRemoved ? null : post.aiSummaryGeneratedAt || null,
    aiSummaryProvider: isRemoved ? null : post.aiSummaryProvider || null,
    aiThreadSummary: isRemoved ? null : post.aiThreadSummary || null,
    aiThreadSummaryGeneratedAt: isRemoved ? null : post.aiThreadSummaryGeneratedAt || null,
    aiThreadSummaryProvider: isRemoved ? null : post.aiThreadSummaryProvider || null,
    editedAt: isRemoved ? null : post.editedAt || null,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    userVote: isRemoved ? 0 : userVote,
    isSaved: Boolean(isSaved),
    isAuthor,
    isMod,
  };
}

async function enrichPosts(posts, reqUser) {
  if (!Array.isArray(posts) || posts.length === 0) {
    return [];
  }

  let voteMap = new Map();
  let savedSet = new Set();
  const viewerId = reqUser ? reqUser.id : null;

  if (viewerId) {
    const postIds = posts.map((p) => p._id);
    const [votes, userDoc] = await Promise.all([
      Vote.find({
        user: viewerId,
        targetType: 'Post',
        targetId: { $in: postIds },
      })
        .select('targetId value')
        .lean(),
      User.findById(viewerId).select('savedPosts').lean(),
    ]);
    voteMap = new Map(votes.map((v) => [v.targetId.toString(), v.value]));
    if (userDoc && Array.isArray(userDoc.savedPosts)) {
      savedSet = new Set(userDoc.savedPosts.map((id) => id.toString()));
    }
  }

  return posts.map((post) => {
    const idStr = post._id.toString();
    return formatPost(post, {
      userVote: voteMap.get(idStr) || 0,
      isSaved: savedSet.has(idStr),
      viewerId,
    });
  });
}

function getSortSpec(sortParam) {
  const sort = String(sortParam || 'hot').toLowerCase();
  if (sort === 'new') {
    return { sort: 'new', sortSpec: { createdAt: -1 } };
  }
  if (sort === 'top') {
    return { sort: 'top', sortSpec: { score: -1, createdAt: -1 } };
  }
  return { sort: 'hot', sortSpec: { hotScore: -1, createdAt: -1 } };
}

function ensureValidObjectId(id, label = 'post ID') {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(`Invalid ${label}.`, 400, 'INVALID_ID');
  }
}

const getFeed = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const requestedFeed = String(req.query.feed || 'popular').toLowerCase() === 'home' ? 'home' : 'popular';
  const { sort, sortSpec } = getSortSpec(req.query.sort);

  const filter = { status: 'active' };
  let effectiveFeed = 'popular';

  if (requestedFeed === 'home' && req.user) {
    effectiveFeed = 'home';
    const memberships = await CommunityMember.find({ user: req.user.id })
      .select('community')
      .lean();
    const communityIds = memberships.map((m) => m.community);

    if (communityIds.length === 0) {
      return res.status(200).json({
        feed: effectiveFeed,
        sort,
        items: [],
        pagination: buildPagination(page, limit, 0),
      });
    }

    filter.community = { $in: communityIds };
  }

  const [posts, totalItems] = await Promise.all([
    Post.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate('author', '_id username displayName avatarFileId')
      .populate('community', '_id name iconFileId memberCount moderators')
      .lean(),
    Post.countDocuments(filter),
  ]);

  const items = await enrichPosts(posts, req.user);

  return res.status(200).json({
    feed: effectiveFeed,
    sort,
    items,
    pagination: buildPagination(page, limit, totalItems),
  });
});

const getCommunityPosts = asyncHandler(async (req, res) => {
  const nameLower = String(req.params.name || '').trim().toLowerCase();
  const community = await Community.findOne({ nameLower }).select('_id name').lean();
  if (!community) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }

  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
  const { sort, sortSpec } = getSortSpec(req.query.sort);

  const filter = { community: community._id, status: 'active' };

  const [posts, totalItems] = await Promise.all([
    Post.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate('author', '_id username displayName avatarFileId')
      .populate('community', '_id name iconFileId memberCount moderators')
      .lean(),
    Post.countDocuments(filter),
  ]);

  const items = await enrichPosts(posts, req.user);

  return res.status(200).json({
    community: community.name,
    sort,
    items,
    pagination: buildPagination(page, limit, totalItems),
  });
});

const createPost = asyncHandler(async (req, res) => {
  const rawCommunityName = req.params.name || req.body.communityName || req.body.community || '';
  const nameLower = String(rawCommunityName).trim().toLowerCase();

  if (!nameLower) {
    throw new AppError('Target community name is required.', 400, 'VALIDATION_ERROR');
  }

  const community = await Community.findOne({ nameLower })
    .select('_id name iconFileId memberCount moderators flairs bannedUsers')
    .lean();

  if (!community) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }

  if (isUserBanned(community, req.user.id)) {
    throw new AppError(`You are banned from posting in r/${community.name}.`, 403, 'BANNED_FROM_COMMUNITY');
  }

  const title = String(req.body.title || '').trim();
  if (!title) {
    throw new AppError('Post title is required.', 400, 'VALIDATION_ERROR');
  }

  const body = req.body.body !== undefined ? String(req.body.body).slice(0, 40000) : '';
  const hasUploadedImage = Boolean(req.file && req.file.buffer);
  const rawLinkUrl = req.body.linkUrl || req.body.url || '';
  const requestedType = String(
    req.body.type || (hasUploadedImage ? 'image' : rawLinkUrl ? 'link' : 'text')
  ).toLowerCase();

  if (requestedType !== 'text' && requestedType !== 'image' && requestedType !== 'link') {
    throw new AppError('Post type must be "text", "image", or "link".', 400, 'INVALID_POST_TYPE');
  }

  let finalType = requestedType;
  let linkUrl = null;

  if (finalType === 'image' && !hasUploadedImage) {
    throw new AppError('An image file is required for image posts.', 400, 'IMAGE_REQUIRED');
  }
  if (hasUploadedImage) {
    finalType = 'image';
  }
  if (finalType === 'link') {
    linkUrl = validateHttpUrl(rawLinkUrl);
  }

  let flair = parseFlairInput(req.body.flair);
  if (flair && Array.isArray(community.flairs) && community.flairs.length > 0) {
    const matched = community.flairs.find(
      (f) => f.text.toLowerCase() === flair.text.toLowerCase()
    );
    if (matched) {
      flair = { text: matched.text, color: matched.color };
    }
  }

  let imageFileId = null;
  if (hasUploadedImage) {
    imageFileId = await uploadBuffer(req.file.buffer, {
      filename: `post-${community.name.toLowerCase()}-${Date.now()}`,
      contentType: req.file.detectedMimeType || req.file.mimetype,
      metadata: {
        kind: 'post-image',
        community: community._id.toString(),
        owner: req.user.id,
      },
    });
  }

  try {
    const now = new Date();
    const initialHotScore = computeHotScore(0, now);

    const post = await Post.create({
      community: community._id,
      author: req.user._id,
      title,
      type: finalType,
      body: finalType === 'text' ? body : body.trim(),
      imageFileId,
      linkUrl,
      flair,
      score: 0,
      hotScore: initialHotScore,
      commentCount: 0,
      status: 'active',
    });

    const populated = await Post.findById(post._id)
      .populate('author', '_id username displayName avatarFileId')
      .populate('community', '_id name iconFileId memberCount moderators')
      .lean();

    return res.status(201).json({
      post: formatPost(populated, { userVote: 0, isSaved: false, viewerId: req.user.id }),
    });
  } catch (err) {
    if (imageFileId) {
      deleteFileById(imageFileId).catch(() => {});
    }
    throw err;
  }
});

const getPostById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'post ID');

  const post = await Post.findById(id)
    .populate('author', '_id username displayName avatarFileId')
    .populate('community', '_id name description iconFileId bannerFileId memberCount moderators rules flairs')
    .lean();

  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }

  let userVote = 0;
  let isSaved = false;
  if (req.user) {
    const [vote, userDoc] = await Promise.all([
      post.status === 'active'
        ? Vote.findOne({ user: req.user.id, targetType: 'Post', targetId: post._id })
            .select('value')
            .lean()
        : null,
      User.findById(req.user.id).select('savedPosts').lean(),
    ]);
    userVote = vote ? vote.value : 0;
    isSaved = Boolean(
      userDoc &&
        Array.isArray(userDoc.savedPosts) &&
        userDoc.savedPosts.some((sid) => sid.toString() === post._id.toString())
    );
  }

  return res.status(200).json({
    post: formatPost(post, {
      userVote,
      isSaved,
      viewerId: req.user ? req.user.id : null,
    }),
  });
});

const updatePost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'post ID');

  const post = await Post.findById(id);
  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }

  if (post.author.toString() !== req.user.id) {
    throw new AppError('You can only edit your own posts.', 403, 'FORBIDDEN');
  }

  if (post.status !== 'active') {
    throw new AppError('Cannot edit a removed post.', 409, 'POST_REMOVED');
  }

  let changed = false;
  if (req.body.title !== undefined) {
    const nextTitle = String(req.body.title).trim();
    if (!nextTitle) {
      throw new AppError('Post title cannot be empty.', 400, 'VALIDATION_ERROR');
    }
    post.title = nextTitle.slice(0, 300);
    changed = true;
  }

  if (req.body.body !== undefined) {
    post.body = String(req.body.body).slice(0, 40000);
    changed = true;
  }

  if (req.body.linkUrl !== undefined && post.type === 'link') {
    post.linkUrl = validateHttpUrl(req.body.linkUrl);
    changed = true;
  }

  if (req.body.flair !== undefined) {
    post.flair = parseFlairInput(req.body.flair);
    changed = true;
  }

  if (!changed) {
    throw new AppError('No editable fields provided.', 400, 'VALIDATION_ERROR');
  }

  post.editedAt = new Date();
  post.aiSummary = null;
  post.aiSummaryHash = null;
  post.aiSummaryGeneratedAt = null;
  post.aiSummaryProvider = null;
  await post.save();

  const populated = await Post.findById(post._id)
    .populate('author', '_id username displayName avatarFileId')
    .populate('community', '_id name description iconFileId bannerFileId memberCount moderators rules flairs')
    .lean();

  const [existingVote, userDoc] = await Promise.all([
    Vote.findOne({ user: req.user.id, targetType: 'Post', targetId: post._id })
      .select('value')
      .lean(),
    User.findById(req.user.id).select('savedPosts').lean(),
  ]);

  const isSaved = Boolean(
    userDoc &&
      Array.isArray(userDoc.savedPosts) &&
      userDoc.savedPosts.some((sid) => sid.toString() === post._id.toString())
  );

  return res.status(200).json({
    post: formatPost(populated, {
      userVote: existingVote ? existingVote.value : 0,
      isSaved,
      viewerId: req.user.id,
    }),
  });
});

const deletePost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'post ID');

  const existing = await Post.findById(id).select('_id author').lean();
  if (!existing) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }

  if (existing.author.toString() !== req.user.id) {
    throw new AppError('You can only delete your own posts.', 403, 'FORBIDDEN');
  }

  const post = await Post.findOneAndDelete({ _id: existing._id, author: req.user._id })
    .select('_id author score imageFileId')
    .lean();

  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }

  const comments = await Comment.find({ post: post._id }).select('_id author score').lean();
  const commentIds = comments.map((c) => c._id);

  const karmaByUser = new Map();
  function addKarmaDelta(userId, field, delta) {
    if (!userId || !delta) return;
    const key = userId.toString();
    const entry = karmaByUser.get(key) || { userId, postKarma: 0, commentKarma: 0 };
    entry[field] += delta;
    karmaByUser.set(key, entry);
  }

  const postScore = Number(post.score) || 0;
  if (postScore !== 0 && post.author) {
    addKarmaDelta(post.author, 'postKarma', -postScore);
  }

  for (const comment of comments) {
    const commentScore = Number(comment.score) || 0;
    if (commentScore !== 0 && comment.author) {
      addKarmaDelta(comment.author, 'commentKarma', -commentScore);
    }
  }

  const karmaUpdates = [];
  for (const entry of karmaByUser.values()) {
    const inc = {};
    if (entry.postKarma !== 0) inc.postKarma = entry.postKarma;
    if (entry.commentKarma !== 0) inc.commentKarma = entry.commentKarma;
    if (Object.keys(inc).length > 0) {
      karmaUpdates.push(User.updateOne({ _id: entry.userId }, { $inc: inc }));
    }
  }

  await Promise.all([
    Vote.deleteMany({
      $or: [
        { targetType: 'Post', targetId: post._id },
        ...(commentIds.length > 0
          ? [{ targetType: 'Comment', targetId: { $in: commentIds } }]
          : []),
      ],
    }),
    Comment.deleteMany({ post: post._id }),
    User.updateMany({ savedPosts: post._id }, { $pull: { savedPosts: post._id } }),
    ...karmaUpdates,
  ]);

  if (post.imageFileId) {
    deleteFileById(post.imageFileId).catch((err) => {
      console.warn('[postController] Failed to delete post image from GridFS:', err.message);
    });
  }

  return res.status(200).json({
    deleted: true,
    id: post._id.toString(),
  });
});

const removePostByModerator = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'post ID');

  const post = await Post.findById(id);
  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }

  const community = await Community.findById(post.community).select('_id name moderators').lean();
  if (!community || !isUserModerator(community, req.user.id)) {
    throw new AppError('Only community moderators can remove posts.', 403, 'MOD_REQUIRED');
  }

  post.status = 'removed';
  post.removedBy = req.user._id;
  post.aiSummary = null;
  post.aiSummaryHash = null;
  post.aiSummaryGeneratedAt = null;
  post.aiSummaryProvider = null;
  post.aiThreadSummary = null;
  post.aiThreadSummaryHash = null;
  post.aiThreadSummaryGeneratedAt = null;
  post.aiThreadSummaryProvider = null;
  await post.save();

  if (post.author && post.author.toString() !== req.user.id) {
    tryCreateNotification({
      recipient: post.author,
      actor: req.user._id,
      type: 'mod_action',
      title: `Your post in r/${community.name} was removed`,
      body: `A moderator removed "${post.title}".`.slice(0, 240),
      link: `/r/${community.name}/posts/${post._id}`,
      post: post._id,
    });
  }

  const populated = await Post.findById(post._id)
    .populate('author', '_id username displayName avatarFileId')
    .populate('community', '_id name description iconFileId bannerFileId memberCount moderators')
    .lean();

  return res.status(200).json({
    message: 'Post removed by moderator.',
    post: formatPost(populated, { userVote: 0, isSaved: false, viewerId: req.user.id }),
  });
});

const toggleSavePost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'post ID');

  const post = await Post.findById(id).select('_id status').lean();
  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }
  if (post.status !== 'active') {
    throw new AppError('Cannot save a removed post.', 409, 'POST_REMOVED');
  }

  // Atomic pull first; if post was already saved, we unsaved it; else addToSet
  const pulled = await User.findOneAndUpdate(
    { _id: req.user._id, savedPosts: post._id },
    { $pull: { savedPosts: post._id } },
    { new: true, select: '_id' }
  );

  let isSaved;
  if (pulled) {
    isSaved = false;
  } else {
    await User.updateOne(
      { _id: req.user._id },
      { $addToSet: { savedPosts: post._id } }
    );
    isSaved = true;
  }

  return res.status(200).json({
    postId: post._id.toString(),
    isSaved,
  });
});

const summarizePostHandler = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'post ID');

  const post = await Post.findById(id);
  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }
  if (post.status !== 'active') {
    throw new AppError('Cannot summarize a removed post.', 409, 'POST_REMOVED');
  }

  const result = await summarizePost(post);

  return res.status(200).json({
    postId: post._id.toString(),
    ...result,
  });
});

const summarizeThreadHandler = asyncHandler(async (req, res) => {
  const { id } = req.params;
  ensureValidObjectId(id, 'post ID');

  const post = await Post.findById(id);
  if (!post) {
    throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  }
  if (post.status !== 'active') {
    throw new AppError('Cannot summarize a removed post.', 409, 'POST_REMOVED');
  }

  const activeComments = await Comment.find({ post: post._id, status: 'active' })
    .sort({ score: -1, createdAt: 1 })
    .limit(40)
    .select('_id body score status')
    .lean();

  const result = await summarizeThread(post, activeComments);

  return res.status(200).json({
    postId: post._id.toString(),
    ...result,
  });
});

module.exports = {
  validateHttpUrl,
  parseFlairInput,
  formatPost,
  enrichPosts,
  getFeed,
  getCommunityPosts,
  createPost,
  getPostById,
  updatePost,
  deletePost,
  removePostByModerator,
  toggleSavePost,
  summarizePostHandler,
  summarizeThreadHandler,
};
