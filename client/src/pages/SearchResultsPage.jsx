import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Loader2,
  MessageCircle,
  SearchX,
  Users,
} from 'lucide-react';
import AppShell from '../components/layout/AppShell.jsx';
import Avatar from '../components/common/Avatar.jsx';
import PostCard from '../components/post/PostCard.jsx';
import PaginationBar from '../components/post/PaginationBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useChat } from '../context/ChatContext.jsx';
import { useToast } from '../components/common/Toast.jsx';
import searchApi from '../api/searchApi.js';
import { extractApiError } from '../api/client.js';
import { formatScore } from '../components/common/formatUtils.js';

const SEARCH_TABS = [
  { id: 'communities', label: 'Communities' },
  { id: 'users', label: 'People' },
  { id: 'posts', label: 'Posts' },
];

const PAGE_LIMIT = 10;

function normalizeTab(raw) {
  const lower = String(raw || '').toLowerCase();
  if (lower === 'communities' || lower === 'users' || lower === 'posts') {
    return lower;
  }
  return 'posts';
}

function getEntityId(entity) {
  return String(entity?._id || entity?.id || '');
}

function CommunityResultCard({ community }) {
  const { isJoined, toggleJoinedCommunity } = useAuth();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const [memberCount, setMemberCount] = useState(Number(community?.memberCount) || 0);
  if (!community?.name) return null;
  const joined = isJoined(community.name);

  const handleToggleJoin = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      const result = await toggleJoinedCommunity(community.name, community);
      if (!result?.requiresAuth) {
        setMemberCount(result.memberCount);
        toast.success(
          result?.joined
            ? `Joined r/${community.name}`
            : `Left r/${community.name}`,
        );
      }
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to update membership.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      className="flex items-start justify-between gap-4 rounded-2xl px-4 py-3.5 transition-colors hover:bg-bg-weak"
      style={{ borderBottom: '1px solid var(--border-weak)' }}
    >
      <Link
        to={`/r/${encodeURIComponent(community.name)}`}
        className="flex min-w-0 flex-1 items-start gap-3.5"
      >
        <Avatar
          fileId={community.iconFileId}
          name={community.name}
          size={48}
          kind="community"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="truncate text-[15px] font-bold text-text-strong hover:underline">
              r/{community.name}
            </h3>
            <span className="inline-flex items-center gap-1 text-[12px] text-text-weak tabular-nums">
              <Users className="h-3.5 w-3.5" />
              {formatScore(memberCount)} {memberCount === 1 ? 'member' : 'members'}
            </span>
          </div>
          {community.description && (
            <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-text-weak">
              {community.description}
            </p>
          )}
        </div>
      </Link>

      <button
        type="button"
        onClick={handleToggleJoin}
        disabled={busy}
        className="shreddit-pill h-9 shrink-0 px-4 text-[13px] disabled:opacity-60"
        style={
          joined
            ? {
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-strong)',
                border: '1px solid var(--border-default)',
              }
            : {
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
              }
        }
      >
        {joined ? 'Joined' : 'Join'}
      </button>
    </article>
  );
}

function PersonResultCard({ person }) {
  const { user: currentUser, isAuthenticated, openAuthModal } = useAuth();
  const { openChatWithUser } = useChat();
  const { toast } = useToast();
  const [startingChat, setStartingChat] = useState(false);

  if (!person?.username) return null;

  const isSelf = Boolean(
    currentUser &&
      String(currentUser.username || '').toLowerCase() ===
        String(person.username || '').toLowerCase(),
  );
  const karma = Number.isFinite(Number(person.karma))
    ? Number(person.karma)
    : (Number(person.postKarma) || 0) + (Number(person.commentKarma) || 0);

  const handleChat = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    if (startingChat) return;
    setStartingChat(true);
    try {
      await openChatWithUser(person.username);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to open chat right now.'));
    } finally {
      setStartingChat(false);
    }
  };

  return (
    <article
      className="flex items-start justify-between gap-4 rounded-2xl px-4 py-3.5 transition-colors hover:bg-bg-weak"
      style={{ borderBottom: '1px solid var(--border-weak)' }}
    >
      <Link
        to={`/u/${encodeURIComponent(person.username)}`}
        className="flex min-w-0 flex-1 items-start gap-3.5"
      >
        <Avatar
          fileId={person.avatarFileId}
          name={person.displayName || person.username}
          size={48}
          kind="user"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="truncate text-[15px] font-bold text-text-strong hover:underline">
              u/{person.username}
            </h3>
            {person.displayName &&
              person.displayName.toLowerCase() !== person.username.toLowerCase() && (
                <span className="truncate text-[13px] text-text-weak">
                  {person.displayName}
                </span>
              )}
          </div>
          <p className="mt-0.5 text-[12px] font-medium text-text-weak tabular-nums">
            {formatScore(karma)} karma
          </p>
          {person.bio && (
            <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-text-default">
              {person.bio}
            </p>
          )}
        </div>
      </Link>

      {!isSelf && (
        <button
          type="button"
          onClick={handleChat}
          disabled={startingChat}
          className="shreddit-pill h-9 shrink-0 px-3.5 text-[13px] disabled:opacity-60"
          style={{
            backgroundColor: 'var(--bg-pill)',
            color: 'var(--text-strong)',
          }}
        >
          {startingChat ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <MessageCircle className="h-3.5 w-3.5" strokeWidth={2.2} />
          )}
          <span>Chat</span>
        </button>
      )}
    </article>
  );
}

export function SearchResultsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = String(searchParams.get('q') || '').trim();
  const activeType = normalizeTab(searchParams.get('type'));
  const communityScope = String(searchParams.get('community') || '').trim();
  const rawPage = Number.parseInt(searchParams.get('page') || '1', 10);
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [railCommunities, setRailCommunities] = useState([]);
  const [railUsers, setRailUsers] = useState([]);

  const fetchResults = useCallback(async () => {
    if (!q) {
      setItems([]);
      setPagination(null);
      setError('');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const data = await searchApi.search({
        q,
        type: activeType,
        community: activeType === 'posts' ? communityScope : '',
        page,
        limit: PAGE_LIMIT,
      });
      setItems(Array.isArray(data?.items) ? data.items : []);
      setPagination(data?.pagination || null);
    } catch (err) {
      setItems([]);
      setPagination(null);
      setError(extractApiError(err, 'Search failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [q, activeType, communityScope, page]);

  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  // Fetch matching COMMUNITIES & PROFILES preview cards for RightRail on Posts tab
  useEffect(() => {
    if (!q || activeType !== 'posts') {
      setRailCommunities([]);
      setRailUsers([]);
      return undefined;
    }
    let cancelled = false;
    searchApi
      .search({ q, type: 'all', limit: 5 })
      .then((data) => {
        if (cancelled) return;
        const comms = Array.isArray(data?.communities)
          ? data.communities
          : Array.isArray(data?.communities?.items)
            ? data.communities.items
            : [];
        const usrs = Array.isArray(data?.users)
          ? data.users
          : Array.isArray(data?.users?.items)
            ? data.users.items
            : [];
        setRailCommunities(comms.slice(0, 5));
        setRailUsers(usrs.slice(0, 3));
      })
      .catch(() => {
        if (!cancelled) {
          setRailCommunities([]);
          setRailUsers([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [q, activeType]);

  const updateParams = (updates) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') {
        next.delete(key);
      } else {
        next.set(key, String(value));
      }
    });
    setSearchParams(next);
  };

  const handleTabChange = (nextType) => {
    updateParams({
      type: nextType,
      page: 1,
      community: nextType === 'posts' ? communityScope : '',
    });
  };

  const handlePageChange = (nextPage) => {
    updateParams({ page: nextPage });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePostUpdated = (updatedPost) => {
    if (!updatedPost) return;
    const targetId = getEntityId(updatedPost);
    setItems((prev) =>
      prev.map((p) => (getEntityId(p) === targetId ? { ...p, ...updatedPost } : p)),
    );
  };

  const handlePostDeleted = (deletedPostId) => {
    const targetId = String(deletedPostId || '');
    setItems((prev) => prev.filter((p) => getEntityId(p) !== targetId));
  };

  const searchRightRail =
    q && activeType === 'posts' && (railCommunities.length > 0 || railUsers.length > 0) ? (
      <div className="flex flex-col gap-4">
        {railCommunities.length > 0 && (
          <section className="shreddit-rail-card w-full p-4" aria-label="Matching communities">
            <h2 className="mb-3 text-[12px] font-bold uppercase tracking-[0.06em] text-text-weak">
              Communities
            </h2>
            <div className="flex flex-col gap-3">
              {railCommunities.map((comm) => (
                <Link
                  key={getEntityId(comm) || comm.name}
                  to={`/r/${encodeURIComponent(comm.name)}`}
                  className="flex items-center gap-2.5 rounded-lg p-1 -mx-1 hover:bg-bg-hover transition-colors"
                >
                  <Avatar
                    fileId={comm.iconFileId}
                    name={comm.name}
                    size={32}
                    kind="community"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-text-strong">
                      r/{comm.name}
                    </div>
                    <div className="truncate text-[11px] text-text-weak tabular-nums">
                      {formatScore(comm.memberCount || 0)} members
                    </div>
                  </div>
                </Link>
              ))}
            </div>
            <button
              type="button"
              onClick={() => handleTabChange('communities')}
              style={{ color: 'var(--link-blue)' }}
              className="mt-3 text-[12px] font-semibold hover:underline"
            >
              See more communities
            </button>
          </section>
        )}

        {railUsers.length > 0 && (
          <section className="shreddit-rail-card w-full p-4" aria-label="Matching profiles">
            <h2 className="mb-3 text-[12px] font-bold uppercase tracking-[0.06em] text-text-weak">
              Profiles
            </h2>
            <div className="flex flex-col gap-3">
              {railUsers.map((person) => {
                const karma = Number.isFinite(Number(person.karma))
                  ? Number(person.karma)
                  : (Number(person.postKarma) || 0) + (Number(person.commentKarma) || 0);
                return (
                  <Link
                    key={getEntityId(person) || person.username}
                    to={`/u/${encodeURIComponent(person.username)}`}
                    className="flex items-center gap-2.5 rounded-lg p-1 -mx-1 hover:bg-bg-hover transition-colors"
                  >
                    <Avatar
                      fileId={person.avatarFileId}
                      name={person.displayName || person.username}
                      size={32}
                      kind="user"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-text-strong">
                        u/{person.username}
                      </div>
                      <div className="truncate text-[11px] text-text-weak tabular-nums">
                        {formatScore(karma)} karma
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => handleTabChange('users')}
              style={{ color: 'var(--link-blue)' }}
              className="mt-3 text-[12px] font-semibold hover:underline"
            >
              See more Profiles
            </button>
          </section>
        )}
      </div>
    ) : null;

  return (
    <AppShell rightRail={searchRightRail}>
      {/* Header */}
      <div className="flex flex-col gap-3 pb-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-[20px] font-bold text-text-strong break-words">
            {q ? (
              <>
                Search results for{' '}
                <span className="text-text-default">&ldquo;{q}&rdquo;</span>
              </>
            ) : (
              'Search'
            )}
          </h1>
          {communityScope && activeType === 'posts' && (
            <div className="flex items-center gap-1.5 text-[12px] text-text-weak">
              <span>in r/{communityScope}</span>
              <button
                type="button"
                onClick={() => updateParams({ community: '', page: 1 })}
                className="underline hover:text-text-strong"
              >
                Search all
              </button>
            </div>
          )}
        </div>

        {/* 40px pill tabs */}
        <div
          role="tablist"
          aria-label="Search categories"
          className="flex items-center gap-2 pb-3"
          style={{ borderBottom: '1px solid var(--border-weak)' }}
        >
          {SEARCH_TABS.map((tab) => {
            const selected = activeType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleTabChange(tab.id)}
                className="shreddit-pill h-10 px-4 text-[14px]"
                style={{
                  backgroundColor: selected ? 'var(--bg-selected)' : 'transparent',
                  color: selected ? 'var(--text-strong)' : 'var(--text-weak)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results body */}
      {!q ? (
        <div className="flex flex-col items-center justify-center py-14 text-center">
          <SearchX className="h-11 w-11 text-text-weak" strokeWidth={1.6} />
          <h2 className="mt-3 text-[17px] font-bold text-text-strong">
            Enter a search term
          </h2>
          <p className="mt-1 max-w-[380px] text-[13px] text-text-weak">
            Use the search bar above to find communities, people, and posts.
          </p>
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center py-14 text-text-weak">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="my-4 rounded-2xl px-4 py-6 text-center text-[14px]"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger)',
          }}
        >
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center">
          <SearchX className="h-11 w-11 text-text-weak" strokeWidth={1.6} />
          <h2 className="mt-3 text-[17px] font-bold text-text-strong">
            Hm... we couldn&apos;t find any results for &ldquo;{q}&rdquo;
          </h2>
          <p className="mt-1 max-w-[400px] text-[13px] text-text-weak">
            Double-check your spelling or try switching to another tab.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col">
            {activeType === 'communities' &&
              items.map((community) => (
                <CommunityResultCard
                  key={getEntityId(community) || community.name}
                  community={community}
                />
              ))}

            {activeType === 'users' &&
              items.map((person) => (
                <PersonResultCard
                  key={getEntityId(person) || person.username}
                  person={person}
                />
              ))}

            {activeType === 'posts' &&
              items.map((post) => (
                <PostCard
                  key={getEntityId(post)}
                  post={post}
                  showCommunity
                  showJoinButton
                  onUpdated={handlePostUpdated}
                  onDeleted={handlePostDeleted}
                />
              ))}
          </div>

          <PaginationBar
            pagination={pagination}
            onPageChange={handlePageChange}
            disabled={loading}
          />
        </>
      )}
    </AppShell>
  );
}

export default SearchResultsPage;
