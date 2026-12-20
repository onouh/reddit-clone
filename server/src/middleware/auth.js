const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { env } = require('../config/env');
const User = require('../models/User');
const { AppError } = require('./errorHandler');

const REFRESH_COOKIE_NAME = 'refreshToken';

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      username: user.username,
      type: 'access',
    },
    env.jwtSecret,
    {
      expiresIn: env.jwtAccessExpiresIn,
      algorithm: 'HS256',
    }
  );
}

// Backwards-compatible alias
const signToken = signAccessToken;

function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      username: user.username,
      ver: Number.isInteger(user.refreshTokenVersion) ? user.refreshTokenVersion : 0,
      type: 'refresh',
    },
    env.jwtRefreshSecret,
    {
      expiresIn: env.jwtRefreshExpiresIn,
      algorithm: 'HS256',
    }
  );
}

function verifyToken(token) {
  return jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
}

function verifyRefreshToken(token) {
  return jwt.verify(token, env.jwtRefreshSecret, { algorithms: ['HS256'] });
}

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    sameSite: env.crossSiteCookies ? 'none' : 'lax',
    secure: env.isProduction || env.crossSiteCookies,
    path: '/api/auth',
  };
}

function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE_NAME, token, getRefreshCookieOptions());
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions());
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') {
    return null;
  }
  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') {
    return null;
  }
  return parts[1] || null;
}

function formatReqUser(userDoc) {
  return {
    id: userDoc._id.toString(),
    _id: userDoc._id,
    username: userDoc.username,
    email: userDoc.email,
    displayName: userDoc.displayName || userDoc.username,
  };
}

async function resolveUserFromToken(token) {
  const decoded = verifyToken(token);
  if (!decoded || !decoded.sub || !mongoose.isValidObjectId(decoded.sub)) {
    return null;
  }
  if (decoded.type && decoded.type !== 'access') {
    return null;
  }
  const user = await User.findById(decoded.sub)
    .select('_id username email displayName')
    .lean();
  if (!user) {
    return null;
  }
  return formatReqUser(user);
}

async function requireAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return next(new AppError('Authentication required.', 401, 'AUTH_REQUIRED'));
    }

    const reqUser = await resolveUserFromToken(token);
    if (!reqUser) {
      return next(new AppError('Authentication failed. User not found.', 401, 'INVALID_TOKEN'));
    }

    req.user = reqUser;
    return next();
  } catch (err) {
    return next(err);
  }
}

async function optionalAuth(req, res, next) {
  try {
    req.user = null;
    const token = extractBearerToken(req);
    if (!token) {
      return next();
    }

    try {
      const reqUser = await resolveUserFromToken(token);
      if (reqUser) {
        req.user = reqUser;
      }
    } catch {
      // Ignore invalid/expired token on optional auth routes
      req.user = null;
    }

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  REFRESH_COOKIE_NAME,
  signToken,
  signAccessToken,
  signRefreshToken,
  verifyToken,
  verifyRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  extractBearerToken,
  resolveUserFromToken,
  requireAuth,
  optionalAuth,
};
