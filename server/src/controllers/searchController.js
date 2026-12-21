const Community = require('../models/Community');
const CommunityMember = require('../models/CommunityMember');
const User = require('../models/User');
const Post = require('../models/Post');
const { serializeCommunity } = require('./communityController');
const { enrichPosts } = require('./postController');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { asyncHandler } = require('../middleware/errorHandler');

const MAX_QUERY_LENGTH = 100;

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSafeRegex(rawQuery) {
  const trimmed = String(rawQuery || '').trim().slice(0, MAX_QUERY_LENGTH);
  if (!trimmed) {
    return { trimmed: '', regex: null };
  }
  return {
    trimmed,
    regex: new RegExp(escapeRegex(trimmed), 'i'),
  };
}

function serializeSearchUser(user) {
  return {
    _id: user._id,
    id: user._id.toString(),
    username: user.username,
    displayName: user.displayName || user.username,
    bio: user.bio || '',
    avatarFileId: user.avatarFileId || null,
    postKarma: Number(user.postKarma) || 0,
    commentKarma: Number(user.commentKarma) || 0,
    karma: (Number(user.postKarma) || 0) + (Number(user.commentKarma) || 0),
    createdAt: user.createdAt,
  };
}

async function searchCommunitiesList({ regex, skip, limit, reqUser }) {
  const filter = {
    $or: [{ name: regex }, { description: regex }],
  };

  const [communities, totalItems] = await Promise.all([
    Community.find(filter)
      .sort({ memberCount: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select('_id name description iconFileId bannerFileId creator moderators memberCount createdAt updatedAt')
      .lean(),
    Community.countDocuments(filter),
  ]);

  let membershipSet = new Set();
  const userId = reqUser ? reqUser.id : null;

  if (userId && communities.length > 0) {
    const memberships = await CommunityMember.find({
      user: userId,
      community: { $in: communities.map((c) => c._id) },
    })
      .select('community')
      .lean();
    membershipSet = new Set(memberships.map((m) => m.community.toString()));
  }

  const items = communities.map((c) =>
    serializeCommunity(c, {
      isMember: membershipSet.has(c._id.toString()),
      isModerator: userId
        ? Array.isArray(c.moderators) && c.moderators.some((m) => m.toString() === userId)
        : false,
    })
  );

  return { items, totalItems };
}

async function searchUsersList({ regex, skip, limit }) {
  const filter = {
    $or: [{ username: regex }, { displayName: regex }],
  };

  const [users, totalItems] = await Promise.all([
    User.find(filter)
      .sort({ postKarma: -1, commentKarma: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select('_id username displayName bio avatarFileId postKarma commentKarma createdAt')
      .lean(),
    User.countDocuments(filter),
  ]);

  return {
    items: users.map(serializeSearchUser),
    totalItems,
  };
}

async function searchPostsList({ regex, communityName, skip, limit, reqUser }) {
  const filter = {
    status: 'active',
    $or: [{ title: regex }, { body: regex }],
  };

  if (communityName) {
    const comm = await Community.findOne({
      nameLower: String(communityName).trim().toLowerCase(),
    })
      .select('_id')
      .lean();
    if (!comm) {
      return { items: [], totalItems: 0 };
    }
    filter.community = comm._id;
  }

  const [posts, totalItems] = await Promise.all([
    Post.find(filter)
      .sort({ score: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('author', '_id username displayName avatarFileId')
      .populate('community', '_id name iconFileId memberCount moderators')
      .lean(),
    Post.countDocuments(filter),
  ]);

  const items = await enrichPosts(posts, reqUser);
  return { items, totalItems };
}

const search = asyncHandler(async (req, res) => {
  const { trimmed: q, regex } = buildSafeRegex(req.query.q);
  const rawType = String(req.query.type || 'posts').toLowerCase();
  const type = ['communities', 'users', 'posts', 'all'].includes(rawType) ? rawType : 'posts';
  const communityScope = req.query.community ? String(req.query.community).trim().slice(0, 24) : '';
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });

  if (!regex) {
    if (type === 'all') {
      return res.status(200).json({
        query: q,
        type,
        communities: [],
        users: [],
        posts: [],
      });
    }
    return res.status(200).json({
      query: q,
      type,
      items: [],
      pagination: buildPagination(page, limit, 0),
    });
  }

  if (type === 'all') {
    const previewLimit = Math.min(limit, 8);
    const [communitiesResult, usersResult, postsResult] = await Promise.all([
      searchCommunitiesList({ regex, skip: 0, limit: previewLimit, reqUser: req.user }),
      searchUsersList({ regex, skip: 0, limit: previewLimit }),
      searchPostsList({
        regex,
        communityName: communityScope,
        skip: 0,
        limit: previewLimit,
        reqUser: req.user,
      }),
    ]);

    return res.status(200).json({
      query: q,
      type,
      communities: communitiesResult.items,
      users: usersResult.items,
      posts: postsResult.items,
    });
  }

  let result;
  if (type === 'communities') {
    result = await searchCommunitiesList({ regex, skip, limit, reqUser: req.user });
  } else if (type === 'users') {
    result = await searchUsersList({ regex, skip, limit });
  } else {
    result = await searchPostsList({
      regex,
      communityName: communityScope,
      skip,
      limit,
      reqUser: req.user,
    });
  }

  return res.status(200).json({
    query: q,
    type,
    ...(communityScope ? { community: communityScope } : {}),
    items: result.items,
    pagination: buildPagination(page, limit, result.totalItems),
  });
});

module.exports = {
  MAX_QUERY_LENGTH,
  escapeRegex,
  search,
};
