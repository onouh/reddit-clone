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
test('computeVoteTransition: create, flip, toggle-off, remove, and invalid values', () => {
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
  assert.deepEqual(computeVoteTransition(1, 1), {
    prevValue: 1,
    nextValue: 0,
    delta: -1,
    action: 'delete',
  });
  assert.deepEqual(computeVoteTransition(-1, -1), {
    prevValue: -1,
    nextValue: 0,
    delta: 1,
    action: 'delete',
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
