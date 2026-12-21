const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { SignJWT, generateKeyPair, exportPKCS8, jwtVerify } = require('jose');
const { createApp } = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const OAuthFlow = require('../src/models/OAuthFlow');
const oauth = require('../src/services/oauthService');

test('OAuth signup and returning login use verified identities and single-use, browser-bound state', {
  timeout: 90000,
}, async (t) => {
  const rsa = await generateKeyPair('RS256');
  const apple = await generateKeyPair('ES256');
  const settings = {
    OAUTH_ORIGIN: 'https://example.test',
    GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret',
    GITHUB_CLIENT_ID: 'github-id', GITHUB_CLIENT_SECRET: 'github-secret',
    APPLE_CLIENT_ID: 'apple-id', APPLE_TEAM_ID: 'team', APPLE_KEY_ID: 'key',
    APPLE_PRIVATE_KEY: await exportPKCS8(apple.privateKey),
  };
  for (const [key, value] of Object.entries(settings)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    });
  }
  const replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  t.after(async () => { await disconnectDB(); await replica.stop(); });
  await connectDB(replica.getUri());
  await Promise.all([User.init(), OAuthFlow.init()]);
  const app = createApp();
  const api = request(app);
  const base = '/api/auth/oauth/';
  const discovery = await api.get(base + 'providers').expect(200);
  assert.deepEqual(discovery.body.providers.map((p) => p.id), ['google', 'apple', 'github']);
  assert.ok(!discovery.text.includes('secret'));
  await api.get(base + 'unknown').expect(404);

  const configure = oauth.configuration;
  t.mock.method(oauth, 'configuration', (id) => ({ ...configure(id), keys: rsa.publicKey }));
  let params;
  let subject = 'identity';
  let verified = true;
  let badNonce = false;
  let exchanges = 0;
  const checks = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const json = (value) => ({ ok: true, json: async () => value });
    if (url === 'https://api.github.com/user') return json({ id: 42, login: 'octo' });
    if (url === 'https://api.github.com/user/emails') {
      return json([{ email: 'github@example.test', primary: true, verified }]);
    }
    exchanges++;
    const form = options.body;
    const provider = form.get('client_id').split('-')[0];
    checks.push(form.get('redirect_uri') === params.get('redirect_uri'));
    if (provider === 'apple') {
      await jwtVerify(form.get('client_secret'), apple.publicKey, {
        issuer: 'team', audience: 'https://appleid.apple.com', subject: 'apple-id',
      });
    } else {
      checks.push(createHash('sha256').update(form.get('code_verifier')).digest('base64url') ===
        params.get('code_challenge'));
    }
    if (provider === 'github') return json({ access_token: 'mock-provider-token' });
    const idToken = await new SignJWT({
      email: provider + '@example.test', email_verified: verified,
      nonce: badNonce ? 'wrong' : params.get('nonce'),
    }).setProtectedHeader({ alg: 'RS256' }).setSubject(subject)
      .setIssuer(provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com')
      .setAudience(form.get('client_id')).setIssuedAt().setExpirationTime('5m').sign(rsa.privateKey);
    return json({ id_token: idToken });
  });

  async function start(provider) {
    const result = await api.get(base + provider).expect(302);
    params = new URL(result.headers.location).searchParams;
    const cookie = result.headers['set-cookie'][0];
    assert.match(cookie, /HttpOnly/);
    if (provider === 'apple') {
      assert.match(cookie, /SameSite=None/);
      assert.match(cookie, /Secure/);
      assert.equal(params.get('response_mode'), 'form_post');
    }
    const data = { state: params.get('state'), code: 'sample-code' };
    const path = base + provider + '/callback';
    return (browser = cookie.split(';')[0]) => {
      const req = provider === 'apple'
        ? api.post(path).set('Origin', 'https://appleid.apple.com').type('form').send(data)
        : api.get(path).query(data);
      return req.set('Cookie', browser).expect(303);
    };
  }

  const expired = await start('google');
  await OAuthFlow.updateOne({ state: params.get('state') }, { $set: { expiresAt: new Date(0) } });
  assert.equal((await expired()).headers.location, '/login?oauth=invalid');
  const callback = await start('google');
  assert.equal((await callback('oauth_google=wrong')).headers.location, '/login?oauth=invalid');
  assert.equal(exchanges, 0);
  for (const provider of ['google', 'apple', 'github']) {
    const complete = provider === 'google' ? callback : await start(provider);
    const result = await complete();
    assert.equal(result.headers.location, '/login?oauth=success');
    const refresh = result.headers['set-cookie'].find((cookie) => cookie.startsWith('refreshToken='));
    assert.match(refresh, /HttpOnly/);
    const session = await api.post('/api/auth/refresh').set('Cookie', refresh.split(';')[0]).expect(200);
    assert.equal(session.body.user.email, provider + '@example.test');
    assert.ok(session.body.token);
    assert.equal(session.body.user.oauthId, undefined);
    assert.equal((await complete()).headers.location, '/login?oauth=invalid');
  }
  assert.equal(exchanges, 3);
  // A preexisting password user with the same email cannot be silently linked.
  await api.post('/api/auth/register').send({
    email: 'password@example.test', username: 'password_user', password: 'example-only-password',
  }).expect(201);
  const passwordCallback = await start('google');
  const originalExchange = oauth.exchange;
  t.mock.method(oauth, 'exchange', async () => ({ subject: 'new-google-id', email: 'password@example.test' }));
  assert.equal((await passwordCallback()).headers.location, '/login?oauth=conflict');
  oauth.exchange.mock.restore();
  assert.equal(oauth.exchange, originalExchange);
  await api.post('/api/auth/login').send({
    identifier: 'password_user', password: 'example-only-password',
  }).expect(200);
  verified = false;
  assert.equal((await (await start('apple'))()).headers.location, '/login?oauth=success');
  subject = 'another-user';
  assert.equal((await (await start('google'))()).headers.location, '/login?oauth=email');
  verified = true;
  assert.equal((await (await start('google'))()).headers.location, '/login?oauth=conflict');
  badNonce = true;
  assert.equal((await (await start('google'))()).headers.location, '/login?oauth=failed');
  assert.equal(await User.countDocuments(), 4);
  assert.ok(checks.every(Boolean));
  await api.post('/api/auth/login').send({ identifier: 'google@example.test', password: 'anything' }).expect(401);
});
