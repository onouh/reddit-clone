const { expect } = require('@playwright/test');

const API_BASE = process.env.E2E_API_URL || 'http://localhost:5000/api';

function uniqueTag(prefix = 'e2e') {
  const rand = Math.floor(Math.random() * 9000 + 1000);
  return `${prefix}_${Date.now().toString(36).slice(-5)}_${rand}`.slice(0, 22);
}

async function expectNoLocalStorageToken(page) {
  const tokenKeys = await page.evaluate(() =>
    Object.keys(window.localStorage).filter((k) => /token|jwt|auth/i.test(k))
  );
  expect(tokenKeys).toEqual([]);
}

async function registerViaUI(page, { username, email, password = 'Password123!' }) {
  await page.goto('/register');
  await page.getByPlaceholder('Email *').fill(email);
  await page.getByPlaceholder('Username *').fill(username);
  await page.getByPlaceholder('Password *').fill(password);
  await page.getByRole('button', { name: /sign up|create account|continue/i }).last().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

async function loginViaUI(page, { identifier, password = 'Password123!' }) {
  await page.goto('/login');
  await page.getByPlaceholder('Email or username *').fill(identifier);
  await page.getByPlaceholder('Password *').fill(password);
  await page.getByRole('button', { name: /log in/i }).last().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: 'Open user menu' })).toBeVisible();
}

async function logoutViaUI(page) {
  await page.getByRole('button', { name: 'Open user menu' }).click();
  await page.getByRole('menuitem', { name: /log out/i }).or(page.getByRole('button', { name: /log out/i })).first().click();
  await expect(page.getByRole('button', { name: /log in/i }).first()).toBeVisible();
}

async function registerViaApi(request, username, password = 'Password123!') {
  const email = `${username}@e2e.local`;
  const res = await request.post(`${API_BASE}/auth/register`, {
    data: { username, email, password, displayName: username },
  });
  expect(res.status()).toBe(201);
  const body = await res.json();
  return { user: body.user, token: body.token, email, password };
}

async function createCommunityViaApi(request, token, name, description = 'Playwright E2E community') {
  const res = await request.post(`${API_BASE}/communities`, {
    headers: { Authorization: `Bearer ${token}` },
    multipart: { name, description },
  });
  expect(res.status()).toBe(201);
  const body = await res.json();
  return body.community;
}

async function createPostViaApi(request, token, communityName, payload) {
  const res = await request.post(`${API_BASE}/communities/${encodeURIComponent(communityName)}/posts`, {
    headers: { Authorization: `Bearer ${token}` },
    data: payload,
  });
  expect(res.status()).toBe(201);
  const body = await res.json();
  return body.post;
}

module.exports = {
  API_BASE,
  uniqueTag,
  expectNoLocalStorageToken,
  registerViaUI,
  loginViaUI,
  logoutViaUI,
  registerViaApi,
  createCommunityViaApi,
  createPostViaApi,
};
