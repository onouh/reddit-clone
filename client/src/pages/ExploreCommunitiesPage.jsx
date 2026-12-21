import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Compass,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Users,
  X,
} from 'lucide-react';
import communityApi from '../api/communityApi.js';
import { extractApiError } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import Avatar from '../components/common/Avatar.jsx';
import PaginationBar from '../components/post/PaginationBar.jsx';
import { useToast } from '../components/common/Toast.jsx';
import {
  formatScore,
  getDeterministicColor,
  mediaUrl,
} from '../components/common/formatUtils.js';

const PAGE_LIMIT = 12;

const SORT_OPTIONS = [
  { id: 'popular', label: 'Popular' },
  { id: 'new', label: 'Newest' },
  { id: 'name', label: 'A–Z' },
];

function CommunityCardSkeleton() {
  return (
    <div
      className="overflow-hidden rounded-2xl"
      style={{
        backgroundColor: 'var(--bg-weak)',
        border: '1px solid var(--border-weak)',
      }}
    >
      <div className="shreddit-shimmer h-14 w-full" />
      <div className="p-4 pt-3 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="shreddit-shimmer h-11 w-11 rounded-full shrink-0" />
            <div className="space-y-1.5">
              <div className="shreddit-shimmer h-4 w-28 rounded-full" />
              <div className="shreddit-shimmer h-3 w-20 rounded-full" />
            </div>
          </div>
          <div className="shreddit-shimmer h-9 w-16 rounded-full shrink-0" />
        </div>
        <div className="space-y-1.5">
          <div className="shreddit-shimmer h-3 w-full rounded-full" />
          <div className="shreddit-shimmer h-3 w-3/4 rounded-full" />
        </div>
      </div>
    </div>
  );
}

function ExploreCommunityCard({ community, onMembershipChange }) {
  const { isAuthenticated, isJoined, isModeratorOf, toggleJoinedCommunity } = useAuth();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [bannerError, setBannerError] = useState(false);

  if (!community?.name) return null;

  const joined = isAuthenticated ? isJoined(community.name) : false;
  const isMod = isAuthenticated ? isModeratorOf(community) : false;
  const memberCount = Math.max(0, Number(community.memberCount) || 0);
  const bannerUrl = mediaUrl(community.bannerFileId);
  const accent = getDeterministicColor(community.name);

  const handleToggleJoin = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      const res = await toggleJoinedCommunity(community.name, community);
      if (res?.requiresAuth) return;
      const nextCount = Number.isFinite(Number(res?.memberCount))
        ? Number(res.memberCount)
        : Math.max(0, memberCount + (res?.joined ? 1 : -1));
      onMembershipChange?.(community.name, Boolean(res?.joined), nextCount);
      toast.success(
        res?.joined ? `Joined r/${community.name}` : `Left r/${community.name}`,
      );
    } catch (err) {
      toast.error(extractApiError(err, 'Could not update membership.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      className="flex flex-col overflow-hidden rounded-2xl transition-colors"
      style={{
        backgroundColor: 'var(--bg-weak)',
        border: '1px solid var(--border-weak)',
      }}
    >
      <Link
        to={`/r/${encodeURIComponent(community.name)}`}
        className="block h-14 w-full overflow-hidden"
        aria-label={`Visit r/${community.name}`}
        style={{
          backgroundColor: 'var(--bg-pill)',
          backgroundImage:
            !bannerUrl || bannerError
              ? `linear-gradient(135deg, ${accent}40 0%, var(--bg-pill) 75%)`
              : undefined,
        }}
      >
        {bannerUrl && !bannerError && (
          <img
            src={bannerUrl}
            alt=""
            onError={() => setBannerError(true)}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        )}
      </Link>

      <div className="flex flex-1 flex-col gap-3 p-4 pt-3">
        <div className="flex items-start justify-between gap-3">
          <Link
            to={`/r/${encodeURIComponent(community.name)}`}
            className="flex min-w-0 flex-1 items-center gap-3 group"
          >
            <Avatar
              fileId={community.iconFileId}
              name={community.name}
              size={44}
              kind="community"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-[15px] font-bold text-text-strong group-hover:underline">
                  r/{community.name}
                </h2>
                {isMod && (
                  <span
                    title="Moderator"
                    style={{ color: 'var(--mod-green)' }}
                    className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold uppercase tracking-wide"
                  >
                    <Shield className="h-3 w-3" strokeWidth={2.3} />
                    MOD
                  </span>
                )}
              </div>
              <p className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-text-weak tabular-nums">
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {formatScore(memberCount)} {memberCount === 1 ? 'member' : 'members'}
                </span>
              </p>
            </div>
          </Link>

          <button
            type="button"
            onClick={handleToggleJoin}
            disabled={busy}
            className="shreddit-pill h-9 shrink-0 px-4 text-[13px] transition-colors disabled:opacity-60"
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
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : joined ? (
              'Joined'
            ) : (
              'Join'
            )}
          </button>
        </div>

        <p className="line-clamp-2 text-[13px] leading-snug text-text-default">
          {community.description
            ? community.description
            : `Join the conversation in r/${community.name}.`}
        </p>
      </div>
    </article>
  );
}

/**
 * Explore Communities directory (`/explore`) with live search, sorting,
 * membership toggles, and shared PaginationBar.
 */
export default function ExploreCommunitiesPage() {
  const { openCreateCommunity } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const qParam = String(searchParams.get('q') || '').trim();
  const sortParam = String(searchParams.get('sort') || 'popular').toLowerCase();
  const sort = ['popular', 'new', 'name'].includes(sortParam) ? sortParam : 'popular';
  const pageParam = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

  const [searchInput, setSearchInput] = useState(qParam);
  const [communities, setCommunities] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const reqIdRef = useRef(0);

  // Sync input when URL query changes externally
  useEffect(() => {
    setSearchInput(qParam);
  }, [qParam]);

  // Debounce search input updates into URL query params
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === qParam) return undefined;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (trimmed) next.set('q', trimmed);
      else next.delete('q');
      next.delete('page');
      setSearchParams(next, { replace: true });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, qParam, searchParams, setSearchParams]);

  const fetchCommunities = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await communityApi.list({
        q: qParam || undefined,
        sort,
        page: pageParam,
        limit: PAGE_LIMIT,
      });
      if (reqId !== reqIdRef.current) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      setCommunities(items);
      setPagination(data?.pagination || null);
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setCommunities([]);
      setPagination(null);
      setError(extractApiError(err, 'Could not load communities right now.'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [qParam, sort, pageParam]);

  useEffect(() => {
    fetchCommunities();
  }, [fetchCommunities]);

  const handleSortChange = (nextSort) => {
    const next = new URLSearchParams(searchParams);
    next.set('sort', nextSort);
    next.delete('page');
    setSearchParams(next);
  };

  const handlePageChange = (nextPage) => {
    const next = new URLSearchParams(searchParams);
    if (nextPage <= 1) next.delete('page');
    else next.set('page', String(nextPage));
    setSearchParams(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleClearSearch = () => {
    setSearchInput('');
    const next = new URLSearchParams(searchParams);
    next.delete('q');
    next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const handleMembershipChange = (communityName, isMember, nextCount) => {
    const lower = String(communityName || '').toLowerCase();
    setCommunities((prev) =>
      prev.map((c) =>
        String(c.name || '').toLowerCase() === lower
          ? { ...c, isMember, memberCount: nextCount }
          : c,
      ),
    );
  };

  const totalCount = Number(pagination?.totalItems) || 0;

  return (
    <AppShell wide>
      {/* Header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--brand-orange)',
            }}
          >
            <Compass className="h-5 w-5" strokeWidth={2.1} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] sm:text-[26px] font-bold leading-tight text-text-strong">
                Explore Communities
              </h1>
              {!loading && totalCount > 0 && (
                <span
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    color: 'var(--text-weak)',
                  }}
                >
                  {formatScore(totalCount)}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[13px] text-text-weak">
              Discover and join communities that match your interests.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateCommunity}
          className="shreddit-pill h-10 shrink-0 px-4 text-[13px] text-white"
          style={{ backgroundColor: 'var(--brand-cta)' }}
        >
          <Plus className="h-4 w-4" strokeWidth={2.3} />
          Create a community
        </button>
      </header>

      {/* Search & Sort Toolbar */}
      <div
        className="mb-5 flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between"
        style={{ borderBottom: '1px solid var(--border-weak)' }}
      >
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-weak" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search communities by name or topic..."
            aria-label="Search communities"
            className="shreddit-input h-10 w-full rounded-full pl-9 pr-9 text-[13px]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={handleClearSearch}
              aria-label="Clear community search"
              className="shreddit-icon-btn absolute right-1.5 top-1/2 h-7 w-7 -translate-y-1/2 text-text-weak"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Sort communities"
        >
          {SORT_OPTIONS.map((opt) => {
            const active = sort === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSortChange(opt.id)}
                className="shreddit-pill h-9 px-4 text-[13px] transition-colors"
                style={{
                  backgroundColor: active ? 'var(--bg-selected)' : 'var(--bg-pill)',
                  color: active ? 'var(--text-strong)' : 'var(--text-weak)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading Skeleton Grid */}
      {loading && (
        <div
          className="grid gap-3 sm:grid-cols-2"
          aria-busy="true"
          aria-label="Loading communities"
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <CommunityCardSkeleton key={idx} />
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div
          role="alert"
          className="my-6 flex flex-col items-center gap-3 rounded-2xl p-8 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <AlertCircle className="h-8 w-8" style={{ color: 'var(--danger)' }} />
          <p className="text-[14px] font-medium text-text-strong">{error}</p>
          <button
            type="button"
            onClick={fetchCommunities}
            className="shreddit-pill h-9 px-4 text-[13px] hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            <RotateCcw className="h-4 w-4" />
            Try again
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && communities.length === 0 && (
        <div
          className="my-6 flex flex-col items-center gap-3 rounded-2xl p-10 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <Compass className="h-10 w-10 text-text-weak" strokeWidth={1.6} />
          <h2 className="text-[18px] font-bold text-text-strong">
            {qParam ? `No communities found for "${qParam}"` : 'No communities yet'}
          </h2>
          <p className="max-w-md text-[14px] text-text-weak">
            {qParam
              ? 'Try another search term or start a brand-new community yourself.'
              : 'Be the first to create a community and start a conversation.'}
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            {qParam && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="shreddit-pill h-10 px-5 text-[14px] hover:bg-bg-hover"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  color: 'var(--text-strong)',
                }}
              >
                Clear search
              </button>
            )}
            <button
              type="button"
              onClick={openCreateCommunity}
              className="shreddit-pill h-10 px-5 text-[14px] text-white"
              style={{ backgroundColor: 'var(--brand-cta)' }}
            >
              <Plus className="h-4 w-4" />
              Create a community
            </button>
          </div>
        </div>
      )}

      {/* Community Directory Grid */}
      {!loading && !error && communities.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {communities.map((community) => (
              <ExploreCommunityCard
                key={community._id || community.id || community.name}
                community={community}
                onMembershipChange={handleMembershipChange}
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
