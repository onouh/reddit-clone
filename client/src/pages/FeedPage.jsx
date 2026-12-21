import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Compass, Plus, AlertCircle, RotateCcw } from 'lucide-react';
import postApi from '../api/postApi.js';
import { extractApiError } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import PostCard from '../components/post/PostCard.jsx';
import SortBar, { FEED_SORT_OPTIONS } from '../components/post/SortBar.jsx';
import PaginationBar from '../components/post/PaginationBar.jsx';
import RecentPostsCard from '../components/post/RecentPostsCard.jsx';
import PopularCommunitiesCard from '../components/community/PopularCommunitiesCard.jsx';
import { getSavedViewMode, setSavedViewMode } from '../components/common/recentHistory.js';

const PAGE_LIMIT = 10;

function PostSkeleton() {
  return (
    <div className="rounded-2xl px-4 py-4 border-b border-border-weak space-y-3">
      <div className="flex items-center gap-2">
        <div className="shreddit-shimmer h-6 w-6 rounded-full" />
        <div className="shreddit-shimmer h-3 w-24 rounded-full" />
        <div className="shreddit-shimmer h-3 w-16 rounded-full" />
      </div>
      <div className="shreddit-shimmer h-5 w-3/4 rounded-full" />
      <div className="space-y-2">
        <div className="shreddit-shimmer h-3.5 w-full rounded-full" />
        <div className="shreddit-shimmer h-3.5 w-5/6 rounded-full" />
      </div>
      <div className="flex items-center gap-2 pt-1">
        <div className="shreddit-shimmer h-8 w-24 rounded-full" />
        <div className="shreddit-shimmer h-8 w-16 rounded-full" />
        <div className="shreddit-shimmer h-8 w-20 rounded-full" />
      </div>
    </div>
  );
}

function mergeUniquePosts(existing, incoming) {
  const seen = new Set(existing.map((p) => String(p._id || p.id)));
  const merged = [...existing];
  for (const item of incoming) {
    const id = String(item._id || item.id);
    if (id && !seen.has(id)) {
      seen.add(id);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Primary Shreddit feed page handling both `home` (joined communities) and `popular` (all).
 */
export default function FeedPage({ feedType = 'home' }) {
  const {
    isAuthenticated,
    joinedCommunities,
    membershipRevision,
    openCreateCommunity,
    openAuthModal,
  } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const sortParam = searchParams.get('sort') || 'hot';
  const sort = ['hot', 'new', 'top'].includes(sortParam) ? sortParam : 'hot';
  const pageParam = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

  const [posts, setPosts] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState(() => getSavedViewMode());

  const handleViewModeChange = (nextMode) => {
    setViewMode(nextMode);
    setSavedViewMode(nextMode);
  };

  const isHome = feedType === 'home';
  const hasNoJoinedCommunities = isHome && isAuthenticated && joinedCommunities.size === 0;
  const fetchSeqRef = useRef(0);

  const fetchFeed = useCallback(
    async ({ targetPage = 1, append = false } = {}) => {
      const seq = ++fetchSeqRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const data = await postApi.getFeed({
          feed: isHome ? 'home' : 'popular',
          sort,
          page: targetPage,
          limit: PAGE_LIMIT,
        });
        if (seq !== fetchSeqRef.current) return;
        const items = Array.isArray(data?.items) ? data.items : [];
        setPosts((prev) => (append ? mergeUniquePosts(prev, items) : items));
        setPagination(data?.pagination || null);
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        if (!append) setPosts([]);
        setError(extractApiError(err, 'Could not load posts.'));
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [isHome, sort],
  );

  useEffect(() => {
    fetchFeed({ targetPage: pageParam, append: false });
  }, [fetchFeed, pageParam]);

  const prevRevisionRef = useRef(membershipRevision);
  const prevAuthRef = useRef(isAuthenticated);

  useEffect(() => {
    const revChanged = prevRevisionRef.current !== membershipRevision;
    const authChanged = prevAuthRef.current !== isAuthenticated;
    prevRevisionRef.current = membershipRevision;
    prevAuthRef.current = isAuthenticated;
    if (!isHome || (!revChanged && !authChanged)) return;

    if (pageParam > 1) {
      const next = new URLSearchParams(searchParams);
      next.delete('page');
      setSearchParams(next, { replace: true });
    } else {
      fetchFeed({ targetPage: 1, append: false });
    }
  }, [isHome, membershipRevision, isAuthenticated, pageParam, searchParams, setSearchParams, fetchFeed]);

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

  const handleLoadMore = (nextPage) => {
    fetchFeed({ targetPage: nextPage, append: true });
  };

  const handlePostUpdated = (updatedPost) => {
    const updatedId = String(updatedPost?._id || updatedPost?.id || '');
    if (!updatedId) return;
    setPosts((prev) =>
      prev.map((item) => (String(item._id || item.id) === updatedId ? updatedPost : item)),
    );
  };

  const handlePostDeleted = (deletedId) => {
    setPosts((prev) => prev.filter((item) => String(item._id || item.id) !== String(deletedId)));
  };

  return (
    <AppShell
      rightRail={
        isHome ? (
          <div className="flex flex-col gap-4">
            <RecentPostsCard />
            <PopularCommunitiesCard limit={5} />
          </div>
        ) : (
          <PopularCommunitiesCard limit={6} />
        )
      }
    >
      {/* Page context banner when Home feed has no joined communities yet */}
      {isHome && isAuthenticated && hasNoJoinedCommunities && (
        <section
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <div className="min-w-0 flex-1">
            <h1 className="text-[16px] font-bold text-text-strong">
              Personalize your Home feed
            </h1>
            <p className="mt-0.5 text-[13px] text-text-weak">
              You haven&apos;t joined any communities yet. Explore Popular posts or create your own community.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/explore"
              className="shreddit-pill h-9 px-4 text-[13px] text-white"
              style={{ backgroundColor: 'var(--brand-cta)' }}
            >
              <Compass className="h-4 w-4" />
              Explore Communities
            </Link>
            <button
              type="button"
              onClick={openCreateCommunity}
              className="shreddit-pill h-9 px-4 text-[13px] hover:bg-bg-hover"
              style={{
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-strong)',
              }}
            >
              <Plus className="h-4 w-4" />
              Create
            </button>
          </div>
        </section>
      )}

      {/* Subtle heading for Popular feed */}
      {!isHome && (
        <div className="mb-3 flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <Compass className="h-5 w-5 text-brand-orange" />
            <h1 className="text-[20px] font-bold text-text-strong">Popular</h1>
          </div>
          <span className="text-[12px] text-text-weak">Top posts across all communities</span>
        </div>
      )}

      {/* Sort Dropdown Bar */}
      <SortBar
        value={sort}
        onChange={handleSortChange}
        options={FEED_SORT_OPTIONS}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        className="mb-2 px-1"
      />

      {/* Loading Skeletons */}
      {loading && (
        <div aria-busy="true" aria-label="Loading posts">
          {Array.from({ length: 4 }).map((_, idx) => (
            <PostSkeleton key={idx} />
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
            onClick={() => fetchFeed({ targetPage: pageParam, append: false })}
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
      {!loading && !error && posts.length === 0 && (
        <div
          className="my-6 flex flex-col items-center gap-3 rounded-2xl p-10 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <h2 className="text-[18px] font-bold text-text-strong">
            {isHome ? 'Your Home feed is quiet' : 'No posts yet'}
          </h2>
          <p className="max-w-md text-[14px] text-text-weak">
            {isHome
              ? 'Join some communities in Popular to fill your feed with fresh conversations, or start a post right now.'
              : 'Be the first to share something interesting with the community!'}
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            {isHome && (
              <>
                <Link
                  to="/explore"
                  className="shreddit-pill h-10 px-5 text-[14px] text-white"
                  style={{ backgroundColor: 'var(--brand-cta)' }}
                >
                  Explore Communities
                </Link>
                <Link
                  to="/popular"
                  className="shreddit-pill h-10 px-5 text-[14px] hover:bg-bg-hover"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    color: 'var(--text-strong)',
                  }}
                >
                  Browse Popular
                </Link>
              </>
            )}
            <Link
              to="/submit"
              onClick={(e) => {
                if (!isAuthenticated) {
                  e.preventDefault();
                  openAuthModal('login');
                }
              }}
              className="shreddit-pill h-10 px-5 text-[14px] hover:bg-bg-hover"
              style={{
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-strong)',
              }}
            >
              <Plus className="h-4 w-4" />
              Create Post
            </Link>
          </div>
        </div>
      )}

      {/* Post Feed List */}
      {!loading && !error && posts.length > 0 && (
        <div>
          {posts.map((post, idx) => (
            <PostCard
              key={post._id || post.id}
              post={post}
              variant="feed"
              viewMode={viewMode}
              showCommunity
              showJoinButton
              hideDivider={idx === posts.length - 1}
              onUpdated={handlePostUpdated}
              onDeleted={handlePostDeleted}
            />
          ))}

          <PaginationBar
            pagination={pagination}
            onPageChange={handlePageChange}
            onLoadMore={handleLoadMore}
            loadingMore={loadingMore}
          />
        </div>
      )}
    </AppShell>
  );
}
