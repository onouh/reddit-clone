const test = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { connectDB, disconnectDB } = require('../src/config/db');
const { computeVoteTransition, castVote } = require('../src/services/voteService');
const { computeHotScore } = require('../src/utils/hotScore');
const { buildCommentTree } = require('../src/services/commentTreeService');
const { joinCommunity, leaveCommunity } = require('../src/controllers/communityController');
const User = require('../src/models/User');
const Community = require('../src/models/Community');
const CommunityMember = require('../src/models/CommunityMember');
const Post = require('../src/models/Post');
const Comment = require('../src/models/Comment');
const Vote = require('../src/models/Vote');

function invokeHandler(handler, req) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return this;
      },
    };
    handler(req, res, (err) => {
      if (err) reject(err);
      else resolve({ status: res.statusCode, body: null });
    });
  });
}

// ---------------------------------------------------------------------------
// 1. Pure Unit Tests
// ---------------------------------------------------------------------------
test('computeVoteTransition: create, flip, repeat, remove, and invalid values', () => {
  assert.deepEqual(computeVoteTransition(0, 1), {
    prevValue: 0,
    nextValue: 1,
    delta: 1,
    action: 'create',
  });
  assert.deepEqual(computeVoteTransition(0, -1), {
    prevValue: 0,
    nextValue: -1,
    delta: -1,
    action: 'create',
  });
  assert.deepEqual(computeVoteTransition(0, 0), {
    prevValue: 0,
    nextValue: 0,
    delta: 0,
    action: 'noop',
  });
  assert.deepEqual(computeVoteTransition(1, 0), {
    prevValue: 1,
    nextValue: 0,
    delta: -1,
    action: 'delete',
  });
  assert.deepEqual(computeVoteTransition(-1, 0), {
    prevValue: -1,
    nextValue: 0,
    delta: 1,
    action: 'delete',
  });
  assert.deepEqual(computeVoteTransition(1, -1), {
    prevValue: 1,
    nextValue: -1,
    delta: -2,
    action: 'update',
  });
  assert.deepEqual(computeVoteTransition(-1, 1), {
    prevValue: -1,
    nextValue: 1,
    delta: 2,
    action: 'update',
  });

  for (const value of [-1, 0, 1]) {
    assert.deepEqual(computeVoteTransition(value, value), {
      prevValue: value, nextValue: value, delta: 0, action: 'noop',
    });
  }

  assert.throws(() => computeVoteTransition(0, 2), /must be -1, 0, or 1/i);
  assert.throws(() => computeVoteTransition(1, 1.5), /must be -1, 0, or 1/i);
  assert.throws(() => computeVoteTransition(0, -2), /must be -1, 0, or 1/i);
});

test('computeHotScore: logarithmic decay and time boost', () => {
  const baseDate = new Date('2026-01-01T00:00:00.000Z');
  const newerDate = new Date(baseDate.getTime() + 45000 * 1000);

  const zeroScore = computeHotScore(0, baseDate);
  const oneScore = computeHotScore(1, baseDate);
  const tenScore = computeHotScore(10, baseDate);
  const hundredScore = computeHotScore(100, baseDate);
  const negTenScore = computeHotScore(-10, baseDate);
  const newerZeroScore = computeHotScore(0, newerDate);

  assert.equal(zeroScore, oneScore);
  assert.ok(tenScore > zeroScore);
  assert.ok(Math.abs(tenScore - zeroScore - 1) < 1e-6);
  assert.ok(Math.abs(hundredScore - tenScore - 1) < 1e-6);
  assert.ok(Math.abs(negTenScore - zeroScore + 1) < 1e-6);
  assert.ok(Math.abs(newerZeroScore - zeroScore - 1) < 1e-6);
});

test('buildCommentTree: O(N) nesting, OP/MOD flags, userVote, stub preservation, leaf pruning & cycle breaker', () => {
  const postAuthorId = 'u_op';
  const modId = 'u_mod';
  const t0 = new Date('2026-01-01T10:00:00.000Z');

  const flat = [
    {
      _id: 'c_root_deleted',
      post: 'p1',
      parentComment: null,
      depth: 0,
      status: 'deleted',
      body: 'hidden',
      author: { _id: 'u_other', username: 'secret' },
      score: 5,
      createdAt: t0,
    },
    {
      _id: 'c_child_mod',
      post: 'p1',
      parentComment: 'c_root_deleted',
      depth: 1,
      status: 'active',
      body: 'Surviving mod reply',
      author: { _id: modId, username: 'mod_user' },
      score: 2,
      createdAt: t0,
    },
    {
      _id: 'c_grandchild_op',
      post: 'p1',
      parentComment: 'c_child_mod',
      depth: 2,
      status: 'active',
      body: 'OP reply',
      author: { _id: postAuthorId, username: 'op_user' },
      score: 4,
      createdAt: t0,
    },
    {
      _id: 'c_leaf_removed',
      post: 'p1',
      parentComment: null,
      depth: 0,
      status: 'removed',
      body: 'removed leaf',
      author: { _id: 'u_spam', username: 'spammer' },
      score: -3,
      createdAt: t0,
    },
  ];

  const tree = buildCommentTree(flat, {
    voteMap: new Map([['c_child_mod', 1], ['c_grandchild_op', -1]]),
    postAuthorId,
    moderatorIds: [modId],
    sort: 'top',
  });

  assert.equal(tree.length, 1);
  assert.equal(tree[0].body, '[deleted]');
  assert.equal(tree[0].author, null);
  assert.equal(tree[0].replies[0].isMod, true);
  assert.equal(tree[0].replies[0].userVote, 1);
  assert.equal(tree[0].replies[0].replies[0].isOp, true);
  assert.equal(tree[0].replies[0].replies[0].userVote, -1);

  // Cycle breaker promotes A <-> B cycle nodes instead of dropping them
  const cyclic = buildCommentTree([
    { _id: 'a', post: 'p1', parentComment: 'b', status: 'active', body: 'A', score: 1, createdAt: t0 },
    { _id: 'b', post: 'p1', parentComment: 'a', status: 'active', body: 'B', score: 1, createdAt: t0 },
  ]);
  assert.equal(cyclic.length >= 1, true);
});

// ---------------------------------------------------------------------------
// 2. Self-Contained MongoMemoryReplSet ACID Stress Tests (0 skips!)
// ---------------------------------------------------------------------------
test('ACID Voting (25 single-user + 50-user storm) & Membership Concurrency Storms', { timeout: 90_000 }, async () => {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });

  try {
    await connectDB(replSet.getUri());
    await Promise.all([
      User.syncIndexes(),
      Community.syncIndexes(),
      CommunityMember.syncIndexes(),
      Post.syncIndexes(),
      Comment.syncIndexes(),
      Vote.syncIndexes(),
    ]);

    const author = await User.create({
      username: 'storm_author',
      email: 'storm_author@test.local',
      passwordHash: 'hashed-not-used',
    });

    // Create 50 distinct voter accounts
    const voters = await User.insertMany(
      Array.from({ length: 50 }, (_, i) => ({
        username: `voter_${i}`,
        usernameLower: `voter_${i}`,
        email: `voter_${i}@test.local`,
        passwordHash: 'hashed-not-used',
      }))
    );

    const community = await Community.create({
      name: 'stress_lab',
      creator: author._id,
      moderators: [author._id],
      memberCount: 1,
    });
    await CommunityMember.create({ community: community._id, user: author._id });

    const post = await Post.create({
      community: community._id,
      author: author._id,
      title: 'ACID Concurrency Stress Target',
      type: 'text',
      body: 'Verifying snapshot isolation under heavy contention.',
    });

    const comment = await Comment.create({
      post: post._id,
      author: author._id,
      body: 'Comment concurrency stress target',
    });

    // Storm 1: 25 concurrent conflicting votes (+1 / -1 / 0) from ONE user on ONE post
    const values = [1, -1, 0, 1, 1, -1, -1, 0, 1, -1, 1, 0, -1, 1, -1, 1, 0, 1, -1, 0, 1, -1, 1, 1, -1];
    const singleUser = voters[0];
    const singleResults = await Promise.all(
      values.map((value) =>
        castVote({
          userId: singleUser._id.toString(),
          targetType: 'Post',
          targetId: post._id.toString(),
          value,
        })
      )
    );
    assert.equal(singleResults.length, 25);

    const singleVoteCount = await Vote.countDocuments({
      user: singleUser._id,
      targetType: 'Post',
      targetId: post._id,
    });
    assert.ok(singleVoteCount <= 1, `Expected <= 1 vote doc for single user, got ${singleVoteCount}`);

    // Storm 2: 50-user concurrent vote storm on the same post
    const fiftyResults = await Promise.all(
      voters.map((voter, idx) =>
        castVote({
          userId: voter._id.toString(),
          targetType: 'Post',
          targetId: post._id.toString(),
          value: idx % 4 === 0 ? -1 : 1,
        })
      )
    );
    assert.equal(fiftyResults.length, 50);

    // Every single voter must have at most 1 Vote document
    const voteAgg = await Vote.aggregate([
      { $match: { targetType: 'Post', targetId: post._id } },
      { $group: { _id: '$user', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ]);
    assert.equal(voteAgg.length, 0, 'Zero duplicate Vote documents allowed');

    const [freshPost, freshAuthor, allPostVotes] = await Promise.all([
      Post.findById(post._id).lean(),
      User.findById(author._id).lean(),
      Vote.find({ targetType: 'Post', targetId: post._id }).lean(),
    ]);
    const expectedPostScore = allPostVotes.reduce((sum, v) => sum + v.value, 0);
    assert.equal(freshPost.score, expectedPostScore, 'post.score must equal SUM(Vote.value)');
    assert.equal(freshAuthor.postKarma, expectedPostScore, 'author.postKarma must equal SUM(Vote.value)');

    // Storm 3: 20 concurrent comment votes verifying commentKarma
    await Promise.all(
      voters.slice(0, 20).map((voter, idx) =>
        castVote({
          userId: voter._id.toString(),
          targetType: 'Comment',
          targetId: comment._id.toString(),
          value: idx % 5 === 0 ? -1 : 1,
        })
      )
    );
    const [freshComment, updatedAuthor, allCommentVotes] = await Promise.all([
      Comment.findById(comment._id).lean(),
      User.findById(author._id).lean(),
      Vote.find({ targetType: 'Comment', targetId: comment._id }).lean(),
    ]);
    const expectedCommentScore = allCommentVotes.reduce((sum, v) => sum + v.value, 0);
    assert.equal(freshComment.score, expectedCommentScore);
    assert.equal(updatedAuthor.commentKarma, expectedCommentScore);

    // Repeat the same desired votes concurrently, including flips and removals.
    // Check against the requested choices independently of the stored vote rows.
    for (const [targetType, target, karma] of [
      ['Post', post, 'postKarma'], ['Comment', comment, 'commentKarma'],
    ]) {
      const choices = voters.map((_, index) => index % 3 - 1);
      const results = await Promise.all(voters.flatMap((voter, index) => {
        const request = { userId: voter._id, targetType, targetId: target._id, value: choices[index] };
        return [castVote(request), castVote(request)];
      }));
      const rows = await Vote.find({ targetType, targetId: target._id }).lean();
      const byUser = new Map(rows.map((row) => [String(row.user), row.value]));
      assert.deepEqual(voters.map((voter) => byUser.get(String(voter._id)) || 0), choices);
      assert.equal(rows.length, choices.filter(Boolean).length);
      const expected = choices.reduce((sum, vote) => sum + vote, 0);
      const saved = await target.constructor.findById(target._id);
      assert.equal(saved.score, expected);
      assert.equal((await User.findById(author._id))[karma], expected);
      assert.equal(saved.voteVersion, Math.max(...results.map((result) => result.voteVersion)));
      assert.equal(results.find((result) => result.voteVersion === saved.voteVersion).score, expected);
    }

    // Storm 4: Concurrent ACID join / duplicate-join / leave membership storm
    const joinStormUsers = voters.slice(0, 20);
    await Promise.all(
      joinStormUsers.flatMap((u) => [
        invokeHandler(joinCommunity, { params: { name: community.name }, user: { id: u._id.toString(), _id: u._id } }),
        invokeHandler(joinCommunity, { params: { name: community.name }, user: { id: u._id.toString(), _id: u._id } }),
      ])
    );

    let [freshComm, memberCount] = await Promise.all([
      Community.findById(community._id).lean(),
      CommunityMember.countDocuments({ community: community._id }),
    ]);
    assert.equal(memberCount, 21); // author + 20 distinct joiners
    assert.equal(freshComm.memberCount, memberCount, 'memberCount must equal CommunityMember count after join storm');

    // Half leave concurrently (double-leave attempts per user)
    await Promise.all(
      joinStormUsers.slice(0, 10).flatMap((u) => [
        invokeHandler(leaveCommunity, { params: { name: community.name }, user: { id: u._id.toString(), _id: u._id } }),
        invokeHandler(leaveCommunity, { params: { name: community.name }, user: { id: u._id.toString(), _id: u._id } }),
      ])
    );

    [freshComm, memberCount] = await Promise.all([
      Community.findById(community._id).lean(),
      CommunityMember.countDocuments({ community: community._id }),
    ]);
    assert.equal(memberCount, 11);
    assert.equal(freshComm.memberCount, memberCount, 'memberCount must equal CommunityMember count after leave storm');
  } finally {
    await disconnectDB();
    await replSet.stop();
  }
});

// Hold each transaction after it has read the target, just before the atomic vote write.
// Promise.all alone can let early requests commit before the others read.
async function simultaneousVotes(t, app, targetType, targetId, ballots) {
  const sessions = new Set();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    release();
  }, 10_000);
  const exec = Vote.Query.prototype.exec;
  const hook = t.mock.method(Vote.Query.prototype, 'exec', async function (...args) {
    const session = this.getOptions().session;
    const isWrite = this.op === 'findOneAndUpdate' || this.op === 'findOneAndDelete';
    if (isWrite && session && sessions.size < ballots.length) {
      sessions.add(session);
      if (sessions.size === ballots.length) {
        clearTimeout(timer);
        release();
      }
      await gate;
    }
    return exec.apply(this, args);
  });

  try {
    const request = require('supertest');
    const { signAccessToken } = require('../src/middleware/auth');
    const responses = await Promise.all(ballots.map(([voter, value]) =>
      request(app).post('/api/votes')
        .set('Authorization', 'Bearer ' + signAccessToken(voter))
        .send({ targetType, targetId, value })
        .timeout(30_000)
    ));
    assert.ok(!timedOut, 'Timed out waiting for all voting transactions to read');
    assert.equal(sessions.size, ballots.length, 'Every vote must reach the read barrier');
    return responses.map(({ status, body }, index) => {
      const [voter, value] = ballots[index];
      assert.equal(status, 200, JSON.stringify(body));
      assert.equal(body.userVote, value);
      return { ...body, voter: voter.id };
    });
  } finally {
    clearTimeout(timer);
    release();
    hook.mock.restore();
  }
}

test('Simultaneous HTTP votes from the same snapshot preserve scores and karma', { timeout: 90_000 }, async (t) => {
  const { createApp } = require('../src/app');
  const app = createApp();
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  try {
    await connectDB(replSet.getUri());
    // Verify the real startup migration, without creating the vote index in the test.
    const indexes = await Vote.collection.indexes();
    assert.ok(indexes.some(({ key, unique }) => unique &&
      JSON.stringify(key) === JSON.stringify({ user: 1, targetType: 1, targetId: 1 })));
    await Promise.all([User, Community, Post, Comment].map((model) => model.syncIndexes()));
    const [author, a, b, c, d, e, f] = await User.insertMany(
      Array.from({ length: 7 }, (_, i) => ({
        username: 'sync_' + i, usernameLower: 'sync_' + i,
        email: 'sync_' + i + '@test.local', passwordHash: 'unused',
      }))
    );
    const community = await Community.create({ name: 'sync_votes', creator: author._id });
    await t.test('30 simultaneous identical POST /api/votes requests commit exactly one upvote', async (batch) => {
      const target = await Post.create({
        community: community._id, author: b._id, title: 'Duplicate upvotes', body: 'Test', type: 'text',
      });
      const results = await simultaneousVotes(batch, app, 'Post', target.id, Array(30).fill([a, 1]));
      assert.equal(results.length, 30);
      assert.equal(results.filter((result) => result.delta === 1).length, 1);
      assert.equal(results.filter((result) => result.delta === 0).length, 29);
      for (const { voter, ...body } of results) {
        assert.equal(voter, a.id);
        assert.deepEqual(body, {
          targetType: 'Post', targetId: target.id, score: 1, voteVersion: 1, userVote: 1,
          prevValue: 1 - body.delta, delta: body.delta, hotScore: computeHotScore(1, target.createdAt),
        });
      }
      const key = { user: a._id, targetType: 'Post', targetId: target._id };
      const rows = await Vote.find({ targetId: target._id }).lean();
      assert.equal(rows.length, 1);
      assert.equal(String(rows[0].user), a.id);
      assert.equal(rows[0].value, 1);
      assert.equal((await Post.findById(target._id)).score, 1);
      assert.equal((await User.findById(b._id)).postKarma, 1);
      await assert.rejects(Vote.collection.insertOne({ ...key, value: -1 }), { code: 11000 });

      // A later retry must also preserve timestamps and the score revision.
      const before = await Post.findById(target._id).lean();
      await castVote({ userId: a.id, targetId: target.id, targetType: 'Post', value: 1 });
      assert.deepEqual(await Vote.findOne(key).lean(), rows[0]);
      assert.deepEqual(await Post.findById(target._id).lean(), before);
    });

    const post = await Post.create({
      community: community._id, author: author._id, title: 'Simultaneous voting', body: 'Test', type: 'text',
    });
    const comment = await Comment.create({ post: post._id, author: author._id, body: 'Test' });

    for (const [model, target, karma] of [[Post, post, 'postKarma'], [Comment, comment, 'commentKarma']]) {
      const expected = new Map();
      let version = 0;
      let score = 0;
      for (const ballots of [
        // Opposing choices from a, duplicate requests from b, and four independent votes.
        [[a, 1], [a, -1], [b, 1], [b, 1], [c, -1], [d, 1], [e, -1], [f, -1]],
        // Simultaneous clears, flips in both directions, and a duplicate clear.
        [[a, 0], [a, 0], [b, -1], [c, 1], [d, 0], [e, 1], [f, 0]],
      ]) {
        const results = await simultaneousVotes(t, app, model.modelName, target.id, ballots);
        // Commit order, not HTTP completion order, determines the winning vote.
        // A no-op reads the version produced by the preceding change.
        results.sort((x, y) => x.voteVersion - y.voteVersion || Math.abs(y.delta) - Math.abs(x.delta));
        for (const result of results) {
          const previous = expected.get(result.voter) || 0;
          const delta = result.userVote - previous;
          if (delta) version += 1;
          score += delta;
          assert.equal(result.prevValue, previous);
          assert.equal(result.delta, delta);
          assert.equal(result.voteVersion, version);
          assert.equal(result.score, score);
          if (result.userVote) expected.set(result.voter, result.userVote);
          else expected.delete(result.voter);
        }

        const rows = await Vote.find({ targetType: model.modelName, targetId: target._id }).lean();
        assert.equal(rows.length, expected.size, 'No duplicate votes or leftover cleared votes');
        assert.deepEqual(new Map(rows.map((row) => [String(row.user), row.value])), expected);
        const saved = await model.findById(target._id);
        assert.equal(saved.voteVersion, version);
        assert.equal(saved.score, score);
        assert.equal((await User.findById(author._id))[karma], score);
        if (model === Post) assert.equal(saved.hotScore, computeHotScore(score, saved.createdAt));
      }
      assert.equal(score, 1);
    }
  } finally {
    await disconnectDB();
    await replSet.stop();
  }
});

test('MongoDB startup preserves legacy votes and enforces both voter keys', { timeout: 90000 }, async () => {
  const { MongoClient, ObjectId } = require('mongoose').mongo;
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = replSet.getUri('mixed_votes');
  const client = new MongoClient(uri);
  try {
    const votes = client.db().collection('votes');
    await votes.createIndex({ userId: 1, targetId: 1, targetType: 1 }, { unique: true });
    const targetId = new ObjectId();
    const legacy = [1, -1].map((value) => ({
      _id: new ObjectId(), userId: new ObjectId(), targetType: 'post', targetId, value,
    }));
    await votes.insertMany(legacy);
    await connectDB(uri);
    assert.deepEqual(await votes.find({ targetType: 'post' }).sort({ _id: 1 }).toArray(), legacy);
    const author = await User.create({ username: 'legacy_owner', email: 'owner@test.local', passwordHash: 'unused' });
    const post = await Post.create({
      author: author._id, community: new ObjectId(), title: 'Mixed database', type: 'text', body: 'Test',
    });
    const key = { targetType: 'Post', targetId: post._id };
    await Promise.all(legacy.map(({ userId }) => castVote({ ...key, userId, value: 1 })));
    assert.equal((await Post.findById(post._id)).score, 2);
    const rows = await votes.find(key).toArray();
    assert.equal(rows.length, 2);
    for (const row of rows) assert.ok(row.user.equals(row.userId));
    await assert.rejects(votes.insertOne({
      ...key, user: rows[0].user, userId: new ObjectId(), value: -1,
    }), { code: 11000 });
  } finally {
    await client.close();
    await disconnectDB();
    await replSet.stop();
  }
});
