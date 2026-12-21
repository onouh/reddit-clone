const mongoose = require('mongoose');
const Community = require('../models/Community');
const CommunityMember = require('../models/CommunityMember');
const Post = require('../models/Post');
const User = require('../models/User');
const { uploadBuffer, deleteFileById } = require('../services/gridfsService');
const { isRetryableVoteError } = require('../services/voteService');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const MAX_TXN_RETRIES = 8;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runCommunityTransaction(workFn) {
  const txOptions = {
    readPreference: 'primary',
    readConcern: { level: 'snapshot' },
    writeConcern: { w: 'majority' },
  };

  let lastErr = null;
  for (let attempt = 0; attempt < MAX_TXN_RETRIES; attempt += 1) {
    const session = await mongoose.startSession();
    try {
      let output;
      await session.withTransaction(async () => {
        output = await workFn(session);
      }, txOptions);
      return output;
    } catch (err) {
      lastErr = err;
      if (isRetryableVoteError(err) && attempt < MAX_TXN_RETRIES - 1) {
        await sleep(15 * (attempt + 1) + Math.floor(Math.random() * 25));
        continue;
      }
      if (isRetryableVoteError(err)) {
        throw new AppError(
          'Could not complete community membership update due to concurrent updates. Please try again.',
          409,
          'MEMBERSHIP_CONFLICT'
        );
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }
  throw lastErr;
}

function isUserModerator(community, userId) {
  if (!community || !userId || !Array.isArray(community.moderators)) {
    return false;
  }
  return community.moderators.some((m) => (m && m._id ? m._id.toString() : m.toString()) === userId);
}

function tryCreateNotification(payload) {
  try {
    const notificationService = require('../services/notificationService');
    if (notificationService && typeof notificationService.createNotification === 'function') {
      notificationService.createNotification(payload).catch((err) => {
        console.warn('[communityController] Notification failed:', err?.message || 'error');
      });
    }
  } catch {
    // notificationService may not be loaded yet in partial environments
  }
}

function sanitizeRulesInput(rawRules) {
  if (!Array.isArray(rawRules)) {
    throw new AppError('rules must be an array.', 400, 'VALIDATION_ERROR');
  }
  if (rawRules.length > 15) {
    throw new AppError('A community may have at most 15 rules.', 400, 'VALIDATION_ERROR');
  }
  return rawRules.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new AppError('Each rule must be an object with a title.', 400, 'VALIDATION_ERROR');
    }
    const title = String(item.title || '').trim().slice(0, 120);
    if (!title) {
      throw new AppError('Each rule must have a non-empty title.', 400, 'VALIDATION_ERROR');
    }
    const description = item.description !== undefined ? String(item.description).trim().slice(0, 500) : '';
    return { title, description };
  });
}

function sanitizeFlairsInput(rawFlairs) {
  if (!Array.isArray(rawFlairs)) {
    throw new AppError('flairs must be an array.', 400, 'VALIDATION_ERROR');
  }
  if (rawFlairs.length > 20) {
    throw new AppError('A community may have at most 20 flairs.', 400, 'VALIDATION_ERROR');
  }
  return rawFlairs.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new AppError('Each flair must be an object with text.', 400, 'VALIDATION_ERROR');
    }
    const text = String(item.text || '').trim().slice(0, 32);
    if (!text) {
      throw new AppError('Each flair must have non-empty text.', 400, 'VALIDATION_ERROR');
    }
    const rawColor = String(item.color || '#0045AC').trim();
    const color = HEX_COLOR_RE.test(rawColor) ? rawColor : '#0045AC';
    return { text, color };
  });
}

function serializeCommunity(
  community,
  { isMember = false, isModerator = false, postCount = undefined, includeBanDetails = false } = {}
) {
  const id = community._id ? community._id.toString() : community.id;
  const payload = {
    _id: community._id,
    id,
    name: community.name,
    description: community.description || '',
    iconFileId: community.iconFileId || null,
    bannerFileId: community.bannerFileId || null,
    iconUrl: community.iconFileId ? `/api/media/${community.iconFileId}` : null,
    bannerUrl: community.bannerFileId ? `/api/media/${community.bannerFileId}` : null,
    creator: community.creator || null,
    moderators: Array.isArray(community.moderators)
      ? community.moderators.map((m) => (m && m._id ? m._id.toString() : m.toString()))
      : [],
    rules: Array.isArray(community.rules) ? community.rules : [],
    flairs: Array.isArray(community.flairs) ? community.flairs : [],
    memberCount: Math.max(0, Number(community.memberCount) || 0),
    isMember: Boolean(isMember),
    isModerator: Boolean(isModerator),
    createdAt: community.createdAt,
    updatedAt: community.updatedAt,
  };

  if (postCount !== undefined) {
    payload.postCount = postCount;
  }

  if (includeBanDetails) {
    payload.bannedUsers = Array.isArray(community.bannedUsers)
      ? community.bannedUsers.map((u) => (u && u._id ? u._id.toString() : u.toString()))
      : [];
    payload.bannedUserDetails = Array.isArray(community.bannedUsers)
      ? community.bannedUsers
          .filter((u) => u && typeof u === 'object' && u.username)
          .map((u) => ({
            _id: u._id,
            id: u._id.toString(),
            username: u.username,
            displayName: u.displayName || u.username,
            avatarFileId: u.avatarFileId || null,
          }))
      : [];
  }

  return payload;
}

async function fetchPopulatedCommunityForMod(communityId, viewerId) {
  const fresh = await Community.findById(communityId)
    .populate('creator', '_id username displayName avatarFileId')
    .populate('moderators', '_id username displayName avatarFileId')
    .populate('bannedUsers', '_id username displayName avatarFileId')
    .lean();

  const [postCount, membership] = await Promise.all([
    Post.countDocuments({ community: fresh._id, status: 'active' }),
    CommunityMember.findOne({ community: fresh._id, user: viewerId }).select('_id').lean(),
  ]);

  const serialized = serializeCommunity(fresh, {
    isMember: Boolean(membership),
    isModerator: true,
    postCount,
    includeBanDetails: true,
  });
  serialized.moderatorDetails = Array.isArray(fresh.moderators) ? fresh.moderators.filter(Boolean) : [];
  return serialized;
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const listCommunities = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 50 });
  const sortParam = String(req.query.sort || 'popular').toLowerCase();
  const q = String(req.query.q || '').trim();
  const filter = {};
  if (q) {
    const safeRegex = { $regex: escapeRegex(q), $options: 'i' };
    filter.$or = [{ name: safeRegex }, { description: safeRegex }];
  }
  const sortSpec =
    sortParam === 'new'
      ? { createdAt: -1 }
      : sortParam === 'name'
        ? { nameLower: 1 }
        : { memberCount: -1, createdAt: -1 };

  const [communities, totalItems] = await Promise.all([
    Community.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .select('_id name description iconFileId bannerFileId creator moderators rules flairs memberCount createdAt updatedAt')
      .lean(),
    Community.countDocuments(filter),
  ]);

  let membershipSet = new Set();
  const userId = req.user ? req.user.id : null;

  if (userId && communities.length > 0) {
    const communityIds = communities.map((c) => c._id);
    const memberships = await CommunityMember.find({
      user: userId,
      community: { $in: communityIds },
    })
      .select('community')
      .lean();
    membershipSet = new Set(memberships.map((m) => m.community.toString()));
  }

  const items = communities.map((community) => {
    const communityId = community._id.toString();
    return serializeCommunity(community, {
      isMember: membershipSet.has(communityId),
      isModerator: userId ? isUserModerator(community, userId) : false,
    });
  });

  return res.status(200).json({
    items,
    pagination: buildPagination(page, limit, totalItems),
  });
});

const createCommunity = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const description =
    req.body.description !== undefined ? String(req.body.description).trim().slice(0, 500) : '';
  const nameLower = name.toLowerCase();

  const existing = await Community.findOne({ nameLower }).select('_id').lean();
  if (existing) {
    throw new AppError(`Community r/${name} already exists.`, 409, 'COMMUNITY_EXISTS');
  }

  const uploadedIds = [];
  let iconFileId = null;
  let bannerFileId = null;

  try {
    const iconFile = req.files?.icon?.[0] || null;
    const bannerFile = req.files?.banner?.[0] || null;

    if (iconFile && iconFile.buffer) {
      iconFileId = await uploadBuffer(iconFile.buffer, {
        filename: `community-icon-${nameLower}-${Date.now()}`,
        contentType: iconFile.detectedMimeType || iconFile.mimetype,
        metadata: { kind: 'community-icon', community: nameLower, owner: req.user.id },
      });
      uploadedIds.push(iconFileId);
    }

    if (bannerFile && bannerFile.buffer) {
      bannerFileId = await uploadBuffer(bannerFile.buffer, {
        filename: `community-banner-${nameLower}-${Date.now()}`,
        contentType: bannerFile.detectedMimeType || bannerFile.mimetype,
        metadata: { kind: 'community-banner', community: nameLower, owner: req.user.id },
      });
      uploadedIds.push(bannerFileId);
    }

    const community = await Community.create({
      name,
      nameLower,
      description,
      iconFileId,
      bannerFileId,
      creator: req.user._id,
      moderators: [req.user._id],
      memberCount: 1,
    });

    await CommunityMember.create({
      community: community._id,
      user: req.user._id,
    });

    return res.status(201).json({
      community: serializeCommunity(community.toObject(), {
        isMember: true,
        isModerator: true,
        postCount: 0,
        includeBanDetails: true,
      }),
    });
  } catch (err) {
    for (const fileId of uploadedIds) {
      deleteFileById(fileId).catch(() => {});
    }
    throw err;
  }
});

const getCommunity = asyncHandler(async (req, res) => {
  const nameLower = String(req.params.name || '').trim().toLowerCase();
  if (!nameLower) {
    throw new AppError('Community name is required.', 400, 'VALIDATION_ERROR');
  }

  const community = await Community.findOne({ nameLower })
    .populate('creator', '_id username displayName avatarFileId')
    .populate('moderators', '_id username displayName avatarFileId')
    .populate('bannedUsers', '_id username displayName avatarFileId')
    .lean();

  if (!community) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }

  const userId = req.user ? req.user.id : null;
  const isMod = userId ? isUserModerator(community, userId) : false;

  const [postCount, membership] = await Promise.all([
    Post.countDocuments({ community: community._id, status: 'active' }),
    userId
      ? CommunityMember.findOne({ community: community._id, user: userId }).select('_id').lean()
      : null,
  ]);

  const serialized = serializeCommunity(community, {
    isMember: Boolean(membership),
    isModerator: isMod,
    postCount,
    includeBanDetails: isMod,
  });

  serialized.moderatorDetails = Array.isArray(community.moderators)
    ? community.moderators.filter(Boolean)
    : [];

  return res.status(200).json({ community: serialized });
});

/**
 * ACID transaction-wrapped idempotent community join.
 * Guarantees CommunityMember insert and memberCount increment commit atomically.
 */
const joinCommunity = asyncHandler(async (req, res) => {
  const nameLower = String(req.params.name || '').trim().toLowerCase();

  const result = await runCommunityTransaction(async (session) => {
    const community = await Community.findOne({ nameLower })
      .select('_id name memberCount bannedUsers')
      .session(session);

    if (!community) {
      throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
    }

    const isBanned =
      Array.isArray(community.bannedUsers) &&
      community.bannedUsers.some((id) => id.toString() === req.user.id);
    if (isBanned) {
      throw new AppError(
        `You are banned from r/${community.name}.`,
        403,
        'BANNED_FROM_COMMUNITY'
      );
    }

    const existing = await CommunityMember.findOne({
      community: community._id,
      user: req.user._id,
    })
      .select('_id')
      .session(session);

    if (existing) {
      return {
        community: community.name,
        isMember: true,
        alreadyMember: true,
        memberCount: Math.max(0, Number(community.memberCount) || 0),
      };
    }

    await CommunityMember.create(
      [
        {
          community: community._id,
          user: req.user._id,
        },
      ],
      { session }
    );

    const updated = await Community.findByIdAndUpdate(
      community._id,
      { $inc: { memberCount: 1 } },
      { new: true, select: 'memberCount', session }
    );

    return {
      community: community.name,
      isMember: true,
      alreadyMember: false,
      memberCount: Math.max(0, Number(updated ? updated.memberCount : community.memberCount + 1) || 0),
    };
  });

  return res.status(200).json(result);
});

/**
 * ACID transaction-wrapped idempotent community leave.
 * Guarantees CommunityMember delete and memberCount decrement commit atomically without going negative.
 */
const leaveCommunity = asyncHandler(async (req, res) => {
  const nameLower = String(req.params.name || '').trim().toLowerCase();

  const result = await runCommunityTransaction(async (session) => {
    const community = await Community.findOne({ nameLower })
      .select('_id name memberCount')
      .session(session);

    if (!community) {
      throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
    }

    const deleted = await CommunityMember.findOneAndDelete(
      { community: community._id, user: req.user._id },
      { session }
    );

    if (!deleted) {
      return {
        community: community.name,
        isMember: false,
        wasMember: false,
        memberCount: Math.max(0, Number(community.memberCount) || 0),
      };
    }

    const updated = await Community.findOneAndUpdate(
      { _id: community._id, memberCount: { $gt: 0 } },
      { $inc: { memberCount: -1 } },
      { new: true, select: 'memberCount', session }
    );

    return {
      community: community.name,
      isMember: false,
      wasMember: true,
      memberCount: Math.max(0, Number(updated ? updated.memberCount : 0) || 0),
    };
  });

  return res.status(200).json(result);
});

const updateCommunitySettings = asyncHandler(async (req, res) => {
  const nameLower = String(req.params.name || '').trim().toLowerCase();
  const community = await Community.findOne({ nameLower });
  if (!community) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }
  if (!isUserModerator(community, req.user.id)) {
    throw new AppError('Only community moderators can update settings.', 403, 'MOD_REQUIRED');
  }

  let changed = false;
  if (req.body.description !== undefined) {
    community.description = String(req.body.description).trim().slice(0, 500);
    changed = true;
  }
  if (req.body.rules !== undefined) {
    community.rules = sanitizeRulesInput(req.body.rules);
    changed = true;
  }
  if (req.body.flairs !== undefined) {
    community.flairs = sanitizeFlairsInput(req.body.flairs);
    changed = true;
  }

  if (!changed) {
    throw new AppError('Provide at least one field to update (description, rules, or flairs).', 400, 'VALIDATION_ERROR');
  }

  await community.save();
  const serialized = await fetchPopulatedCommunityForMod(community._id, req.user.id);
  return res.status(200).json({ community: serialized });
});

const banUser = asyncHandler(async (req, res) => {
  const nameLower = String(req.params.name || '').trim().toLowerCase();
  const usernameLower = String(req.body.username || '').trim().replace(/^u\//i, '').toLowerCase();
  if (!usernameLower) {
    throw new AppError('Username is required.', 400, 'VALIDATION_ERROR');
  }

  const targetUser = await User.findOne({ usernameLower })
    .select('_id username displayName')
    .lean();
  if (!targetUser) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  const communityDoc = await runCommunityTransaction(async (session) => {
    const community = await Community.findOne({ nameLower })
      .select('_id name moderators bannedUsers memberCount')
      .session(session);
    if (!community) {
      throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
    }
    if (!isUserModerator(community, req.user.id)) {
      throw new AppError('Only community moderators can ban users.', 403, 'MOD_REQUIRED');
    }
    if (isUserModerator(community, targetUser._id.toString())) {
      throw new AppError('Cannot ban a community moderator.', 400, 'CANNOT_BAN_MODERATOR');
    }

    await Community.updateOne(
      { _id: community._id },
      { $addToSet: { bannedUsers: targetUser._id } },
      { session }
    );

    const removedMembership = await CommunityMember.findOneAndDelete(
      { community: community._id, user: targetUser._id },
      { session }
    );
    if (removedMembership) {
      await Community.updateOne(
        { _id: community._id, memberCount: { $gt: 0 } },
        { $inc: { memberCount: -1 } },
        { session }
      );
    }

    return community;
  });

  tryCreateNotification({
    recipient: targetUser._id,
    actor: req.user._id,
    type: 'mod_action',
    title: `You were banned from r/${communityDoc.name}`,
    body: `A moderator banned your account from posting, commenting, or joining r/${communityDoc.name}.`,
    link: `/r/${communityDoc.name}`,
  });

  const serialized = await fetchPopulatedCommunityForMod(communityDoc._id, req.user.id);
  return res.status(200).json({ community: serialized });
});

const unbanUser = asyncHandler(async (req, res) => {
  const nameLower = String(req.params.name || '').trim().toLowerCase();
  const usernameLower = String(req.params.username || '').trim().replace(/^u\//i, '').toLowerCase();

  const [community, targetUser] = await Promise.all([
    Community.findOne({ nameLower }).select('_id name moderators').lean(),
    User.findOne({ usernameLower }).select('_id username').lean(),
  ]);

  if (!community) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }
  if (!isUserModerator(community, req.user.id)) {
    throw new AppError('Only community moderators can unban users.', 403, 'MOD_REQUIRED');
  }
  if (!targetUser) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  await Community.updateOne(
    { _id: community._id },
    { $pull: { bannedUsers: targetUser._id } }
  );

  const serialized = await fetchPopulatedCommunityForMod(community._id, req.user.id);
  return res.status(200).json({ community: serialized });
});

module.exports = {
  runCommunityTransaction,
  serializeCommunity,
  listCommunities,
  createCommunity,
  getCommunity,
  joinCommunity,
  leaveCommunity,
  updateCommunitySettings,
  banUser,
  unbanUser,
};
