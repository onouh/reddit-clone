const { test, expect } = require('@playwright/test');
const {
  API_BASE,
  uniqueTag,
  expectNoLocalStorageToken,
  registerViaUI,
  loginViaUI,
  logoutViaUI,
  registerViaApi,
  createCommunityViaApi,
  createPostViaApi,
} = require('./helpers');

test.describe('Anti Reddit Clone — Full Mutating E2E Suite', () => {
  test('1. Auth lifecycle: Register, zero localStorage JWT, refresh cookie persistence & Logout revocation', async ({ page }) => {
    const username = uniqueTag('auth');
    const email = `${username}@e2e.local`;

    await registerViaUI(page, { username, email });
    await expectNoLocalStorageToken(page);

    // Reloading must stay signed in via HttpOnly refresh cookie rotation
    await page.reload();
    await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
    await expectNoLocalStorageToken(page);

    // Logout must clear session & stay logged out across reload
    await logoutViaUI(page);
    await page.reload();
    await expect(page.getByRole('button', { name: /log in/i }).first()).toBeVisible();

    // Log back in using the same account
    await loginViaUI(page, { identifier: username });
    await expectNoLocalStorageToken(page);
  });

  test('2. Community settings (rules/flairs), join/leave & global search', async ({ page, request }) => {
    const mod = await registerViaApi(request, uniqueTag('cmod'));
    const member = await registerViaApi(request, uniqueTag('cmem'));
    const commName = uniqueTag('comm');
    await createCommunityViaApi(request, mod.token, commName, 'Searchable E2E community');

    // Mod configures rules and flairs via /r/:name/mod
    await loginViaUI(page, { identifier: mod.user.username });
    await page.goto(`/r/${commName}/mod`);
    await page.getByRole('tab', { name: /rules/i }).or(page.getByRole('button', { name: /rules/i })).first().click();
    await page.getByPlaceholder('New rule title').fill('Stay on topic');
    await page.getByPlaceholder('Description (optional)').fill('Share concrete engineering details.');
    await page.getByRole('button', { name: /add rule/i }).click();
    await page.getByPlaceholder('Flair label (e.g. Discussion)').fill('Deep Dive');
    await page.getByRole('button', { name: /add flair/i }).click();
    await page.getByRole('button', { name: /save settings/i }).click();
    await expect(page.getByText(/saved|updated/i).first()).toBeVisible();

    // Member searches, opens community, joins and leaves
    await logoutViaUI(page);
    await loginViaUI(page, { identifier: member.user.username });
    await page.goto(`/search?q=${encodeURIComponent(commName)}&type=communities`);
    await expect(page.getByText(`r/${commName}`)).toBeVisible();
    await page.getByRole('link', { name: new RegExp(`r/${commName}`, 'i') }).first().click();
    await expect(page).toHaveURL(new RegExp(`/r/${commName}$`));
    await expect(page.getByText('Stay on topic')).toBeVisible();
    await page.getByRole('button', { name: /^join$/i }).first().click();
    await expect(page.getByRole('button', { name: /^joined$/i }).first()).toBeVisible();
    await page.getByRole('button', { name: /^joined$/i }).first().click();
    await expect(page.getByRole('button', { name: /^join$/i }).first()).toBeVisible();
  });

  test('3. Posts: submit Markdown text post + flair, link post, Save/Unsave on profile, Edit & Delete', async ({ page, request }) => {
    const author = await registerViaApi(request, uniqueTag('postu'));
    const commName = uniqueTag('posts');
    await createCommunityViaApi(request, author.token, commName);
    await request.patch(`${API_BASE}/communities/${commName}/settings`, {
      headers: { Authorization: `Bearer ${author.token}` },
      data: { flairs: [{ text: 'Showcase', color: '#0045AC' }] },
    });

    await loginViaUI(page, { identifier: author.user.username });

    // Submit Markdown text post with flair
    const textTitle = `Markdown Post ${Date.now()}`;
    await page.goto(`/r/${commName}/submit`);
    await page.getByPlaceholder('Title *').fill(textTitle);
    await page.getByRole('button', { name: /showcase/i }).click();
    await page.locator('textarea').first().fill('**Bold** text with `inline code` and a key takeaway.');
    await page.getByRole('button', { name: /^post$/i }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${commName}/posts/`));
    await expect(page.getByText(textTitle)).toBeVisible();
    await expect(page.getByText('Showcase')).toBeVisible();

    // Save post and verify it appears under Saved tab on /u/:username
    await page.getByRole('button', { name: /^save$/i }).first().click();
    await expect(page.getByRole('button', { name: /^saved$/i }).first()).toBeVisible();
    await page.goto(`/u/${author.user.username}`);
    await page.getByRole('button', { name: /^saved$/i }).click();
    await expect(page.getByText(textTitle)).toBeVisible();

    // Submit https:// link post
    const linkTitle = `Resource Link ${Date.now()}`;
    await page.goto(`/r/${commName}/submit`);
    await page.getByRole('button', { name: /^link$/i }).click();
    await page.getByPlaceholder('Title *').fill(linkTitle);
    await page.getByPlaceholder('https://example.com/article').fill('https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP');
    await page.getByRole('button', { name: /^post$/i }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${commName}/posts/`));
    await expect(page.getByText(linkTitle)).toBeVisible();
    await expect(page.getByRole('link', { name: /developer\.mozilla\.org/i }).first()).toBeVisible();

    // Edit & delete own link post via options menu
    await page.getByRole('button', { name: 'Post options' }).first().click();
    await page.getByRole('button', { name: /edit/i }).or(page.getByRole('menuitem', { name: /edit/i })).first().click();
    const editArea = page.getByPlaceholder('Write your post content...');
    await editArea.fill('Edited post summary body.');
    await page.getByRole('button', { name: /save changes|save$/i }).first().click();
    await expect(page.getByText('Edited post summary body.')).toBeVisible();

    await page.getByRole('button', { name: 'Post options' }).first().click();
    await page.getByRole('button', { name: /delete/i }).or(page.getByRole('menuitem', { name: /delete/i })).first().click();
    await page.getByRole('button', { name: /confirm|delete/i }).last().click();
    await expect(page).toHaveURL(new RegExp(`/r/${commName}$`));
  });

  test('4. Voting (up/flip/remove) & Nested 2-level comments (collapse + soft-delete preserves child)', async ({ page, request }) => {
    const author = await registerViaApi(request, uniqueTag('voteu'));
    const commName = uniqueTag('votes');
    await createCommunityViaApi(request, author.token, commName);
    const post = await createPostViaApi(request, author.token, commName, {
      title: 'Voting and Nested Comment Target',
      type: 'text',
      body: 'Testing upvote flip toggle and nested comment stub preservation.',
    });

    await loginViaUI(page, { identifier: author.user.username });
    await page.goto(`/r/${commName}/posts/${post.id}`);

    // Upvote -> Flip Downvote -> Remove Downvote
    const upBtn = page.getByRole('button', { name: /upvote/i }).first();
    const downBtn = page.getByRole('button', { name: /downvote/i }).first();
    await upBtn.click();
    await expect(upBtn).toHaveAttribute('aria-pressed', 'true');
    await downBtn.click();
    await expect(downBtn).toHaveAttribute('aria-pressed', 'true');
    await downBtn.click();
    await expect(downBtn).toHaveAttribute('aria-pressed', 'false');

    // Create top-level comment
    const composer = page.locator('textarea').first();
    await composer.fill('Root comment for nesting check');
    await page.getByRole('button', { name: /^comment$/i }).first().click();
    await expect(page.getByText('Root comment for nesting check')).toBeVisible();

    // Create nested reply
    await page.getByRole('button', { name: /^reply$/i }).first().click();
    const replyBox = page.locator('textarea').nth(1);
    await replyBox.fill('Nested child reply preserved after delete');
    await page.getByRole('button', { name: /reply|comment/i }).last().click();
    await expect(page.getByText('Nested child reply preserved after delete')).toBeVisible();

    // Collapse & expand thread
    await page.getByRole('button', { name: 'Collapse comment thread' }).first().click();
    await expect(page.getByRole('button', { name: 'Expand comment thread' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Expand comment thread' }).first().click();
    await expect(page.getByText('Nested child reply preserved after delete')).toBeVisible();

    // Soft-delete root comment and verify child reply remains visible beneath [deleted]
    await page.getByRole('button', { name: /^delete$/i }).first().click();
    await page.getByRole('button', { name: /confirm|delete/i }).last().click();
    await expect(page.getByText('[deleted]')).toBeVisible();
    await expect(page.getByText('Nested child reply preserved after delete')).toBeVisible();
  });

  test('5. AI Features: Post Summary & Thread Digest tabs with provider badge', async ({ page, request }) => {
    const author = await registerViaApi(request, uniqueTag('aiusr'));
    const commName = uniqueTag('ainet');
    await createCommunityViaApi(request, author.token, commName);
    const post = await createPostViaApi(request, author.token, commName, {
      title: 'MongoDB Snapshot Isolation Deep Dive',
      type: 'text',
      body: 'Snapshot isolation ensures reads inside a transaction see a consistent view. Unique compound indexes prevent duplicate votes. Bounded retries absorb transient WriteConflict errors cleanly.',
    });

    await request.post(`${API_BASE}/posts/${post.id}/comments`, {
      headers: { Authorization: `Bearer ${author.token}` },
      data: { body: 'Adding a comment so Thread Digest extracts real discussion points.' },
    });

    await loginViaUI(page, { identifier: author.user.username });
    await page.goto(`/r/${commName}/posts/${post.id}`);

    await page.getByRole('button', { name: /ai summary|summarize/i }).first().click();
    const aiRegion = page.getByRole('region', { name: 'AI summary' }).or(page.locator('[aria-label="AI summary"]'));
    await expect(aiRegion).toBeVisible();
    await expect(aiRegion.getByText(/local extractive|gemini|openai/i).first()).toBeVisible();

    await aiRegion.getByRole('button', { name: /thread digest/i }).click();
    await expect(aiRegion.getByText(/thread digest|discussion|comment/i).first()).toBeVisible();
  });

  test('6. Moderation & Reports: report post, AI Mod-Assist, resolve & ban/unban blocking user', async ({ page, request }) => {
    const mod = await registerViaApi(request, uniqueTag('mmod'));
    const target = await registerViaApi(request, uniqueTag('mtgt'));
    const commName = uniqueTag('modqa');
    await createCommunityViaApi(request, mod.token, commName);
    const post = await createPostViaApi(request, target.token, commName, {
      title: 'Reported spam test free crypto click here',
      type: 'text',
      body: 'Checking report queue and human-in-the-loop AI Mod-Assist.',
    });

    // File report via UI
    await loginViaUI(page, { identifier: target.user.username });
    await page.goto(`/r/${commName}/posts/${post.id}`);
    await page.getByRole('button', { name: /report/i }).first().click();
    await page.getByPlaceholder('Share context that helps moderators evaluate this report...').fill('Self-test report for mod queue');
    await page.getByRole('button', { name: /submit report|report$/i }).last().click();
    await expect(page.getByText(/report submitted|reported/i).first()).toBeVisible();

    // Moderator opens /r/:name/mod, runs AI Mod-Assist, removes content & bans user
    await logoutViaUI(page);
    await loginViaUI(page, { identifier: mod.user.username });
    await page.goto(`/r/${commName}/mod`);
    await expect(page.getByText('Reported spam test free crypto click here')).toBeVisible();
    await page.getByRole('button', { name: /ai mod-assist|assist/i }).first().click();
    await expect(page.getByText(/advisory|suggested|confidence/i).first()).toBeVisible();
    await page.getByRole('button', { name: /remove content|resolve/i }).first().click();

    await page.getByRole('tab', { name: /banned/i }).or(page.getByRole('button', { name: /banned/i })).first().click();
    await page.getByPlaceholder('Username to ban').fill(target.user.username);
    await page.getByRole('button', { name: /^ban/i }).click();
    await expect(page.getByText(target.user.username)).toBeVisible();

    // Confirm banned user is rejected with 403 by API
    const blockedRes = await request.post(`${API_BASE}/communities/${commName}/posts`, {
      headers: { Authorization: `Bearer ${target.token}` },
      data: { title: 'Blocked while banned', type: 'text', body: 'Should return 403' },
    });
    expect(blockedRes.status()).toBe(403);

    // Unban user
    await page.getByRole('button', { name: /unban/i }).first().click();
    await expect(page.getByText(/no banned users/i).first()).toBeVisible();
  });

  test('7. Real-Time 1:1 DM, Group Chat on /chat & Live Notifications Bell across 2 browser contexts', async ({ browser, request }) => {
    const alice = await registerViaApi(request, uniqueTag('chatA'));
    const bob = await registerViaApi(request, uniqueTag('chatB'));
    const charlie = await registerViaApi(request, uniqueTag('chatC'));

    const ctxAlice = await browser.newContext();
    const ctxBob = await browser.newContext();
    const pageA = await ctxAlice.newPage();
    const pageB = await ctxBob.newPage();

    try {
      await loginViaUI(pageA, { identifier: alice.user.username });
      await loginViaUI(pageB, { identifier: bob.user.username });

      // Alice opens /chat and starts a 1:1 DM with Bob
      await pageA.goto('/chat');
      await pageA.getByRole('button', { name: 'New direct message' }).click();
      await pageA.getByPlaceholder('Search users by username...').fill(bob.user.username);
      await pageA.getByText(bob.user.username).first().click();
      await pageA.getByPlaceholder('Write a message...').fill('Live DM ping from Alice!');
      await pageA.getByRole('button', { name: 'Send message' }).click();
      await expect(pageA.getByText('Live DM ping from Alice!')).toBeVisible();

      // Bob sees live Notifications Bell badge & receives message on /chat
      await expect(pageB.getByLabel('Unread')).toBeVisible();
      await pageB.goto('/chat');
      await expect(pageB.getByText('Live DM ping from Alice!')).toBeVisible();

      // Alice creates a Group Chat with Bob + Charlie
      await pageA.getByRole('button', { name: 'New group chat' }).click();
      await pageA.getByPlaceholder('Group name (optional)').fill('E2E Builders');
      await pageA.getByPlaceholder('Search users by username...').fill(bob.user.username);
      await pageA.getByText(bob.user.username).first().click();
      await pageA.getByPlaceholder('Search users by username...').fill(charlie.user.username);
      await pageA.getByText(charlie.user.username).first().click();
      await pageA.getByRole('button', { name: /create group/i }).click();
      await pageA.getByPlaceholder('Write a message...').fill('Group hello live!');
      await pageA.getByRole('button', { name: 'Send message' }).click();
      await expect(pageA.getByText('Group hello live!')).toBeVisible();
      await expect(pageB.getByText('E2E Builders')).toBeVisible();
    } finally {
      await ctxAlice.close();
      await ctxBob.close();
    }
  });

  test('8. Light/Dark Theme toggle & Mobile responsive navigation drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/popular');

    await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeVisible();
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await expect(page.getByRole('navigation')).toBeVisible();

    const html = page.locator('html');
    const before = await html.getAttribute('data-theme');
    const toggle = page.getByRole('button', { name: /dark mode|light mode|theme/i }).first();
    if (await toggle.isVisible()) {
      await toggle.click();
      await expect(html).not.toHaveAttribute('data-theme', before || '');
    }
  });
});

test('Community votes survive reload and owners have no community deletion control', async ({ page, request }) => {
  const owner = await registerViaApi(request, uniqueTag('owner'));
  const name = uniqueTag('fsar');
  await createCommunityViaApi(request, owner.token, name);
  await createPostViaApi(request, owner.token, name, {
    type: 'text', title: 'Community voting', body: 'Vote on this post.',
  });
  await loginViaUI(page, { identifier: owner.user.username });
  await page.goto('/r/' + name);
  await page.getByRole('button', { name: 'Joined', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Mod Tools' }).first()).toBeVisible();
  const button = (label) => page.getByRole('button', { name: label, exact: true });
  await button('Upvote').click();
  await expect(button('Remove upvote')).toHaveAttribute('aria-busy', 'false');
  await page.reload();
  await expect(button('Remove upvote')).toBeVisible();
  await expect(button('Join')).toBeVisible();
  await button('Downvote').click();
  await expect(button('Remove downvote')).toHaveAttribute('aria-busy', 'false');
  await page.reload();
  await button('Remove downvote').click();
  await expect(button('Downvote')).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('link', { name: 'Mod Tools' }).first().click();
  await expect(page.getByRole('heading', { name: /Mod Tools/ })).toBeVisible();
  await expect(button('Delete community')).toHaveCount(0);
});

test('Community votes survive overlapping clicks and another voter changing the score', async ({ page, request }) => {
  const owner = await registerViaApi(request, uniqueTag('voter'));
  const other = await registerViaApi(request, uniqueTag('other'));
  const name = uniqueTag('fsar');
  await createCommunityViaApi(request, owner.token, name);
  const post = await createPostViaApi(request, owner.token, name, {
    type: 'text', title: 'Concurrent voting', body: 'One vote per account.',
  });
  await loginViaUI(page, { identifier: owner.user.username });
  await page.goto('/r/' + name);
  const button = (label) => page.getByRole('button', { name: label, exact: true });
  const score = page.locator('button[aria-label*="vote" i]').first().locator('..').locator('span');

  // Hold back the first HTTP response until the other voter's update arrives.
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/votes', async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  }, { times: 1 });
  await button('Upvote').click();
  await button('Downvote').click();
  await expect(button('Remove downvote')).toHaveAttribute('aria-busy', 'true');
  const otherVote = (value) => request.post(API_BASE + '/votes', {
    headers: { Authorization: 'Bearer ' + other.token },
    data: { targetType: 'Post', targetId: post.id, value, mode: 'set' },
  });
  try {
    expect((await otherVote(1)).ok()).toBe(true);
    await expect(score).toHaveText('0');
  } finally {
    release();
  }
  await expect(button('Remove downvote')).toHaveAttribute('aria-busy', 'false');
  await expect(score).toHaveText('0');
  expect((await otherVote(-1)).ok()).toBe(true);
  await expect(score).toHaveText('-2');
  await page.reload();
  await expect(button('Remove downvote')).toBeVisible();
  await expect(score).toHaveText('-2');
});

test('OAuth buttons, provider errors, and refresh-cookie handoff survive navigation', async ({ page }) => {
  const providers = ['Google', 'Apple', 'GitHub'].map((name) => ({
    id: name.toLowerCase(), name, start: '/api/auth/oauth/' + name.toLowerCase(),
  }));
  await page.route('**/api/auth/oauth/providers', (route) => route.fulfill({ json: { providers } }));
  await page.route('**/api/auth/oauth/google', (route) =>
    route.fulfill({ status: 303, headers: { location: '/login?oauth=cancelled' } }));
  await page.goto('/register');
  for (const provider of providers) {
    await expect(page.getByRole('button', { name: 'Continue with ' + provider.name })).toBeEnabled();
  }
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('alert')).toContainText('Sign-in was cancelled');
  await expect(page.getByPlaceholder('Email or username *')).toBeVisible();

  // Simulate a successful provider callback with the same HttpOnly cookie used by registration.
  await registerViaApi(page.request, uniqueTag('oauth'));
  await page.goto('/login?oauth=success');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
  await expectNoLocalStorageToken(page);
});
