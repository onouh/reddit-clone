const { createHash } = require('node:crypto');
const { createRemoteJWKSet, jwtVerify, importPKCS8, SignJWT } = require('jose');
const { env } = require('../config/env');

const providers = {
  google: {
    name: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    keys: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
  },
  apple: {
    name: 'Apple',
    authorize: 'https://appleid.apple.com/auth/authorize',
    token: 'https://appleid.apple.com/auth/token',
    scope: 'email',
    issuer: 'https://appleid.apple.com',
    keys: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')),
  },
  github: {
    name: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
  },
};

function configuration(id) {
  if (!Object.hasOwn(providers, id)) return null;
  const prefix = id.toUpperCase();
  const clientId = process.env[prefix + '_CLIENT_ID']?.trim();
  const secret = process.env[prefix + '_CLIENT_SECRET']?.trim();
  const origin = process.env.OAUTH_ORIGIN?.trim() || (env.isProduction ? '' : 'http://localhost:5173');
  if (!clientId || !origin) return null;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  const local = !env.isProduction && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
  if (id === 'apple') {
    if (url.protocol !== 'https:' || local || !process.env.APPLE_TEAM_ID ||
        !process.env.APPLE_KEY_ID || !process.env.APPLE_PRIVATE_KEY) return null;
  } else if (!secret) return null;

  const start = url.origin + '/api/auth/oauth/' + id;
  return { ...providers[id], id, start, clientId, secret, redirectUri: start + '/callback' };
}

function availableProviders() {
  return Object.keys(providers).map(configuration).filter(Boolean)
    .map(({ id, name, start }) => ({ id, name, start }));
}

function authorizationUrl(config, flow) {
  const url = new URL(config.authorize);
  const params = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri,
    response_type: 'code', scope: config.scope, state: flow.state,
  });
  if (config.issuer) params.set('nonce', flow.nonce);
  if (config.id === 'apple') {
    params.set('response_mode', 'form_post');
  } else {
    params.set('code_challenge_method', 'S256');
    params.set('code_challenge', createHash('sha256').update(flow.verifier).digest('base64url'));
  }
  url.search = params.toString();
  return url.toString();
}

async function appleSecret(clientId) {
  const key = await importPKCS8(process.env.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: process.env.APPLE_KEY_ID })
    .setIssuer(process.env.APPLE_TEAM_ID).setSubject(clientId)
    .setAudience('https://appleid.apple.com').setIssuedAt().setExpirationTime('5m').sign(key);
}

async function readJson(url, options) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('OAuth provider request failed');
  const data = await response.json();
  if (!data || data.error) throw new Error('OAuth provider rejected request');
  return data;
}

async function githubIdentity(token) {
  if (!token) throw new Error('Missing GitHub token');
  const headers = {
    Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'Threadit',
  };
  const [account, emails] = await Promise.all([
    readJson('https://api.github.com/user', { headers }),
    readJson('https://api.github.com/user/emails', { headers }),
  ]);
  if (!Number.isSafeInteger(account.id)) throw new Error('Invalid GitHub account');
  const primary = emails.find((entry) => entry.primary === true && entry.verified === true);
  return { subject: String(account.id), email: primary?.email, name: account.name || account.login };
}

async function verifyIdentity(config, token, nonce) {
  const { payload } = await jwtVerify(token, config.keys, {
    issuer: config.issuer, audience: config.clientId, algorithms: ['RS256'],
    requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
  });
  if (payload.nonce !== nonce || (payload.azp && payload.azp !== config.clientId)) {
    throw new Error('Invalid identity token');
  }
  const verified = payload.email_verified === true || payload.email_verified === 'true';
  return { subject: payload.sub, email: verified ? payload.email : undefined, name: payload.name };
}

async function exchange(config, code, flow) {
  const params = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.id === 'apple' ? await appleSecret(config.clientId) : config.secret,
    code, grant_type: 'authorization_code', redirect_uri: config.redirectUri,
  });
  if (config.id !== 'apple') params.set('code_verifier', flow.verifier);
  const tokens = await readJson(config.token, {
    method: 'POST', headers: { Accept: 'application/json' }, body: params,
  });
  if (config.id === 'github') return githubIdentity(tokens.access_token);
  return verifyIdentity(config, tokens.id_token, flow.nonce);
}

module.exports = { configuration, availableProviders, authorizationUrl, exchange, verifyIdentity };
