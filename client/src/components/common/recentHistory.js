/**
 * Lightweight, safe localStorage display history for recently visited
 * communities and posts (matching Shreddit's left-nav RECENT & right-rail RECENT POSTS).
 * Stores ONLY public display metadata — zero tokens, secrets, or personal data.
 */

const RECENT_COMMUNITIES_KEY = 'shreddit_recent_communities';
const RECENT_POSTS_KEY = 'shreddit_recent_posts';
const VIEW_MODE_KEY = 'shreddit_view_mode';
const MAX_RECENT_COMMUNITIES = 5;
const MAX_RECENT_POSTS = 5;

let activeUserKey = 'guest';

function normalizeUserKey(userOrId) {
  if (!userOrId) return 'guest';
  const raw =
    typeof userOrId === 'object'
      ? userOrId._id || userOrId.id || userOrId.username || ''
      : userOrId;
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned || 'guest';
}

function getScopedKey(baseKey) {
  return `${baseKey}:${activeUserKey}`;
}

export function setActiveHistoryUser(userOrId) {
  const nextKey = normalizeUserKey(userOrId);
  if (nextKey === activeUserKey) return;
  activeUserKey = nextKey;
  notifyHistoryUpdate('shreddit:recent-communities');
  notifyHistoryUpdate('shreddit:recent-posts');
}

function safeReadJson(key, fallback) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key, value) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function notifyHistoryUpdate(eventName) {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event(eventName));
    }
  } catch {
    // Ignore dispatch errors
  }
}

export function getRecentCommunities() {
  const list = safeReadJson(getScopedKey(RECENT_COMMUNITIES_KEY), []);
  return Array.isArray(list) ? list.filter((item) => item && typeof item.name === 'string') : [];
}

export function recordRecentCommunity(community) {
  if (!community?.name || typeof community.name !== 'string') return;
  const entry = {
    name: community.name,
    iconFileId: community.iconFileId ? String(community.iconFileId) : null,
    visitedAt: Date.now(),
  };
  const lower = entry.name.toLowerCase();
  const next = [entry, ...getRecentCommunities().filter((c) => c.name.toLowerCase() !== lower)].slice(
    0,
    MAX_RECENT_COMMUNITIES,
  );
  safeWriteJson(getScopedKey(RECENT_COMMUNITIES_KEY), next);
  notifyHistoryUpdate('shreddit:recent-communities');
}

export function getRecentPosts() {
  const list = safeReadJson(getScopedKey(RECENT_POSTS_KEY), []);
  return Array.isArray(list)
    ? list.filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string')
    : [];
}

export function recordRecentPost(post) {
  const id = String(post?._id || post?.id || '');
  const title = typeof post?.title === 'string' ? post.title.trim() : '';
  const communityName =
    typeof post?.community === 'object' ? post.community?.name || '' : String(post?.community || '');
  if (!id || !title || !communityName || post?.status === 'removed') return;

  const entry = {
    id,
    title: title.slice(0, 180),
    communityName,
    communityIconFileId:
      typeof post?.community === 'object' && post.community?.iconFileId
        ? String(post.community.iconFileId)
        : null,
    score: Number(post.score) || 0,
    commentCount: Number(post.commentCount) || 0,
    visitedAt: Date.now(),
  };
  const next = [entry, ...getRecentPosts().filter((p) => p.id !== id)].slice(0, MAX_RECENT_POSTS);
  safeWriteJson(getScopedKey(RECENT_POSTS_KEY), next);
  notifyHistoryUpdate('shreddit:recent-posts');
}

export function clearRecentPosts() {
  safeWriteJson(getScopedKey(RECENT_POSTS_KEY), []);
  notifyHistoryUpdate('shreddit:recent-posts');
}

export function getSavedViewMode() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'card';
    const val = window.localStorage.getItem(VIEW_MODE_KEY);
    return val === 'compact' ? 'compact' : 'card';
  } catch {
    return 'card';
  }
}

export function setSavedViewMode(mode) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(VIEW_MODE_KEY, mode === 'compact' ? 'compact' : 'card');
  } catch {
    // Ignore storage errors
  }
}
