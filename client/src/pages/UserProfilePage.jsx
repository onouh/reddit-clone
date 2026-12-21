import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowBigUp,
  Bookmark,
  ExternalLink,
  Loader2,
  MessageSquare,
  Pencil,
  UserX,
} from 'lucide-react';
import AppShell from '../components/layout/AppShell.jsx';
import Avatar from '../components/common/Avatar.jsx';
import PostCard from '../components/post/PostCard.jsx';
import PaginationBar from '../components/post/PaginationBar.jsx';
import ProfileSidebarCard from '../components/user/ProfileSidebarCard.jsx';
import EditProfileModal from '../components/user/EditProfileModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import userApi from '../api/userApi.js';
import { extractApiError } from '../api/client.js';
import { formatRelativeTime, formatScore } from '../components/common/formatUtils.js';

const BASE_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'posts', label: 'Posts' },
  { id: 'comments', label: 'Comments' },
];

const SAVED_TAB = { id: 'saved', label: 'Saved' };

const PAGE_LIMIT = 10;

function getEntityId(entity) {
  return String(entity?._id || entity?.id || '');
}

function CommentHistoryCard({ comment }) {
  const post = comment?.post && typeof comment.post === 'object' ? comment.post : null;
  const communityName =
    post?.community && typeof post.community === 'object' ? post.community.name : '';
  const communityIcon =
    post?.community && typeof post.community === 'object'
      ? post.community.iconFileId
      : null;
  const postId = post ? getEntityId(post) : '';
  const postRemoved = post?.status === 'removed';
  const postTitle = postRemoved ? '[Removed post]' : post?.title || 'View post';
  const postLink =
    communityName && postId
      ? `/r/${encodeURIComponent(communityName)}/posts/${encodeURIComponent(postId)}`
      : null;

  const content = (
    <article
      className="py-3.5 px-4 transition-colors hover:bg-bg-weak rounded-2xl"
      style={{ borderBottom: '1px solid var(--border-weak)' }}
    >
      {/* Context header: community + post title */}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-text-weak">
        {communityName && (
          <Link
            to={`/r/${encodeURIComponent(communityName)}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1.5 font-semibold text-text-strong hover:underline"
          >
            <Avatar
              fileId={communityIcon}
              name={communityName}
              size={18}
              kind="community"
            />
            <span>r/{communityName}</span>
          </Link>
        )}
        {communityName && <span aria-hidden="true">•</span>}
        {postLink ? (
          <Link
            to={postLink}
            className="min-w-0 truncate font-medium text-text-default hover:underline"
          >
            {postTitle}
          </Link>
        ) : (
          <span className="truncate font-medium text-text-weak">{postTitle}</span>
        )}
      </div>

      {/* Author action line */}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-text-weak">
        <span className="font-semibold text-text-strong">
          u/{comment?.author?.username || 'user'}
        </span>
        <span>commented</span>
        <span aria-hidden="true">•</span>
        <span>{formatRelativeTime(comment?.createdAt)}</span>
        {comment?.editedAt && <span className="italic">(edited)</span>}
      </div>

      {/* Comment body */}
      <p className="mt-2 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-text-default">
        {comment?.body || ''}
      </p>

      {/* Score & thread link */}
      <div className="mt-2.5 flex items-center gap-3 text-[12px] font-semibold text-text-weak">
        <span className="inline-flex items-center gap-1">
          <ArrowBigUp
            className="h-4 w-4"
            style={
              comment?.userVote === 1
                ? { color: 'var(--vote-up)', fill: 'var(--vote-up)' }
                : undefined
            }
          />
          <span className="tabular-nums">{formatScore(comment?.score || 0)}</span>
        </span>
        {postLink && (
          <Link
            to={postLink}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 hover:bg-bg-pill text-text-weak hover:text-text-strong transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>View thread</span>
          </Link>
        )}
      </div>
    </article>
  );

  return content;
}

export function UserProfilePage() {
  const { username } = useParams();
  const { user: currentUser, refreshUser } = useAuth();

  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState('');

  const [activeTab, setActiveTab] = useState('overview');
  const [sort, setSort] = useState('new');
  const [page, setPage] = useState(1);

  const [posts, setPosts] = useState([]);
  const [postsPagination, setPostsPagination] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentsPagination, setCommentsPagination] = useState(null);
  const [savedPosts, setSavedPosts] = useState([]);
  const [savedPagination, setSavedPagination] = useState(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState('');

  const [editOpen, setEditOpen] = useState(false);

  const isOwnProfile = Boolean(
    currentUser &&
      profile &&
      String(currentUser.username || '').toLowerCase() ===
        String(profile.username || '').toLowerCase(),
  );

  const visibleTabs = isOwnProfile ? [...BASE_TABS, SAVED_TAB] : BASE_TABS;

  // Reset pagination/tab when navigating to a different user
  useEffect(() => {
    setActiveTab('overview');
    setPage(1);
    setSort('new');
  }, [username]);

  const loadProfile = useCallback(async () => {
    if (!username) return;
    setProfileLoading(true);
    setProfileError('');
    try {
      const data = await userApi.getProfile(username);
      setProfile(data?.user || null);
    } catch (err) {
      setProfile(null);
      setProfileError(extractApiError(err, 'User profile could not be loaded.'));
    } finally {
      setProfileLoading(false);
    }
  }, [username]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const loadTabContent = useCallback(async () => {
    if (!username || !profile) return;
    setFeedLoading(true);
    setFeedError('');
    try {
      if (activeTab === 'saved' && isOwnProfile) {
        const data = await userApi.getSavedPosts({
          page,
          limit: PAGE_LIMIT,
        });
        setSavedPosts(Array.isArray(data?.items) ? data.items : []);
        setSavedPagination(data?.pagination || null);
      } else if (activeTab === 'posts') {
        const data = await userApi.getUserPosts(username, {
          page,
          limit: PAGE_LIMIT,
          sort,
        });
        setPosts(Array.isArray(data?.items) ? data.items : []);
        setPostsPagination(data?.pagination || null);
      } else if (activeTab === 'comments') {
        const data = await userApi.getUserComments(username, {
          page,
          limit: PAGE_LIMIT,
          sort,
        });
        setComments(Array.isArray(data?.items) ? data.items : []);
        setCommentsPagination(data?.pagination || null);
      } else {
        // Overview fetches both latest posts and latest comments and interleaves chronologically
        const [postsRes, commentsRes] = await Promise.all([
          userApi.getUserPosts(username, { page, limit: PAGE_LIMIT, sort }),
          userApi.getUserComments(username, { page, limit: PAGE_LIMIT, sort }),
        ]);
        setPosts(Array.isArray(postsRes?.items) ? postsRes.items : []);
        setPostsPagination(postsRes?.pagination || null);
        setComments(Array.isArray(commentsRes?.items) ? commentsRes.items : []);
        setCommentsPagination(commentsRes?.pagination || null);
      }
    } catch (err) {
      setFeedError(extractApiError(err, 'Failed to load activity.'));
    } finally {
      setFeedLoading(false);
    }
  }, [username, profile, isOwnProfile, activeTab, page, sort]);

  useEffect(() => {
    loadTabContent();
  }, [loadTabContent]);

  const handleTabChange = (nextTab) => {
    setActiveTab(nextTab);
    setPage(1);
  };

  const handleSortChange = (nextSort) => {
    setSort(nextSort);
    setPage(1);
  };

  const handlePageChange = (nextPage) => {
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleProfileUpdated = async (updatedUser) => {
    if (updatedUser) {
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              displayName: updatedUser.displayName ?? prev.displayName,
              bio: updatedUser.bio ?? prev.bio,
              avatarFileId: updatedUser.avatarFileId ?? prev.avatarFileId,
            }
          : prev,
      );
    }
    await refreshUser();
    loadProfile();
  };

  const handlePostUpdated = (updatedPost) => {
    if (!updatedPost) return;
    const targetId = getEntityId(updatedPost);
    setPosts((prev) =>
      prev.map((p) => (getEntityId(p) === targetId ? { ...p, ...updatedPost } : p)),
    );
    setSavedPosts((prev) =>
      prev.map((p) => (getEntityId(p) === targetId ? { ...p, ...updatedPost } : p)),
    );
  };

  const handlePostDeleted = (deletedPostId) => {
    const targetId = String(deletedPostId || '');
    setPosts((prev) => prev.filter((p) => getEntityId(p) !== targetId));
    setSavedPosts((prev) => prev.filter((p) => getEntityId(p) !== targetId));
    setProfile((prev) =>
      prev ? { ...prev, postCount: Math.max(0, (prev.postCount || 0) - 1) } : prev,
    );
  };

  // Build combined overview items sorted by active sort
  const overviewItems = (() => {
    const merged = [
      ...posts.map((item) => ({ kind: 'post', data: item })),
      ...comments.map((item) => ({ kind: 'comment', data: item })),
    ];
    if (sort === 'top') {
      merged.sort((a, b) => (Number(b.data?.score) || 0) - (Number(a.data?.score) || 0));
    } else {
      merged.sort(
        (a, b) =>
          new Date(b.data?.createdAt || 0).getTime() -
          new Date(a.data?.createdAt || 0).getTime(),
      );
    }
    return merged;
  })();

  const overviewPagination = (() => {
    if (!postsPagination && !commentsPagination) return null;
    const maxPages = Math.max(
      postsPagination?.totalPages || 1,
      commentsPagination?.totalPages || 1,
    );
    const totalItems =
      (Number(postsPagination?.totalItems) || 0) +
      (Number(commentsPagination?.totalItems) || 0);
    return {
      page,
      totalPages: maxPages,
      totalItems,
      hasPrevPage: page > 1,
      hasNextPage: page < maxPages,
    };
  })();

  const rightRailNode = profile ? (
    <ProfileSidebarCard
      profile={profile}
      isOwnProfile={isOwnProfile}
      onEditProfile={() => setEditOpen(true)}
    />
  ) : null;

  if (profileLoading) {
    return (
      <AppShell>
        <div className="flex flex-col gap-4 py-4">
          <div className="flex items-center gap-4">
            <div className="shreddit-shimmer h-16 w-16 rounded-full" />
            <div className="flex flex-col gap-2">
              <div className="shreddit-shimmer h-6 w-48 rounded-lg" />
              <div className="shreddit-shimmer h-4 w-32 rounded-lg" />
            </div>
          </div>
          <div className="shreddit-shimmer h-10 w-72 rounded-full" />
          <div className="shreddit-shimmer h-36 w-full rounded-2xl" />
          <div className="shreddit-shimmer h-36 w-full rounded-2xl" />
        </div>
      </AppShell>
    );
  }

  if (profileError || !profile) {
    return (
      <AppShell>
        <div
          className="my-6 flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <UserX className="h-12 w-12 text-text-weak" strokeWidth={1.6} />
          <h1 className="mt-3 text-[20px] font-bold text-text-strong">
            Sorry, nobody on Reddit goes by that name.
          </h1>
          <p className="mt-1.5 max-w-[420px] text-[14px] text-text-weak">
            {profileError || 'The account may have been deleted or the username is incorrect.'}
          </p>
          <Link
            to="/"
            className="shreddit-pill mt-5 h-10 px-5 text-[14px]"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }}
          >
            Go home
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell rightRail={rightRailNode}>
      {/* Profile header */}
      <div className="flex flex-col gap-4 pb-3">
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <Avatar
              fileId={profile.avatarFileId}
              name={profile.displayName || profile.username}
              size={64}
              kind="user"
            />
            {isOwnProfile && (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                aria-label="Change avatar"
                title="Edit profile"
                className="absolute -bottom-0.5 -right-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border transition-colors hover:bg-bg-hover"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-strong)',
                }}
              >
                <Pencil className="h-3 w-3" strokeWidth={2.2} />
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[24px] font-bold leading-tight text-text-strong">
              {profile.displayName || profile.username}
            </h1>
            <p className="mt-0.5 truncate text-[14px] font-medium text-text-weak">
              u/{profile.username}
            </p>
          </div>
        </div>

        {/* Mobile/tablet sidebar card (RightRail hides below lg) */}
        <div className="lg:hidden">
          <ProfileSidebarCard
            profile={profile}
            isOwnProfile={isOwnProfile}
            onEditProfile={() => setEditOpen(true)}
          />
        </div>

        {/* 40px pill tabs + sort selector */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 pb-3"
          style={{ borderBottom: '1px solid var(--border-weak)' }}
        >
          <div role="tablist" aria-label="Profile sections" className="flex flex-wrap items-center gap-2">
            {visibleTabs.map((tab) => {
              const selected = activeTab === tab.id;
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
                  {tab.id === 'saved' && <Bookmark className="h-3.5 w-3.5" />}
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab !== 'saved' && (
            <div className="flex items-center gap-1.5">
              {['new', 'top'].map((sortKey) => {
                const active = sort === sortKey;
                return (
                  <button
                    key={sortKey}
                    type="button"
                    onClick={() => handleSortChange(sortKey)}
                    className="shreddit-pill h-8 px-3 text-[12px] capitalize"
                    style={{
                      backgroundColor: active ? 'var(--bg-pill)' : 'transparent',
                      color: active ? 'var(--text-strong)' : 'var(--text-weak)',
                    }}
                  >
                    {sortKey}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Tab content */}
      {feedLoading ? (
        <div className="flex items-center justify-center py-12 text-text-weak">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : feedError ? (
        <div
          role="alert"
          className="my-4 rounded-2xl px-4 py-6 text-center text-[14px]"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger)',
          }}
        >
          {feedError}
        </div>
      ) : activeTab === 'saved' ? (
        savedPosts.length === 0 ? (
          <div className="py-12 text-center">
            <Bookmark className="mx-auto h-9 w-9 text-text-weak" strokeWidth={1.6} />
            <p className="mt-2.5 text-[16px] font-bold text-text-strong">
              No saved posts yet
            </p>
            <p className="mt-1 text-[13px] text-text-weak">
              Click Save on any post to bookmark it here for later. Only you can see this tab.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-col">
              {savedPosts.map((post) => (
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
              pagination={savedPagination}
              onPageChange={handlePageChange}
              disabled={feedLoading}
            />
          </>
        )
      ) : activeTab === 'posts' ? (
        posts.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-[16px] font-bold text-text-strong">
              u/{profile.username} hasn&apos;t posted yet
            </p>
            <p className="mt-1 text-[13px] text-text-weak">
              When they publish posts, they&apos;ll appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-col">
              {posts.map((post) => (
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
              pagination={postsPagination}
              onPageChange={handlePageChange}
              disabled={feedLoading}
            />
          </>
        )
      ) : activeTab === 'comments' ? (
        comments.length === 0 ? (
          <div className="py-12 text-center">
            <MessageSquare className="mx-auto h-9 w-9 text-text-weak" strokeWidth={1.6} />
            <p className="mt-2.5 text-[16px] font-bold text-text-strong">
              u/{profile.username} hasn&apos;t commented yet
            </p>
            <p className="mt-1 text-[13px] text-text-weak">
              Their discussion replies will show up here.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-col">
              {comments.map((comment) => (
                <CommentHistoryCard key={getEntityId(comment)} comment={comment} />
              ))}
            </div>
            <PaginationBar
              pagination={commentsPagination}
              onPageChange={handlePageChange}
              disabled={feedLoading}
            />
          </>
        )
      ) : overviewItems.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[16px] font-bold text-text-strong">
            No activity yet
          </p>
          <p className="mt-1 text-[13px] text-text-weak">
            u/{profile.username} hasn&apos;t posted or commented yet.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col">
            {overviewItems.map((entry) =>
              entry.kind === 'post' ? (
                <PostCard
                  key={`post-${getEntityId(entry.data)}`}
                  post={entry.data}
                  showCommunity
                  showJoinButton
                  onUpdated={handlePostUpdated}
                  onDeleted={handlePostDeleted}
                />
              ) : (
                <CommentHistoryCard
                  key={`comment-${getEntityId(entry.data)}`}
                  comment={entry.data}
                />
              ),
            )}
          </div>
          <PaginationBar
            pagination={overviewPagination}
            onPageChange={handlePageChange}
            disabled={feedLoading}
          />
        </>
      )}

      {/* Edit Profile modal */}
      {isOwnProfile && (
        <EditProfileModal
          open={editOpen}
          onClose={() => setEditOpen(false)}
          user={profile}
          onUpdated={handleProfileUpdated}
        />
      )}
    </AppShell>
  );
}

export default UserProfilePage;
