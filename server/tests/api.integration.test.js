const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const request = require('supertest');
const YAML = require('yamljs');
const { Server: SocketIOServer } = require('socket.io');
const { io: ioClient } = require('socket.io-client');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const { env } = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const { createApp } = require('../src/app');
const { detectImageMime } = require('../src/middleware/upload');
const { escapeRegex } = require('../src/controllers/searchController');
const {
  computeContentHash,
  isSummaryCacheValid,
  summarizePost,
  summarizeThread,
  generateModAssist,
} = require('../src/services/aiService');
const { buildParticipantsKey, sendMessage } = require('../src/services/chatService');
const { initChatSocket } = require('../src/socket/chatSocket');
const User = require('../src/models/User');
const Community = require('../src/models/Community');
const CommunityMember = require('../src/models/CommunityMember');
const Post = require('../src/models/Post');
const Comment = require('../src/models/Comment');
const Vote = require('../src/models/Vote');
const Conversation = require('../src/models/Conversation');
const Message = require('../src/models/Message');
const Report = require('../src/models/Report');
const Notification = require('../src/models/Notification');

const app = createApp();

// ---------------------------------------------------------------------------
// 1. Deliverables & Spec Integrity
// ---------------------------------------------------------------------------
test('OpenAPI YAML v2 & Postman v2.1 collection parse cleanly with all upgraded endpoints', () => {
  const openApiPath = path.resolve(__dirname, '../docs/openapi.yaml');
  assert.ok(fs.existsSync(openApiPath));
  const spec = YAML.load(openApiPath);
  assert.equal(spec.openapi, '3.0.3');
  assert.ok(spec.components?.securitySchemes?.bearerAuth);
  assert.ok(spec.components?.securitySchemes?.refreshCookie);

  for (const requiredPath of [
    '/health',
    '/auth/register',
    '/auth/login',
    '/auth/refresh',
    '/auth/logout',
    '/auth/me',
    '/users/me/saved',
    '/communities/{name}/settings',
    '/communities/{name}/mod/ban',
    '/posts/{id}/save',
    '/posts/{id}/summarize',
    '/posts/{id}/summarize-thread',
    '/reports',
    '/communities/{name}/mod/reports',
    '/communities/{name}/mod/reports/{reportId}/assist',
    '/notifications',
    '/notifications/read-all',
    '/chat/conversations',
    '/media/{fileId}',
  ]) {
    assert.ok(spec.paths[requiredPath], `OpenAPI missing path: ${requiredPath}`);
  }

  const postmanPath = path.resolve(__dirname, '../../docs/reddit-clone.postman_collection.json');
  const parsed = JSON.parse(fs.readFileSync(postmanPath, 'utf8'));
  assert.ok(Array.isArray(parsed.item) && parsed.item.length >= 12);

  const svgPath = path.resolve(__dirname, '../../docs/database-schema.svg');
  assert.ok(fs.existsSync(svgPath), 'docs/database-schema.svg must exist');
  assert.ok(fs.statSync(svgPath).size > 2000);
});

// ---------------------------------------------------------------------------
// 2. Security Helpers, Validation & Health
// ---------------------------------------------------------------------------
test('Health, auth validation, ObjectId guards, regex escaping, magic bytes & safe model transforms', async () => {
  const health = await request(app).get('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  const badReg = await request(app)
    .post('/api/auth/register')
    .send({ username: 'a', email: 'not-email', password: '123' });
  assert.equal(badReg.status, 400);

  const badMedia = await request(app).get('/api/media/not-valid');
  assert.equal(badMedia.status, 400);
  assert.equal(badMedia.body.error?.code, 'INVALID_ID');

  const unauthChat = await request(app).get('/api/chat/conversations');
  assert.equal(unauthChat.status, 401);

  const unauthNotif = await request(app).get('/api/notifications');
  assert.equal(unauthNotif.status, 401);

  const malicious = '(a+)+$ [test].*?^\\';
  const escaped = escapeRegex(malicious);
  assert.ok(new RegExp(escaped, 'i').test(malicious));
  assert.equal(new RegExp(escaped, 'i').test('aaaaaaaaaaaa'), false);

  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpegMagic = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const svgPayload = Buffer.from('<svg onload=alert(1)></svg>', 'utf8');
  assert.equal(detectImageMime(pngMagic), 'image/png');
  assert.equal(detectImageMime(jpegMagic), 'image/jpeg');
  assert.equal(detectImageMime(svgPayload), null);

  const userDoc = new User({
    username: 'safe_user',
    email: 'safe@example.com',
    passwordHash: '$2a$10$secret',
    refreshTokenVersion: 3,
  });
  const json = userDoc.toJSON();
  assert.equal(json.passwordHash, undefined);
  assert.equal(json.refreshTokenVersion, undefined);
  assert.equal(buildParticipantsKey('bbb', 'aaa'), 'aaa:bbb');

  await assert.rejects(
    () => sendMessage({ conversationId: '6601a2b3c4d5e6f7a8b9c0d1', senderId: '6601a2b3c4d5e6f7a8b9c0d2', body: '   ' }),
    /cannot be empty/i
  );
  await assert.rejects(
    () => sendMessage({ conversationId: '6601a2b3c4d5e6f7a8b9c0d1', senderId: '6601a2b3c4d5e6f7a8b9c0d2', body: 'x'.repeat(2001) }),
    /2000 characters/i
  );
});

// ---------------------------------------------------------------------------
// 3. Multi-Provider AI, SHA-256 ContentHash Caching & Offline Extractive Fallback
// ---------------------------------------------------------------------------
test('aiService: local extractive fallback (no API keys), SHA-256 caching, thread digest & mod-assist', async () => {
  const originalGemini = env.geminiApiKey;
  const originalOpenAI = env.openaiApiKey;

  try {
    env.geminiApiKey = '';
    env.openaiApiKey = '';

    const doc = {
      title: 'MongoDB Transactions Guide',
      body: 'MongoDB snapshot isolation prevents lost updates during concurrent votes. Unique compound indexes stop duplicate vote documents under heavy contention. Bounded retries handle WriteConflict gracefully.',
      type: 'text',
      linkUrl: null,
      aiSummary: null,
      aiSummaryHash: null,
      aiSummaryGeneratedAt: null,
      aiSummaryProvider: null,
      editedAt: null,
      async save() {},
    };

    const first = await summarizePost(doc);
    assert.equal(first.cached, false);
    assert.equal(first.provider, 'local-extractive');
    assert.ok(first.summary.startsWith('- '));

    // Cache hit via matching SHA-256 hash
    assert.equal(isSummaryCacheValid(doc), true);
    const second = await summarizePost(doc);
    assert.equal(second.cached, true);
    assert.equal(second.summary, first.summary);

    // Content change invalidates SHA-256 cache even without changing editedAt
    doc.body = 'Completely updated explanation about GridFS binary media storage and magic bytes.';
    assert.notEqual(doc.aiSummaryHash, computeContentHash(`${doc.title}\n${doc.body}\n`));
    assert.equal(isSummaryCacheValid(doc), false);

    // Thread digest offline fallback + caching
    const comments = [
      { _id: 'c1', status: 'active', score: 10, body: 'Snapshot isolation worked great in our stress test.' },
      { _id: 'c2', status: 'active', score: 5, body: 'Bounded retries prevented transient errors from surfacing to users.' },
    ];
    const thread1 = await summarizeThread(doc, comments);
    assert.equal(thread1.cached, false);
    assert.equal(thread1.provider, 'local-extractive');
    const thread2 = await summarizeThread(doc, comments);
    assert.equal(thread2.cached, true);

    // Human-in-the-loop mod-assist advisory heuristic
    const assist = await generateModAssist({
      targetType: 'Post',
      targetTitle: 'Free crypto guaranteed profit scam click here',
      targetBody: 'https://a.example https://b.example https://c.example',
      reason: 'Obvious phishing spam',
      rules: [{ title: 'No spam', description: 'Zero tolerance for scams.' }],
    });
    assert.equal(assist.suggestedAction, 'remove');
    assert.equal(assist.provider, 'local-extractive');
    assert.ok(assist.rationale.length > 10);
  } finally {
    env.geminiApiKey = originalGemini;
    env.openaiApiKey = originalOpenAI;
  }
});

// ---------------------------------------------------------------------------
// 4. Full End-to-End Integration Suite on MongoMemoryReplSet + Live Socket.IO (0 skips!)
// ---------------------------------------------------------------------------
test('Full E2E: Auth Cookie Rotation, Bans, Link/Flair/Save, Reports/AI Mod-Assist, Live 1:1 + Group Chat & Notifications', { timeout: 90_000 }, async () => {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });

  const server = http.createServer(app);
  const io = new SocketIOServer(server, { cors: { origin: true, credentials: true } });
  app.set('io', io);
  initChatSocket(io);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const socketUrl = `http://127.0.0.1:${port}`;

  const sockets = [];
  const connectClient = (token) =>
    new Promise((resolve, reject) => {
      const sock = ioClient(socketUrl, {
        transports: ['websocket'],
        auth: token ? { token } : undefined,
        reconnection: false,
      });
      sockets.push(sock);
      sock.once('connect', () => resolve(sock));
      sock.once('connect_error', (err) => reject(err));
    });

  const originalGemini = env.geminiApiKey;
  const originalOpenAI = env.openaiApiKey;
  env.geminiApiKey = '';
  env.openaiApiKey = '';

  try {
    await connectDB(replSet.getUri());
    await Promise.all([
      User.syncIndexes(),
      Community.syncIndexes(),
      CommunityMember.syncIndexes(),
      Post.syncIndexes(),
      Comment.syncIndexes(),
      Vote.syncIndexes(),
      Conversation.syncIndexes(),
      Message.syncIndexes(),
      Report.syncIndexes(),
      Notification.syncIndexes(),
    ]);

    const register = async (username) => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ username, email: `${username}@test.local`, password: 'Password123!', displayName: username });
      assert.equal(res.status, 201);
      const cookies = res.headers['set-cookie'] || [];
      const refreshCookie = cookies.find((c) => c.startsWith('refreshToken=') && /httponly/i.test(c));
      assert.ok(refreshCookie, 'refreshToken cookie must be HttpOnly');
      assert.ok(!/max-age=/i.test(refreshCookie), 'refreshToken must be a session cookie (no Max-Age)');
      assert.ok(!/expires=/i.test(refreshCookie), 'refreshToken must be a session cookie (no Expires)');
      return {
        user: res.body.user,
        token: res.body.token,
        cookie: cookies.find((c) => c.startsWith('refreshToken=')),
      };
    };

    const alice = await register('alice_mod');
    const bob = await register('bob_member');
    const charlie = await register('charlie_user');

    // Refresh cookie rotation + logout revocation
    const refreshRes = await request(app).post('/api/auth/refresh').set('Cookie', alice.cookie);
    assert.equal(refreshRes.status, 200);
    assert.ok(refreshRes.body.token);
    const rotatedCookie = (refreshRes.headers['set-cookie'] || []).find((c) => c.startsWith('refreshToken='));
    assert.ok(rotatedCookie);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${refreshRes.body.token}`)
      .set('Cookie', rotatedCookie);
    assert.equal(logoutRes.status, 200);

    const revokedRes = await request(app).post('/api/auth/refresh').set('Cookie', rotatedCookie);
    assert.equal(revokedRes.status, 401, 'Revoked refresh cookie must be rejected after logout');

    // Re-login alice for remaining checks
    const aliceLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'alice_mod', password: 'Password123!' });
    assert.equal(aliceLogin.status, 200);
    const aliceLoginCookie = (aliceLogin.headers['set-cookie'] || []).find((c) =>
      c.startsWith('refreshToken=')
    );
    assert.ok(aliceLoginCookie && /httponly/i.test(aliceLoginCookie));
    assert.ok(!/max-age=/i.test(aliceLoginCookie));
    assert.ok(!/expires=/i.test(aliceLoginCookie));
    alice.token = aliceLogin.body.token;

    // Exercise a fresh, mixed-case community with no seeded votes.
    const fsar = '/api/communities/fsar';
    const owner = 'Bearer ' + alice.token;
    const member = 'Bearer ' + bob.token;
    const created = await request(app).post('/api/communities').set('Authorization', owner)
      .send({ name: 'FsAr' }).expect(201);
    const communityId = created.body.community.id;
    const left = await request(app).delete(fsar + '/join').set('Authorization', owner).expect(200);
    assert.equal(left.body.memberCount, 0);
    assert.equal(left.body.isMember, false);
    assert.equal(left.body.isModerator, true);
    await request(app).patch(fsar + '/settings').set('Authorization', owner)
      .send({ description: 'Still moderating' }).expect(200);
    await request(app).post(fsar + '/join').set('Authorization', member).expect(200);
    // A missing moderator reference must not break the directory.
    await Community.updateOne({ _id: communityId }, { $push: { moderators: null } });
    await request(app).get('/api/communities').set('Authorization', member).expect(200);
    await Community.updateOne({ _id: communityId }, { $push: { moderators: bob.user.id } });
    const modLeft = await request(app).delete(fsar + '/leave').set('Authorization', member).expect(200);
    assert.equal(modLeft.body.isModerator, true);
    await request(app).patch(fsar + '/settings').set('Authorization', member)
      .send({ description: 'Also still moderating' }).expect(200);
    const published = await request(app).post(fsar + '/posts').set('Authorization', member)
      .send({ title: 'Vote test', type: 'text', body: 'First post' }).expect(201);
    const targetId = published.body.post.id;
    for (const value of [1, -1, 0, 1]) {
      await request(app).post('/api/votes').set('Authorization', owner)
        .send({ targetId, targetType: 'Post', value }).expect(200);
      const feed = await request(app).get(fsar + '/posts').set('Authorization', owner).expect(200);
      assert.equal(feed.body.items[0].userVote, value);
      assert.equal(feed.body.items[0].score, value);
    }
    const voterSocket = await connectClient(alice.token);
    const observerSocket = await connectClient(bob.token);
    const nextUpdate = (socket) => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Missing live vote update')), 5000);
      socket.once('vote:updated', (update) => {
        clearTimeout(timeout);
        resolve(update);
      });
    });
    const flip = () => request(app).post('/api/votes').set('Authorization', owner)
      .send({ targetId, targetType: 'Post', value: -1, mode: 'set' }).expect(200);
    const [personal, publicScore, first, second] = await Promise.all([
      nextUpdate(voterSocket), nextUpdate(observerSocket), flip(), flip(),
    ]);
    assert.equal(personal.userVote, -1);
    assert.equal(publicScore.score, -1);
    assert.equal(publicScore.targetId, targetId);
    assert.equal(publicScore.userVote, undefined);
    assert.equal(first.body.voteVersion, publicScore.voteVersion);
    assert.equal(second.body.voteVersion, publicScore.voteVersion);
    assert.equal(first.body.delta + second.body.delta, -2);
    voterSocket.disconnect();
    observerSocket.disconnect();
    // Even the current owner cannot delete the community or its content.
    await request(app).delete(fsar).set('Authorization', owner).expect(404);
    const intact = await request(app).get(fsar).expect(200);
    assert.equal(intact.body.community.creator._id, alice.user.id);
    assert.equal(intact.body.community.memberCount, 0);
    assert.equal(intact.body.community.postCount, 1);
    assert.equal(await Vote.countDocuments({ targetId }), 1);

    // Create community + update rules & flairs
    const commRes = await request(app)
      .post('/api/communities')
      .set('Authorization', `Bearer ${alice.token}`)
      .field('name', 'e2e_hub')
      .field('description', 'Testing Wave U2 features');
    assert.equal(commRes.status, 201);

    const settingsRes = await request(app)
      .patch('/api/communities/e2e_hub/settings')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        rules: [{ title: 'No spam', description: 'Keep posts useful.' }],
        flairs: [{ text: 'Resource', color: '#0045AC' }],
      });
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.body.community.rules.length, 1);
    assert.equal(settingsRes.body.community.flairs.length, 1);

    // Reject javascript: link URL; accept valid https:// link post with flair
    const badLink = await request(app)
      .post('/api/communities/e2e_hub/posts')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ title: 'XSS Link', type: 'link', linkUrl: 'javascript:alert(1)' });
    assert.equal(badLink.status, 400);

    const goodLink = await request(app)
      .post('/api/communities/e2e_hub/posts')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        title: 'MongoDB Docs',
        type: 'link',
        linkUrl: 'https://www.mongodb.com/docs/',
        body: 'Official MongoDB documentation covering replica sets and transactions.',
        flair: { text: 'Resource', color: '#0045AC' },
      });
    assert.equal(goodLink.status, 201);
    assert.equal(goodLink.body.post.type, 'link');
    assert.equal(goodLink.body.post.flair.text, 'Resource');
    const postId = goodLink.body.post.id;

    // Home feed must reflect join/leave immediately (empty when 0 joined communities)
    const charlieHomeEmpty = await request(app)
      .get('/api/posts/feed?feed=home&page=1&limit=10')
      .set('Authorization', `Bearer ${charlie.token}`);
    assert.equal(charlieHomeEmpty.status, 200);
    assert.equal(charlieHomeEmpty.body.feed, 'home');
    assert.equal(charlieHomeEmpty.body.items.length, 0);
    assert.equal(charlieHomeEmpty.body.pagination.totalItems, 0);

    const charlieJoin = await request(app)
      .post('/api/communities/e2e_hub/join')
      .set('Authorization', `Bearer ${charlie.token}`);
    assert.equal(charlieJoin.status, 200);

    const charlieHomeJoined = await request(app)
      .get('/api/posts/feed?feed=home&page=1&limit=10')
      .set('Authorization', `Bearer ${charlie.token}`);
    assert.equal(charlieHomeJoined.status, 200);
    assert.ok(charlieHomeJoined.body.items.some((p) => p.id === postId));

    const charlieLeave = await request(app)
      .delete('/api/communities/e2e_hub/join')
      .set('Authorization', `Bearer ${charlie.token}`);
    assert.equal(charlieLeave.status, 200);

    const charlieHomeLeft = await request(app)
      .get('/api/posts/feed?feed=home&page=1&limit=10')
      .set('Authorization', `Bearer ${charlie.token}`);
    assert.equal(charlieHomeLeft.status, 200);
    assert.equal(charlieHomeLeft.body.items.length, 0);

    // Explore Communities search + pagination metadata
    const exploreRes = await request(app)
      .get('/api/communities?q=e2e_hub&page=1&limit=10&sort=popular')
      .set('Authorization', `Bearer ${charlie.token}`);
    assert.equal(exploreRes.status, 200);
    assert.ok(exploreRes.body.items.some((c) => c.name === 'e2e_hub'));
    assert.equal(exploreRes.body.pagination.page, 1);
    assert.equal(exploreRes.body.pagination.limit, 10);
    assert.ok(exploreRes.body.pagination.totalItems >= 1);
    assert.ok(exploreRes.body.pagination.totalPages >= 1);
    assert.equal(typeof exploreRes.body.pagination.hasNextPage, 'boolean');
    assert.equal(typeof exploreRes.body.pagination.hasPrevPage, 'boolean');

    // Save / Saved posts list
    const saveOn = await request(app)
      .post(`/api/posts/${postId}/save`)
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(saveOn.status, 200);
    assert.equal(saveOn.body.isSaved, true);

    const savedList = await request(app)
      .get('/api/users/me/saved')
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(savedList.status, 200);
    assert.ok(savedList.body.items.some((p) => p.id === postId));

    // Local extractive fallback AI summary + thread digest via HTTP
    const aiPost = await request(app)
      .post(`/api/posts/${postId}/summarize`)
      .set('Authorization', `Bearer ${bob.token}`);
    assert.equal(aiPost.status, 200);
    assert.equal(aiPost.body.provider, 'local-extractive');

    // Create a comment by Bob so we can verify banned-user voting is blocked on BOTH Post and Comment
    const commentForBanVote = await request(app)
      .post(`/api/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ body: 'Comment to test banned voting enforcement.' });
    assert.equal(commentForBanVote.status, 201);
    const banTestCommentId = commentForBanVote.body.comment.id;

    // Ban charlie -> 403 on post/comment/join/vote(Post)/vote(Comment); unban restores access
    const banRes = await request(app)
      .post('/api/communities/e2e_hub/mod/ban')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ username: 'charlie_user' });
    assert.equal(banRes.status, 200);

    const bannedPost = await request(app)
      .post('/api/communities/e2e_hub/posts')
      .set('Authorization', `Bearer ${charlie.token}`)
      .send({ title: 'Should be blocked', type: 'text', body: 'Blocked' });
    assert.equal(bannedPost.status, 403);

    const bannedJoin = await request(app)
      .post('/api/communities/e2e_hub/join')
      .set('Authorization', `Bearer ${charlie.token}`);
    assert.equal(bannedJoin.status, 403);

    const bannedPostVote = await request(app)
      .post('/api/votes')
      .set('Authorization', `Bearer ${charlie.token}`)
      .send({ targetType: 'Post', targetId: postId, value: 1 });
    assert.equal(bannedPostVote.status, 403);
    assert.equal(bannedPostVote.body.error?.code, 'BANNED_FROM_COMMUNITY');

    const bannedCommentVote = await request(app)
      .post('/api/votes')
      .set('Authorization', `Bearer ${charlie.token}`)
      .send({ targetType: 'Comment', targetId: banTestCommentId, value: 1 });
    assert.equal(bannedCommentVote.status, 403);
    assert.equal(bannedCommentVote.body.error?.code, 'BANNED_FROM_COMMUNITY');

    const unbanRes = await request(app)
      .delete('/api/communities/e2e_hub/mod/ban/charlie_user')
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(unbanRes.status, 200);

    const unbannedPostVote = await request(app)
      .post('/api/votes')
      .set('Authorization', `Bearer ${charlie.token}`)
      .send({ targetType: 'Post', targetId: postId, value: 1 });
    assert.equal(unbannedPostVote.status, 200);

    // Report + non-mod 403 + AI Mod-Assist + Resolve
    const reportRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${charlie.token}`)
      .send({ targetType: 'Post', targetId: postId, reason: 'Checking spam rule overlap' });
    assert.equal(reportRes.status, 201);
    const reportId = reportRes.body.report.id;

    const nonModQueue = await request(app)
      .get('/api/communities/e2e_hub/mod/reports')
      .set('Authorization', `Bearer ${bob.token}`);
    assert.equal(nonModQueue.status, 403);

    const assistRes = await request(app)
      .post(`/api/communities/e2e_hub/mod/reports/${reportId}/assist`)
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(assistRes.status, 200);
    assert.ok(['remove', 'keep', 'review'].includes(assistRes.body.assist.suggestedAction));

    const resolveRes = await request(app)
      .patch(`/api/communities/e2e_hub/mod/reports/${reportId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ status: 'dismissed', resolutionAction: 'Valid resource link' });
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.body.report.status, 'dismissed');

    // Socket.IO auth check: missing token must be rejected
    await assert.rejects(() => connectClient(null), /Authentication required/i);

    // Connect Alice, Bob, and Charlie live via socket.io-client
    const sockAlice = await connectClient(alice.token);
    const sockBob = await connectClient(bob.token);
    const sockCharlie = await connectClient(charlie.token);

    // 1:1 DM creation + outsider 403 + live delivery + notification:new
    const dmRes = await request(app)
      .post('/api/chat/conversations')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ recipientUsername: 'bob_member' });
    assert.equal(dmRes.status, 200);
    const dmId = dmRes.body.conversation.id;

    const charlieForbidden = await request(app)
      .get(`/api/chat/conversations/${dmId}/messages`)
      .set('Authorization', `Bearer ${charlie.token}`);
    assert.equal(charlieForbidden.status, 403);

    const bobMsgPromise = new Promise((resolve) => sockBob.once('chat:message', resolve));
    const bobNotifPromise = new Promise((resolve) => sockBob.once('notification:new', resolve));
    const ack = await new Promise((resolve) =>
      sockAlice.emit('chat:send', { conversationId: dmId, body: 'Hello Bob live!' }, resolve)
    );
    assert.equal(ack.ok, true);
    const [bobMsgEvent, bobNotifEvent] = await Promise.all([bobMsgPromise, bobNotifPromise]);
    assert.equal(bobMsgEvent.message.body, 'Hello Bob live!');
    assert.equal(bobNotifEvent.notification.type, 'chat_message');

    // Image message upload via GridFS REST + Socket.IO delivery + non-participant 403
    const tinyPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082',
      'hex'
    );
    const charlieUploadForbidden = await request(app)
      .post(`/api/chat/conversations/${dmId}/messages`)
      .set('Authorization', `Bearer ${charlie.token}`)
      .attach('image', tinyPng, { filename: 'blocked.png', contentType: 'image/png' });
    assert.equal(charlieUploadForbidden.status, 403);

    const bobImgPromise = new Promise((resolve) => sockBob.once('chat:message', resolve));
    const imgMsgRes = await request(app)
      .post(`/api/chat/conversations/${dmId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`)
      .field('body', 'Check out this screenshot')
      .attach('image', tinyPng, { filename: 'shot.png', contentType: 'image/png' });
    assert.equal(imgMsgRes.status, 201);
    assert.ok(imgMsgRes.body.message.imageFileId);
    const bobImgEvt = await bobImgPromise;
    assert.equal(bobImgEvt.message.imageFileId, imgMsgRes.body.message.imageFileId);

    const mediaFetch = await request(app).get(`/api/media/${imgMsgRes.body.message.imageFileId}`);
    assert.equal(mediaFetch.status, 200);
    assert.equal(mediaFetch.headers['content-type'], 'image/png');

    // Two distinct Group Chats must BOTH succeed (partial unique index ignores groups!)
    const grp1 = await request(app)
      .post('/api/chat/conversations')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ isGroup: true, name: 'Group One', participantUsernames: ['bob_member', 'charlie_user'] });
    assert.equal(grp1.status, 201);
    assert.equal(grp1.body.conversation.isGroup, true);
    assert.equal(grp1.body.conversation.participantCount, 3);

    const grp2 = await request(app)
      .post('/api/chat/conversations')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ isGroup: true, name: 'Group Two', participantUsernames: ['bob_member', 'charlie_user'] });
    assert.equal(grp2.status, 201);

    // Group chat broadcast to both Bob and Charlie
    const bobGrpPromise = new Promise((resolve) => sockBob.once('chat:message', resolve));
    const charlieGrpPromise = new Promise((resolve) => sockCharlie.once('chat:message', resolve));
    const grpAck = await new Promise((resolve) =>
      sockAlice.emit('chat:send', { conversationId: grp1.body.conversation.id, body: 'Hello group!' }, resolve)
    );
    assert.equal(grpAck.ok, true);
    const [bGrp, cGrp] = await Promise.all([bobGrpPromise, charlieGrpPromise]);
    assert.equal(bGrp.message.body, 'Hello group!');
    assert.equal(cGrp.message.body, 'Hello group!');

    // Notifications REST list + mark-read + mark-all-read
    const notifList = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${bob.token}`);
    assert.equal(notifList.status, 200);
    assert.ok(notifList.body.unreadCount >= 1);
    const firstNotifId = notifList.body.items[0].id;

    const readOne = await request(app)
      .patch(`/api/notifications/${firstNotifId}/read`)
      .set('Authorization', `Bearer ${bob.token}`);
    assert.equal(readOne.status, 200);

    const readAll = await request(app)
      .patch('/api/notifications/read-all')
      .set('Authorization', `Bearer ${bob.token}`);
    assert.equal(readAll.status, 200);
    assert.equal(readAll.body.unreadCount, 0);

    // Verify comment reply triggers live post_comment notification on Bob
    const bobReplyNotif = new Promise((resolve) => sockBob.once('notification:new', resolve));
    const replyRes = await request(app)
      .post(`/api/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ body: 'Awesome MongoDB resource link!' });
    assert.equal(replyRes.status, 201);
    const replyEvt = await bobReplyNotif;
    assert.equal(replyEvt.notification.type, 'post_comment');

    // Thread digest endpoint works via local extractive fallback
    const threadDigest = await request(app)
      .post(`/api/posts/${postId}/summarize-thread`)
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(threadDigest.status, 200);
    assert.equal(threadDigest.body.provider, 'local-extractive');
  } finally {
    env.geminiApiKey = originalGemini;
    env.openaiApiKey = originalOpenAI;
    for (const sock of sockets) {
      try { sock.disconnect(); } catch { /* ignore */ }
    }
    io.close();
    await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
    await replSet.stop();
  }
});
