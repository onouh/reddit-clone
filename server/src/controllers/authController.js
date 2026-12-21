const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const CommunityMember = require('../models/CommunityMember');
const Community = require('../models/Community');
const {
  REFRESH_COOKIE_NAME,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  extractBearerToken,
  resolveUserFromToken,
} = require('../middleware/auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const BCRYPT_SALT_ROUNDS = 10;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('__anti_reddit_timing_guard__', BCRYPT_SALT_ROUNDS);

function serializeAuthUser(user) {
  return {
    id: user._id.toString(),
    _id: user._id,
    username: user.username,
    email: user.email,
    displayName: user.displayName || user.username,
    bio: user.bio || '',
    avatarFileId: user.avatarFileId || null,
    postKarma: user.postKarma || 0,
    commentKarma: user.commentKarma || 0,
    karma: (user.postKarma || 0) + (user.commentKarma || 0),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function buildSessionData(user) {
  const [memberships, moderated] = await Promise.all([
    CommunityMember.find({ user: user._id })
      .populate('community', 'name iconFileId memberCount moderators')
      .sort({ joinedAt: -1 })
      .lean(),
    Community.find({ moderators: user._id }).select('name').lean(),
  ]);

  const joinedCommunities = memberships
    .map((m) => m.community)
    .filter(Boolean)
    .map((c) => ({
      id: c._id.toString(),
      _id: c._id,
      name: c.name,
      iconFileId: c.iconFileId || null,
      memberCount: c.memberCount || 0,
      isModerator: Array.isArray(c.moderators)
        ? c.moderators.some((modId) => String(modId) === user._id.toString())
        : false,
    }));

  const savedPostIds = Array.isArray(user.savedPosts)
    ? user.savedPosts.map((id) => id.toString())
    : [];

  return {
    user: serializeAuthUser(user),
    joinedCommunities,
    moderatedCommunities: moderated.map((c) => c.name),
    savedPostIds,
  };
}

const register = asyncHandler(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const displayName =
    req.body.displayName !== undefined ? String(req.body.displayName).trim() : '';

  const usernameLower = username.toLowerCase();

  const existing = await User.findOne({
    $or: [{ usernameLower }, { email }],
  })
    .select('usernameLower email')
    .lean();

  if (existing) {
    if (existing.usernameLower === usernameLower) {
      throw new AppError('That username is already taken.', 409, 'USERNAME_TAKEN');
    }
    throw new AppError('An account with that email already exists.', 409, 'EMAIL_TAKEN');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  const user = await User.create({
    username,
    usernameLower,
    email,
    passwordHash,
    displayName: displayName || username,
    refreshTokenVersion: 0,
  });

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  setRefreshCookie(res, refreshToken);

  return res.status(201).json({
    user: serializeAuthUser(user),
    token: accessToken,
    joinedCommunities: [],
    moderatedCommunities: [],
    savedPostIds: [],
  });
});

const login = asyncHandler(async (req, res) => {
  const rawIdentifier = req.body.identifier ?? req.body.email ?? req.body.username ?? '';
  const identifier = String(rawIdentifier).trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!identifier || !password) {
    throw new AppError('Username/email and password are required.', 400, 'VALIDATION_ERROR');
  }

  const user = await User.findOne({
    $or: [{ email: identifier }, { usernameLower: identifier }],
  }).select('+passwordHash +refreshTokenVersion');

  if (!user?.passwordHash) {
    // Run dummy compare to keep response timing closer to an existing-account check
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    throw new AppError('Invalid credentials.', 401, 'INVALID_CREDENTIALS');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    throw new AppError('Invalid credentials.', 401, 'INVALID_CREDENTIALS');
  }

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  setRefreshCookie(res, refreshToken);

  const sessionData = await buildSessionData(user);

  return res.status(200).json({
    ...sessionData,
    token: accessToken,
  });
});

const refresh = asyncHandler(async (req, res) => {
  const rawCookie = req.cookies ? req.cookies[REFRESH_COOKIE_NAME] : null;
  if (!rawCookie || typeof rawCookie !== 'string') {
    clearRefreshCookie(res);
    throw new AppError('Refresh token required.', 401, 'REFRESH_REQUIRED');
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(rawCookie);
  } catch {
    clearRefreshCookie(res);
    throw new AppError('Invalid or expired refresh token.', 401, 'INVALID_REFRESH_TOKEN');
  }

  if (
    !decoded ||
    decoded.type !== 'refresh' ||
    !decoded.sub ||
    !mongoose.isValidObjectId(decoded.sub)
  ) {
    clearRefreshCookie(res);
    throw new AppError('Invalid refresh token payload.', 401, 'INVALID_REFRESH_TOKEN');
  }

  const user = await User.findById(decoded.sub).select('+refreshTokenVersion').lean();
  if (!user) {
    clearRefreshCookie(res);
    throw new AppError('Account not found.', 401, 'INVALID_REFRESH_TOKEN');
  }

  const currentVersion = Number.isInteger(user.refreshTokenVersion) ? user.refreshTokenVersion : 0;
  if (decoded.ver !== currentVersion) {
    clearRefreshCookie(res);
    throw new AppError('Refresh token has been revoked.', 401, 'REFRESH_REVOKED');
  }

  // Rotate refresh cookie (same version, renewed expiry) + issue fresh 15m access token
  const accessToken = signAccessToken(user);
  const nextRefreshToken = signRefreshToken(user);
  setRefreshCookie(res, nextRefreshToken);

  const sessionData = await buildSessionData(user);

  return res.status(200).json({
    ...sessionData,
    token: accessToken,
  });
});

const logout = asyncHandler(async (req, res) => {
  let userId = null;

  // Prefer refresh cookie identity if valid
  const rawCookie = req.cookies ? req.cookies[REFRESH_COOKIE_NAME] : null;
  if (rawCookie && typeof rawCookie === 'string') {
    try {
      const decoded = verifyRefreshToken(rawCookie);
      if (decoded && decoded.type === 'refresh' && mongoose.isValidObjectId(decoded.sub)) {
        userId = decoded.sub;
      }
    } catch {
      // Ignore expired/invalid refresh cookie on logout
    }
  }

  // Fall back to Bearer access token if refresh cookie wasn't valid/present
  if (!userId) {
    const bearer = extractBearerToken(req);
    if (bearer) {
      try {
        const reqUser = await resolveUserFromToken(bearer);
        if (reqUser) {
          userId = reqUser.id;
        }
      } catch {
        // Ignore expired/invalid access token on logout
      }
    }
  }

  if (userId) {
    await User.updateOne({ _id: userId }, { $inc: { refreshTokenVersion: 1 } });
  }

  clearRefreshCookie(res);
  return res.status(200).json({ ok: true });
});

const me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).lean();
  if (!user) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  const sessionData = await buildSessionData(user);
  return res.status(200).json(sessionData);
});

module.exports = {
  register,
  login,
  refresh,
  logout,
  me,
  serializeAuthUser,
};
