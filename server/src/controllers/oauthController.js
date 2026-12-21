const { randomBytes, createHash } = require('node:crypto');
const User = require('../models/User');
const OAuthFlow = require('../models/OAuthFlow');
const oauth = require('../services/oauthService');
const { setRefreshCookie, signRefreshToken } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

const lifetime = 10 * 60 * 1000;
const random = () => randomBytes(32).toString('base64url');
const digest = (value) => createHash('sha256').update(value).digest('hex');

function cookieOptions(config) {
  return {
    httpOnly: true, secure: config.start.startsWith('https:'),
    sameSite: config.id === 'apple' ? 'none' : 'lax',
    path: '/api/auth/oauth/' + config.id + '/callback',
  };
}

function list(req, res) {
  res.set('Cache-Control', 'no-store').json({ providers: oauth.availableProviders() });
}

const start = asyncHandler(async (req, res) => {
  const config = oauth.configuration(req.params.provider);
  if (!config) return res.status(404).json({ error: { message: 'Provider unavailable.' } });
  const binding = random();
  const flow = await OAuthFlow.create({
    provider: config.id, binding: digest(binding), state: random(), nonce: random(),
    verifier: random(), expiresAt: new Date(Date.now() + lifetime),
  });
  res.cookie('oauth_' + config.id, binding, { ...cookieOptions(config), maxAge: lifetime });
  res.set('Cache-Control', 'no-store').redirect(oauth.authorizationUrl(config, flow));
});

async function findOrCreateUser(provider, identity) {
  if (typeof identity.subject !== 'string' || !identity.subject) throw new Error('Missing subject');
  const oauthId = provider + ':' + identity.subject;
  await User.init();
  const existing = await User.findOne({ oauthId }).select('+refreshTokenVersion');
  if (existing) return existing;

  // Never link an existing password or social account by email alone.
  const email = identity.email?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) return null;
  const base = (identity.name || email.split('@')[0]).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 15);
  const username = (base || 'user') + '_' + randomBytes(4).toString('hex');
  try {
    return await User.create({
      oauthId, email, username, displayName: identity.name?.trim().slice(0, 60) || username,
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    // Concurrent first sign-ins can only reuse the exact provider identity.
    return User.findOne({ oauthId }).select('+refreshTokenVersion');
  }
}

const callback = asyncHandler(async (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  const finish = (status) => res.redirect(303, '/login?oauth=' + status);
  const config = oauth.configuration(req.params.provider);
  if (!config || (config.id === 'apple') !== (req.method === 'POST')) return finish('invalid');
  const { code, state, error } = req.method === 'POST' ? req.body : req.query;
  const key = 'oauth_' + config.id;
  const binding = req.cookies[key];
  if (typeof binding !== 'string' || typeof state !== 'string' || !state) return finish('invalid');
  const flow = await OAuthFlow.findOneAndDelete({
    state, provider: config.id, binding: digest(binding), expiresAt: { $gt: new Date() },
  }).lean();
  if (!flow) return finish('invalid');
  res.clearCookie(key, cookieOptions(config));
  if (error || typeof code !== 'string' || !code) return finish('cancelled');

  try {
    const identity = await oauth.exchange(config, code, flow);
    const user = await findOrCreateUser(config.id, identity);
    if (!user) return finish(identity.email ? 'conflict' : 'email');
    setRefreshCookie(res, signRefreshToken(user));
    return finish('success');
  } catch {
    // Never log the provider response, token, or authorization code.
    return finish('failed');
  }
});

module.exports = { list, start, callback };
