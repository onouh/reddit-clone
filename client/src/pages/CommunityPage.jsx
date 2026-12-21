import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Plus, AlertCircle, RotateCcw, Shield } from 'lucide-react';
import communityApi from '../api/communityApi.js';
import postApi from '../api/postApi.js';
import { extractApiError } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import Avatar from '../components/common/Avatar.jsx';
import { useToast } from '../components/common/Toast.jsx';
import { getDeterministicColor, mediaUrl } from '../components/common/formatUtils.js';
import {
  getSavedViewMode,
  recordRecentCommunity,
  setSavedViewMode,
} from '../components/common/recentHistory.js';
import PostCard from '../components/post/PostCard.jsx';
import SortBar, { FEED_SORT_OPTIONS } from '../components/post/SortBar.jsx';
import PaginationBar from '../components/post/PaginationBar.jsx';
import CommunityInfoCard from '../components/community/CommunityInfoCard.jsx';

const PAGE_LIMIT = 10;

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
 * Shreddit community page with 192px rounded banner, 88x88 overlapping circular icon
 * lifted -36px with 4px --bg-page cutout ring, 32px bold r/name, Create Post outline pill,
 * Join/Joined pill, SortBar, PostCard list, PaginationBar, and CommunityInfoCard right rail.
 */
export default function CommunityPage() {
  const { name } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAuthenticated, isJoined, isModeratorOf, toggleJoinedCommunity, openAuthModal } =
    useAuth();
  const { toast } = useToast();

  const sortParam = searchParams.get('sort') || 'hot';
  const sort = ['hot', 'new', 'top'].includes(sortParam) ? sortParam : 'hot';
  const pageParam = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

  const [community, setCommunity] = useState(null);
  const [loadingCommunity, setLoadingCommunity] = useState(true);
  const [communityError, setCommunityError] = useState('');
  const [bannerError, setBannerError] = useState(false);

  const [posts, setPosts] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [postsError, setPostsError] = useState('');
  const [joining, setJoining] = useState(false);
  const [viewMode, setViewMode] = useState(() => getSavedViewMode());

  const handleViewModeChange = (nextMode) => {
    setViewMode(nextMode);
    setSavedViewMode(nextMode);
  };

  const fetchCommunity = useCallback(async () => {
    if (!name) return;
    setLoadingCommunity(true);
    setCommunityError('');
    setBannerError(false);
    try {
      const data = await communityApi.getByName(name);
      const loaded = data?.community || null;
      setCommunity(loaded);
      if (loaded) recordRecentCommunity(loaded);
    } catch (err) {
      setCommunity(null);
      setCommunityError(extractApiError(err, 'Community not found.'));
    } finally {
      setLoadingCommunity(false);
    }
  }, [name]);

  const fetchPosts = useCallback(
    async ({ targetPage = 1, append = false } = {}) => {
      if (!name) return;
      if (append) setLoadingMore(true);
      else setLoadingPosts(true);
      setPostsError('');
      try {
        const data = await postApi.getCommunityPosts(name, {
          sort,
          page: targetPage,
          limit: PAGE_LIMIT,
        });
        const items = Array.isArray(data?.items) ? data.items : [];
        setPosts((prev) => (append ? mergeUniquePosts(prev, items) : items));
        setPagination(data?.pagination || null);
      } catch (err) {
        if (!append) setPosts([]);
        setPostsError(extractApiError(err, 'Could not load community posts.'));
      } finally {
        setLoadingPosts(false);
        setLoadingMore(false);
      }
    },
    [name, sort],
  );

  useEffect(() => {
    fetchCommunity();
  }, [fetchCommunity]);

  useEffect(() => {
    fetchPosts({ targetPage: pageParam, append: false });
  }, [fetchPosts, pageParam]);

  const displayName = community?.name || name || '';
  const joined = community ? (isAuthenticated ? isJoined(community.name) : false) : false;
  const isViewerMod = community ? isModeratorOf(community) : false;
  const bannerUrl = mediaUrl(community?.bannerFileId);
  const fallbackAccent = getDeterministicColor(displayName);

  const handleJoinToggle = async () => {
    if (!community || joining) return;
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    setJoining(true);
    try {
      const res = await toggleJoinedCommunity(community.name, community);
      if (res?.requiresAuth) return;
      setCommunity((prev) => {
        if (!prev) return prev;
        const nextCount = Number.isFinite(Number(res?.memberCount))
          ? Number(res.memberCount)
          : Math.max(0, (Number(prev.memberCount) || 0) + (res?.joined ? 1 : -1));
        return {
          ...prev,
          isMember: Boolean(res?.joined),
          memberCount: nextCount,
        };
      });
      toast.success(
        res?.joined ? `Joined r/${community.name}` : `Left r/${community.name}`,
      );
    } catch (err) {
      toast.error(extractApiError(err, 'Could not update membership.'));
    } finally {
      setJoining(false);
    }
  };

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

  const handlePostUpdated = (updatedPost) => {
    const id = String(updatedPost?._id || updatedPost?.id || '');
    if (!id) return;
    setPosts((prev) =>
      prev.map((item) => (String(item._id || item.id) === id ? updatedPost : item)),
    );
  };

  const handlePostDeleted = (deletedId) => {
    setPosts((prev) => prev.filter((item) => String(item._id || item.id) !== String(deletedId)));
  };

  if (!loadingCommunity && communityError) {
    return (
      <AppShell>
        <div
          className="my-8 flex flex-col items-center gap-3 rounded-2xl p-10 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <AlertCircle className="h-10 w-10" style={{ color: 'var(--danger)' }} />
          <h1 className="text-[20px] font-bold text-text-strong">r/{name} not found</h1>
          <p className="text-[14px] text-text-weak">{communityError}</p>
          <Link
            to="/popular"
            className="mt-2 shreddit-pill h-10 px-5 text-[14px] text-white"
            style={{ backgroundColor: 'var(--brand-cta)' }}
          >
            Browse Popular
          </Link>
        </div>
      </AppShell>
    );
  }

  const communityTopHeader = (
    <header className="mb-1">
      <div
        className="h-[128px] sm:h-[144px] w-full overflow-hidden rounded-xl"
        style={{
          backgroundColor: 'var(--bg-pill)',
          backgroundImage:
            !bannerUrl || bannerError
              ? `linear-gradient(135deg, ${fallbackAccent}33 0%, var(--bg-pill) 70%)`
              : undefined,
        }}
      >
        {loadingCommunity ? (
          <div className="shreddit-shimmer h-full w-full" />
        ) : bannerUrl && !bannerError ? (
          <img
            src={bannerUrl}
            alt={`r/${displayName} banner`}
            onError={() => setBannerError(true)}
            className="h-full w-full object-cover"
          />
        ) : null}
      </div>

      <div className="flex flex-col gap-3 px-2 sm:flex-row sm:items-end sm:justify-between sm:px-4">
        <div className="flex items-end gap-4 min-w-0">
          {/* 88x88 circular icon lifted -36px with 4px --bg-page cutout ring */}
          <div
            className="relative -mt-[36px] shrink-0 rounded-full"
            style={{
              border: '4px solid var(--bg-page)',
              backgroundColor: 'var(--bg-page)',
            }}
          >
            {loadingCommunity ? (
              <div className="shreddit-shimmer h-[88px] w-[88px] rounded-full" />
            ) : (
              <Avatar
                fileId={community?.iconFileId}
                name={displayName}
                size={88}
                kind="community"
              />
            )}
          </div>

          <div className="min-w-0 pb-1">
            {loadingCommunity ? (
              <div className="shreddit-shimmer h-8 w-44 rounded-full" />
            ) : (
              <h1 className="text-[26px] sm:text-[32px] font-bold leading-tight text-text-strong truncate">
                r/{displayName}
              </h1>
            )}
          </div>
        </div>

        {!loadingCommunity && community && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 pb-1">
            {isViewerMod && (
              <Link
                to={`/r/${encodeURIComponent(community.name)}/mod`}
                className="shreddit-pill h-9 px-4 text-[13px] transition-colors hover:bg-bg-hover"
                style={{
                  backgroundColor: 'transparent',
                  color: 'var(--mod-green)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <Shield className="h-4 w-4" strokeWidth={2.2} />
                Mod Tools
              </Link>
            )}

            <Link
              to={`/r/${encodeURIComponent(community.name)}/submit`}
              onClick={(e) => {
                if (!isAuthenticated) {
                  e.preventDefault();
                  openAuthModal('login');
                }
              }}
              className="shreddit-pill h-[38px] px-4 text-[13px] transition-colors hover:bg-bg-hover"
              style={{
                backgroundColor: 'transparent',
                color: 'var(--text-strong)',
                border: '1px solid var(--border-default)',
              }}
            >
              <Plus className="h-4 w-4" strokeWidth={2.2} />
              Create Post
            </Link>

            <button
              type="button"
              onClick={handleJoinToggle}
              disabled={joining}
              className="shreddit-pill h-10 px-5 text-[13px] transition-colors disabled:opacity-60"
              style={{
                backgroundColor: joined ? 'var(--bg-pill)' : 'var(--btn-primary-bg)',
                color: joined ? 'var(--text-strong)' : 'var(--btn-primary-text)',
              }}
            >
              {joined ? 'Joined' : 'Join'}
            </button>
          </div>
        )}
      </div>
    </header>
  );

  return (
    <AppShell
      topHeader={communityTopHeader}
      rightRail={community ? <CommunityInfoCard community={community} /> : null}
    >
      {/* Mobile Community Description */}
      {community && (
        <div className="mb-4 lg:hidden">
          <CommunityInfoCard community={community} />
        </div>
      )}

      {/* Sort Dropdown */}
      <SortBar
        value={sort}
        onChange={handleSortChange}
        options={FEED_SORT_OPTIONS}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        className="mb-2 px-1"
      />

      {/* Posts Feed */}
      {loadingPosts && (
        <div className="space-y-3 py-4" aria-busy="true">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="space-y-2.5 rounded-2xl p-4 border-b border-border-weak">
              <div className="shreddit-shimmer h-3 w-36 rounded-full" />
              <div className="shreddit-shimmer h-5 w-2/3 rounded-full" />
              <div className="shreddit-shimmer h-3.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      )}

      {!loadingPosts && postsError && (
        <div
          role="alert"
          className="my-6 flex flex-col items-center gap-3 rounded-2xl p-8 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <p className="text-[14px] text-text-strong">{postsError}</p>
          <button
            type="button"
            onClick={() => fetchPosts({ targetPage: pageParam, append: false })}
            className="shreddit-pill h-9 px-4 text-[13px] hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            <RotateCcw className="h-4 w-4" />
            Retry
          </button>
        </div>
      )}

      {!loadingPosts && !postsError && posts.length === 0 && (
        <div
          className="my-6 flex flex-col items-center gap-3 rounded-2xl p-10 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <h2 className="text-[18px] font-bold text-text-strong">
            No posts in r/{displayName} yet
          </h2>
          <p className="text-[14px] text-text-weak">
            Kick off the conversation by sharing the first post!
          </p>
          <Link
            to={`/r/${encodeURIComponent(displayName)}/submit`}
            onClick={(e) => {
              if (!isAuthenticated) {
                e.preventDefault();
                openAuthModal('login');
              }
            }}
            className="mt-1 shreddit-pill h-10 px-5 text-[14px] text-white"
            style={{ backgroundColor: 'var(--brand-cta)' }}
          >
            <Plus className="h-4 w-4" />
            Create Post
          </Link>
        </div>
      )}

      {!loadingPosts && !postsError && posts.length > 0 && (
        <div>
          {posts.map((post, idx) => (
            <PostCard
              key={post._id || post.id}
              post={post}
              variant="feed"
              viewMode={viewMode}
              showCommunity={false}
              showJoinButton={false}
              isModerator={isViewerMod}
              hideDivider={idx === posts.length - 1}
              onUpdated={handlePostUpdated}
              onDeleted={handlePostDeleted}
            />
          ))}

          <PaginationBar
            pagination={pagination}
            onPageChange={handlePageChange}
            onLoadMore={(nextPage) => fetchPosts({ targetPage: nextPage, append: true })}
            loadingMore={loadingMore}
          />
        </div>
      )}
    </AppShell>
  );
}
