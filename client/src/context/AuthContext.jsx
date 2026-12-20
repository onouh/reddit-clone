import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import authApi from '../api/authApi.js';
import communityApi from '../api/communityApi.js';
import postApi from '../api/postApi.js';
import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
  setUnauthorizedHandler,
} from '../api/client.js';
import { setActiveHistoryUser } from '../components/common/recentHistory.js';

const AuthContext = createContext(null);
const SESSION_TAB_KEY = 'anti_reddit_tab_session';

function hasTabSession() {
  try {
    return typeof window !== 'undefined' && window.sessionStorage?.getItem(SESSION_TAB_KEY) === '1';
  } catch {
    return false;
  }
}

function markTabSession() {
  try {
    if (typeof window !== 'undefined') window.sessionStorage?.setItem(SESSION_TAB_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

function clearTabSession() {
  try {
    if (typeof window !== 'undefined') window.sessionStorage?.removeItem(SESSION_TAB_KEY);
  } catch {
    // Ignore storage errors
  }
}

function normalizeName(name) {
  return String(name || '').trim().toLowerCase();
}

function buildSavedSet(savedIds) {
  if (!Array.isArray(savedIds)) return new Set();
  return new Set(savedIds.map((id) => String(id || '').trim()).filter(Boolean));
}

function buildJoinedState(communities = []) {
  const list = [];
  const nameSet = new Set();
  for (const item of communities) {
    if (!item) continue;
    if (typeof item === 'string') {
      const lower = normalizeName(item);
      if (lower && !nameSet.has(lower)) {
        nameSet.add(lower);
        list.push({ name: item, nameLower: lower });
      }
      continue;
    }
    const name = item.name || item.community?.name || '';
    const lower = normalizeName(name);
    if (!lower || nameSet.has(lower)) continue;
    nameSet.add(lower);
    list.push({
      _id: item._id || item.id || item.community?._id || lower,
      name,
      nameLower: lower,
      description: item.description || item.community?.description || '',
      iconFileId: item.iconFileId || item.community?.iconFileId || null,
      memberCount: item.memberCount ?? item.community?.memberCount ?? 0,
      moderators: item.moderators || item.community?.moderators || [],
      isModerator: Boolean(item.isModerator),
    });
  }
  return { list, nameSet };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [joinedCommunities, setJoinedCommunities] = useState(() => new Set());
  const [joinedCommunityList, setJoinedCommunityList] = useState([]);
  const [moderatedCommunities, setModeratedCommunities] = useState(() => new Set());
  const [membershipRevision, setMembershipRevision] = useState(0);
  const [savedPostIds, setSavedPostIds] = useState(() => new Set());
  const [authModalMode, setAuthModalMode] = useState(null); // 'login' | 'signup' | null
  const [createCommunityOpen, setCreateCommunityOpen] = useState(false);
  const sessionVersionRef = useRef(0);

  const openAuthModal = useCallback((mode = 'login') => {
    setAuthModalMode(mode === 'signup' ? 'signup' : 'login');
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalMode(null);
  }, []);

  const openCreateCommunity = useCallback(() => {
    if (!user && !getAccessToken()) {
      setAuthModalMode('login');
      return;
    }
    setCreateCommunityOpen(true);
  }, [user]);

  const closeCreateCommunity = useCallback(() => {
    setCreateCommunityOpen(false);
  }, []);

  const applyMembershipPayload = useCallback((payload, sessionVersion) => {
    if (sessionVersion !== sessionVersionRef.current) return;

    const modRaw = payload?.moderatedCommunities;
    const modSet = new Set(
      (Array.isArray(modRaw) ? modRaw : [])
        .map((c) => normalizeName(typeof c === 'string' ? c : c?.name || c?.nameLower || ''))
        .filter(Boolean),
    );
    setModeratedCommunities(modSet);

    const joinedRaw = Array.isArray(payload?.joinedCommunities) ? payload.joinedCommunities : [];
    const enriched = joinedRaw.map((c) => {
      if (typeof c === 'string') {
        return { name: c, isModerator: modSet.has(normalizeName(c)) };
      }
      return {
        ...c,
        isModerator: Boolean(c?.isModerator || modSet.has(normalizeName(c?.name))),
      };
    });
    const { list, nameSet } = buildJoinedState(enriched);
    setJoinedCommunityList(list);
    setJoinedCommunities(nameSet);
    setMembershipRevision((n) => n + 1);

    if (Array.isArray(payload?.savedPostIds)) {
      setSavedPostIds(buildSavedSet(payload.savedPostIds));
    }
  }, []);

  const syncSessionExtras = useCallback(
    async (currentUser, serverPayload = null, sessionVersion = sessionVersionRef.current) => {
      if (sessionVersion !== sessionVersionRef.current) return;

      if (!currentUser) {
        setJoinedCommunities(new Set());
        setJoinedCommunityList([]);
        setModeratedCommunities(new Set());
        setSavedPostIds(new Set());
        return;
      }

      if (
        serverPayload &&
        (Array.isArray(serverPayload.joinedCommunities) ||
          Array.isArray(serverPayload.moderatedCommunities))
      ) {
        applyMembershipPayload(serverPayload, sessionVersion);
        return;
      }

      try {
        const meData = await authApi.me();
        if (sessionVersion !== sessionVersionRef.current) return;
        applyMembershipPayload(meData || {}, sessionVersion);
      } catch {
        if (sessionVersion !== sessionVersionRef.current) return;
        setJoinedCommunities(new Set());
        setJoinedCommunityList([]);
        setModeratedCommunities(new Set());
        setSavedPostIds(new Set());
      }
    },
    [applyMembershipPayload],
  );

  const clearSession = useCallback(() => {
    sessionVersionRef.current += 1;
    clearTabSession();
    clearAccessToken();
    setToken(null);
    setUser(null);
    setJoinedCommunities(new Set());
    setJoinedCommunityList([]);
    setModeratedCommunities(new Set());
    setMembershipRevision((n) => n + 1);
    setSavedPostIds(new Set());
    setCreateCommunityOpen(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSession();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  // Hydrate strictly from HttpOnly refresh cookie within the same tab session (zero localStorage JWT)
  const hydrateSession = useCallback(async () => {
    const version = sessionVersionRef.current;
    if (!hasTabSession()) {
      authApi.logout().catch(() => {});
      if (version === sessionVersionRef.current) {
        clearSession();
        setLoading(false);
      }
      return null;
    }
    try {
      const data = await authApi.refresh();
      if (version !== sessionVersionRef.current) return null;
      const nextToken = data?.token || null;
      const nextUser = data?.user || null;
      if (nextToken && nextUser) {
        setAccessToken(nextToken);
        setToken(nextToken);
        setUser(nextUser);
        await syncSessionExtras(nextUser, data, version);
        return nextUser;
      }
      clearSession();
      return null;
    } catch {
      if (version === sessionVersionRef.current) {
        clearSession();
      }
      return null;
    } finally {
      if (version === sessionVersionRef.current) {
        setLoading(false);
      }
    }
  }, [clearSession, syncSessionExtras]);

  useEffect(() => {
    hydrateSession();
  }, [hydrateSession]);

  useEffect(() => {
    setActiveHistoryUser(user);
  }, [user]);

  const refreshUser = useCallback(async () => {
    if (!getAccessToken()) {
      return hydrateSession();
    }
    const version = sessionVersionRef.current;
    try {
      const data = await authApi.me();
      if (version !== sessionVersionRef.current) return null;
      const fetchedUser = data?.user || null;
      if (!fetchedUser) {
        clearSession();
        return null;
      }
      setUser(fetchedUser);
      await syncSessionExtras(fetchedUser, data, version);
      return fetchedUser;
    } catch {
      if (version === sessionVersionRef.current) {
        clearSession();
      }
      return null;
    }
  }, [clearSession, hydrateSession, syncSessionExtras]);

  const login = useCallback(
    async (credentials) => {
      const data = await authApi.login(credentials);
      const version = sessionVersionRef.current + 1;
      sessionVersionRef.current = version;
      const nextToken = data?.token || null;
      const nextUser = data?.user || null;
      if (nextToken && nextUser) {
        markTabSession();
      }
      setAccessToken(nextToken);
      setToken(nextToken);
      setUser(nextUser);
      setJoinedCommunities(new Set());
      setJoinedCommunityList([]);
      setModeratedCommunities(new Set());
      setSavedPostIds(buildSavedSet(data?.savedPostIds));
      setAuthModalMode(null);
      if (nextUser) {
        await syncSessionExtras(nextUser, data, version);
      }
      return data;
    },
    [syncSessionExtras],
  );

  const register = useCallback(
    async (payload) => {
      const data = await authApi.register(payload);
      const version = sessionVersionRef.current + 1;
      sessionVersionRef.current = version;
      const nextToken = data?.token || null;
      const nextUser = data?.user || null;
      if (nextToken && nextUser) {
        markTabSession();
      }
      setAccessToken(nextToken);
      setToken(nextToken);
      setUser(nextUser);
      setJoinedCommunities(new Set());
      setJoinedCommunityList([]);
      setModeratedCommunities(new Set());
      setSavedPostIds(buildSavedSet(data?.savedPostIds));
      setAuthModalMode(null);
      if (nextUser) {
        await syncSessionExtras(nextUser, data, version);
      }
      return data;
    },
    [syncSessionExtras],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local session regardless of network failure
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const isJoined = useCallback(
    (name) => joinedCommunities.has(normalizeName(name)),
    [joinedCommunities],
  );

  const isSaved = useCallback(
    (postId) => {
      if (!postId) return false;
      return savedPostIds.has(String(postId));
    },
    [savedPostIds],
  );

  const toggleSavedPost = useCallback(
    async (postId) => {
      if (!user) {
        setAuthModalMode('login');
        return { requiresAuth: true, isSaved: false };
      }
      const pid = String(postId || '').trim();
      if (!pid) return { isSaved: false };

      const version = sessionVersionRef.current;
      const currentlySaved = savedPostIds.has(pid);

      // Optimistic update
      setSavedPostIds((prev) => {
        const next = new Set(prev);
        if (currentlySaved) next.delete(pid);
        else next.add(pid);
        return next;
      });

      try {
        const res = await postApi.toggleSave(pid);
        if (version !== sessionVersionRef.current) return { isSaved: false };
        const serverSaved =
          typeof res?.isSaved === 'boolean' ? res.isSaved : !currentlySaved;
        setSavedPostIds((prev) => {
          const next = new Set(prev);
          if (serverSaved) next.add(pid);
          else next.delete(pid);
          return next;
        });
        return { ...res, isSaved: serverSaved };
      } catch (err) {
        if (version === sessionVersionRef.current) {
          // Rollback on failure
          setSavedPostIds((prev) => {
            const next = new Set(prev);
            if (currentlySaved) next.add(pid);
            else next.delete(pid);
            return next;
          });
        }
        throw err;
      }
    },
    [user, savedPostIds],
  );

  const isModeratorOf = useCallback(
    (community) => {
      if (!user || !community) return false;
      const commName = normalizeName(
        typeof community === 'string' ? community : community.name,
      );
      if (commName && moderatedCommunities.has(commName)) return true;
      const uid = String(user._id || user.id || '');
      if (!uid) return false;
      if (community.isModerator) return true;
      if (community.creator) {
        const creatorId =
          typeof community.creator === 'object'
            ? String(community.creator._id || community.creator.id || '')
            : String(community.creator);
        if (creatorId === uid) return true;
      }
      if (Array.isArray(community.moderators)) {
        return community.moderators.some((mod) => {
          const modId =
            typeof mod === 'object' ? String(mod._id || mod.id || '') : String(mod);
          return modId === uid;
        });
      }
      return false;
    },
    [user, moderatedCommunities],
  );

  const addJoinedCommunity = useCallback((communityObj, { bumpRevision = true } = {}) => {
    if (!communityObj?.name) return;
    const lower = normalizeName(communityObj.name);
    if (communityObj.isModerator) {
      setModeratedCommunities((prev) => {
        if (prev.has(lower)) return prev;
        const next = new Set(prev);
        next.add(lower);
        return next;
      });
    }
    setJoinedCommunities((prev) => {
      const next = new Set(prev);
      next.add(lower);
      return next;
    });
    setJoinedCommunityList((prev) => {
      const exists = prev.some((c) => normalizeName(c.name) === lower);
      if (exists) {
        return prev.map((c) =>
          normalizeName(c.name) === lower ? { ...c, ...communityObj, nameLower: lower } : c,
        );
      }
      return [
        {
          _id: communityObj._id || communityObj.id || lower,
          name: communityObj.name,
          nameLower: lower,
          description: communityObj.description || '',
          iconFileId: communityObj.iconFileId || null,
          memberCount: communityObj.memberCount ?? 1,
          moderators: communityObj.moderators || [],
          isModerator: Boolean(communityObj.isModerator),
        },
        ...prev,
      ];
    });
    if (bumpRevision) {
      setMembershipRevision((n) => n + 1);
    }
  }, []);

  const toggleJoinedCommunity = useCallback(
    async (name, communityMeta = null) => {
      if (!user) {
        setAuthModalMode('login');
        return { requiresAuth: true, joined: false };
      }

      const lower = normalizeName(name);
      if (!lower) return { joined: false };

      const currentlyJoined = joinedCommunities.has(lower);
      const prevEntry = joinedCommunityList.find((c) => normalizeName(c.name) === lower) || null;
      const version = sessionVersionRef.current;

      // Optimistic update for both membership set and sidebar community list
      setJoinedCommunities((prev) => {
        const next = new Set(prev);
        if (currentlyJoined) next.delete(lower);
        else next.add(lower);
        return next;
      });

      if (currentlyJoined) {
        setJoinedCommunityList((prev) =>
          prev.filter((c) => normalizeName(c.name) !== lower),
        );
      } else {
        addJoinedCommunity(communityMeta?.name ? communityMeta : { ...communityMeta, name }, {
          bumpRevision: false,
        });
      }

      try {
        if (currentlyJoined) {
          const res = await communityApi.leave(name);
          if (version !== sessionVersionRef.current) return { joined: false };
          setJoinedCommunityList((prev) =>
            prev.filter((c) => normalizeName(c.name) !== lower),
          );
          setMembershipRevision((n) => n + 1);
          return { joined: false, ...res };
        }
        const res = await communityApi.join(name);
        if (version !== sessionVersionRef.current) return { joined: true };
        const serverCommunity =
          res?.community && typeof res.community === 'object'
            ? res.community
            : communityMeta?.name
              ? {
                  ...communityMeta,
                  ...(Number.isFinite(Number(res?.memberCount))
                    ? { memberCount: Number(res.memberCount) }
                    : {}),
                }
              : { name };
        addJoinedCommunity(serverCommunity, { bumpRevision: true });
        return { joined: true, ...res };
      } catch (err) {
        if (version === sessionVersionRef.current) {
          // Rollback both optimistic updates on failure
          setJoinedCommunities((prev) => {
            const next = new Set(prev);
            if (currentlyJoined) next.add(lower);
            else next.delete(lower);
            return next;
          });
          setJoinedCommunityList((prev) => {
            if (currentlyJoined) {
              if (prev.some((c) => normalizeName(c.name) === lower)) return prev;
              return prevEntry ? [prevEntry, ...prev] : prev;
            }
            return prev.filter((c) => normalizeName(c.name) !== lower);
          });
          setMembershipRevision((n) => n + 1);
        }
        throw err;
      }
    },
    [user, joinedCommunities, joinedCommunityList, addJoinedCommunity],
  );

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      isAuthenticated: Boolean(user && token),
      joinedCommunities,
      joinedCommunityList,
      moderatedCommunities,
      membershipRevision,
      savedPostIds,
      isJoined,
      isSaved,
      isModeratorOf,
      login,
      register,
      logout,
      refreshUser,
      toggleJoinedCommunity,
      toggleSavedPost,
      addJoinedCommunity,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      createCommunityOpen,
      openCreateCommunity,
      closeCreateCommunity,
    }),
    [
      user,
      token,
      loading,
      joinedCommunities,
      joinedCommunityList,
      moderatedCommunities,
      membershipRevision,
      savedPostIds,
      isJoined,
      isSaved,
      isModeratorOf,
      login,
      register,
      logout,
      refreshUser,
      toggleJoinedCommunity,
      toggleSavedPost,
      addJoinedCommunity,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      createCommunityOpen,
      openCreateCommunity,
      closeCreateCommunity,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}

export default AuthContext;
