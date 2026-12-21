import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, AlertCircle, RotateCcw, MessageSquare, Search, X } from 'lucide-react';
import postApi from '../api/postApi.js';
import commentApi from '../api/commentApi.js';
import communityApi from '../api/communityApi.js';
import { extractApiError } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import { useToast } from '../components/common/Toast.jsx';
import { recordRecentPost } from '../components/common/recentHistory.js';
import PostCard from '../components/post/PostCard.jsx';
import SortBar, { COMMENT_SORT_OPTIONS } from '../components/post/SortBar.jsx';
import CommentComposer from '../components/comment/CommentComposer.jsx';
import CommentNode from '../components/comment/CommentNode.jsx';
import CommunityInfoCard from '../components/community/CommunityInfoCard.jsx';

function getEntityId(val) {
  if (!val) return '';
  if (typeof val === 'string') return val;
  return String(val._id || val.id || '');
}

function getReplies(node) {
  if (Array.isArray(node?.replies)) return node.replies;
  if (Array.isArray(node?.children)) return node.children;
  return [];
}

function insertReplyInTree(nodes, parentId, newReply) {
  const normalizedReply = {
    ...newReply,
    replies: getReplies(newReply),
  };
  return nodes.map((node) => {
    const id = getEntityId(node);
    const existingReplies = getReplies(node);
    if (id === String(parentId)) {
      return {
        ...node,
        replies: [normalizedReply, ...existingReplies],
      };
    }
    if (existingReplies.length > 0) {
      return {
        ...node,
        replies: insertReplyInTree(existingReplies, parentId, normalizedReply),
      };
    }
    return node;
  });
}

function updateCommentInTree(nodes, targetId, updatedFields) {
  return nodes.map((node) => {
    const id = getEntityId(node);
    const existingReplies = getReplies(node);
    if (id === String(targetId)) {
      return {
        ...node,
        ...updatedFields,
        replies: existingReplies,
      };
    }
    if (existingReplies.length > 0) {
      return {
        ...node,
        replies: updateCommentInTree(existingReplies, targetId, updatedFields),
      };
    }
    return node;
  });
}

function filterCommentTree(nodes, query) {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const result = [];
  for (const node of nodes) {
    const body = typeof node?.body === 'string' ? node.body.toLowerCase() : '';
    const author =
      typeof node?.author === 'object'
        ? String(node.author?.username || '').toLowerCase()
        : String(node?.author || '').toLowerCase();
    const filteredReplies = filterCommentTree(getReplies(node), q);
    if (body.includes(q) || author.includes(q) || filteredReplies.length > 0) {
      result.push({
        ...node,
        replies: filteredReplies,
      });
    }
  }
  return result;
}

/**
 * Full Shreddit post detail page with circular Back button, inline edit/AI summary,
 * CommentComposer, comment sort dropdown, recursive CommentNode tree, and CommunityInfoCard right rail.
 */
export default function PostDetailPage() {
  const { name: routeCommunityName, postId } = useParams();
  const navigate = useNavigate();
  const { isModeratorOf } = useAuth();
  const { toast } = useToast();

  const [post, setPost] = useState(null);
  const [community, setCommunity] = useState(null);
  const [loadingPost, setLoadingPost] = useState(true);
  const [postError, setPostError] = useState('');

  const [comments, setComments] = useState([]);
  const [commentSort, setCommentSort] = useState('best');
  const [commentQuery, setCommentQuery] = useState('');
  const [loadingComments, setLoadingComments] = useState(true);
  const [commentsError, setCommentsError] = useState('');

  const visibleComments = useMemo(
    () => filterCommentTree(comments, commentQuery),
    [comments, commentQuery],
  );

  const fetchPost = useCallback(async () => {
    if (!postId) return;
    setLoadingPost(true);
    setPostError('');
    try {
      const data = await postApi.getById(postId);
      const fetchedPost = data?.post || null;
      setPost(fetchedPost);
      if (fetchedPost) recordRecentPost(fetchedPost);

      const commName =
        (typeof fetchedPost?.community === 'object'
          ? fetchedPost.community?.name
          : fetchedPost?.community) || routeCommunityName;

      if (commName) {
        try {
          const commRes = await communityApi.getByName(commName);
          if (commRes?.community) setCommunity(commRes.community);
        } catch {
          if (typeof fetchedPost?.community === 'object') {
            setCommunity(fetchedPost.community);
          }
        }
      }
    } catch (err) {
      setPost(null);
      setPostError(extractApiError(err, 'Post not found.'));
    } finally {
      setLoadingPost(false);
    }
  }, [postId, routeCommunityName]);

  const fetchComments = useCallback(async () => {
    if (!postId) return;
    setLoadingComments(true);
    setCommentsError('');
    try {
      const data = await commentApi.listByPost(postId, { sort: commentSort });
      const list = Array.isArray(data?.comments)
        ? data.comments
        : Array.isArray(data?.items)
          ? data.items
          : [];
      setComments(list);
    } catch (err) {
      setComments([]);
      setCommentsError(extractApiError(err, 'Could not load comments.'));
    } finally {
      setLoadingComments(false);
    }
  }, [postId, commentSort]);

  useEffect(() => {
    fetchPost();
  }, [fetchPost]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  const activeCommunity =
    community || (typeof post?.community === 'object' ? post.community : null);
  const communityName =
    activeCommunity?.name ||
    (typeof post?.community === 'string' ? post.community : '') ||
    routeCommunityName ||
    '';
  const postAuthorId = getEntityId(post?.author);
  const isViewerMod = activeCommunity ? isModeratorOf(activeCommunity) : false;

  const handleBack = () => {
    if (window.history.length > 2) {
      navigate(-1);
    } else if (communityName) {
      navigate(`/r/${encodeURIComponent(communityName)}`);
    } else {
      navigate('/');
    }
  };

  const handleTopLevelComment = async (bodyText) => {
    const data = await commentApi.create(postId, { body: bodyText });
    const created = data?.comment;
    if (created) {
      const enriched = {
        ...created,
        isOp: Boolean(postAuthorId && getEntityId(created.author) === postAuthorId),
        isMod: Boolean(isViewerMod),
        replies: [],
      };
      setComments((prev) => [enriched, ...prev]);
      setPost((prev) =>
        prev ? { ...prev, commentCount: (Number(prev.commentCount) || 0) + 1 } : prev,
      );
      toast.success('Comment posted');
    } else {
      await fetchComments();
    }
  };

  const handleReplyCreated = (parentId, newReply) => {
    const enriched = {
      ...newReply,
      isOp: Boolean(postAuthorId && getEntityId(newReply.author) === postAuthorId),
      isMod: Boolean(isViewerMod),
      replies: [],
    };
    setComments((prev) => insertReplyInTree(prev, parentId, enriched));
    setPost((prev) =>
      prev ? { ...prev, commentCount: (Number(prev.commentCount) || 0) + 1 } : prev,
    );
  };

  const handleCommentUpdated = (commentId, updated) => {
    setComments((prev) => updateCommentInTree(prev, commentId, updated));
  };

  const handleCommentRemoved = (commentId, stub) => {
    setComments((prev) => updateCommentInTree(prev, commentId, stub));
  };

  const handlePostDeleted = () => {
    if (communityName) navigate(`/r/${encodeURIComponent(communityName)}`, { replace: true });
    else navigate('/', { replace: true });
  };

  if (!loadingPost && postError) {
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
          <h1 className="text-[20px] font-bold text-text-strong">Post not found</h1>
          <p className="text-[14px] text-text-weak">{postError}</p>
          <Link
            to="/"
            className="mt-2 shreddit-pill h-10 px-5 text-[14px] text-white"
            style={{ backgroundColor: 'var(--brand-cta)' }}
          >
            Back to Home
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      rightRail={activeCommunity ? <CommunityInfoCard community={activeCommunity} /> : null}
    >
      {/* Top Circular Back Button Row */}
      <div className="mb-2 flex items-center gap-2.5">
        <button
          type="button"
          onClick={handleBack}
          aria-label="Go back"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-bg-hover"
          style={{
            backgroundColor: 'var(--bg-pill)',
            color: 'var(--text-strong)',
          }}
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={2.2} />
        </button>

        {communityName && (
          <Link
            to={`/r/${encodeURIComponent(communityName)}`}
            className="text-[13px] font-bold text-text-strong hover:underline truncate"
          >
            r/{communityName}
          </Link>
        )}
      </div>

      {/* Loading Post Skeleton */}
      {loadingPost && (
        <div className="space-y-4 py-4" aria-busy="true">
          <div className="shreddit-shimmer h-4 w-48 rounded-full" />
          <div className="shreddit-shimmer h-7 w-4/5 rounded-full" />
          <div className="shreddit-shimmer h-40 w-full rounded-2xl" />
          <div className="flex gap-2">
            <div className="shreddit-shimmer h-8 w-24 rounded-full" />
            <div className="shreddit-shimmer h-8 w-20 rounded-full" />
          </div>
        </div>
      )}

      {/* Full Post Card (includes inline edit, moderation, VotePill, Share, and collapsible AiSummaryBox) */}
      {!loadingPost && post && (
        <>
          <PostCard
            post={{
              ...post,
              community: activeCommunity || post.community,
            }}
            variant="detail"
            showCommunity
            showJoinButton={false}
            isModerator={isViewerMod}
            defaultShowSummary={Boolean(post.aiSummary)}
            onUpdated={(next) => setPost(next)}
            onDeleted={handlePostDeleted}
          />

          {/* Top-level Comment Composer */}
          <section id="comments" className="mt-5">
            <CommentComposer
              onSubmit={handleTopLevelComment}
              placeholder="Join the conversation"
              submitLabel="Comment"
            />

            {/* Comment Sort & Search Bar (matches live Shreddit) */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <SortBar
                  value={commentSort}
                  onChange={(nextSort) => setCommentSort(nextSort)}
                  options={COMMENT_SORT_OPTIONS}
                  label="Sort by:"
                  showDivider={false}
                />

                <div
                  className="flex h-9 w-[180px] sm:w-[210px] items-center gap-1.5 rounded-full px-3 transition-colors border border-transparent focus-within:border-link-blue"
                  style={{ backgroundColor: 'var(--bg-pill)' }}
                >
                  <Search className="h-3.5 w-3.5 shrink-0 text-text-weak" />
                  <input
                    type="text"
                    value={commentQuery}
                    onChange={(e) => setCommentQuery(e.target.value)}
                    placeholder="Search Comments"
                    aria-label="Search comments"
                    className="h-full min-w-0 flex-1 bg-transparent text-[12px] text-text-strong placeholder:text-text-weak focus:outline-none"
                  />
                  {commentQuery && (
                    <button
                      type="button"
                      onClick={() => setCommentQuery('')}
                      aria-label="Clear comment search"
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-text-weak hover:text-text-strong"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              <span className="text-[12px] text-text-weak tabular-nums">
                {Number(post.commentCount) || 0}{' '}
                {(Number(post.commentCount) || 0) === 1 ? 'comment' : 'comments'}
              </span>
            </div>

            <div className="shreddit-card-divider mt-1" />

            {/* Loading Comments */}
            {loadingComments && (
              <div className="mt-4 space-y-4" aria-busy="true">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="flex gap-3">
                    <div className="shreddit-shimmer h-8 w-8 rounded-full shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="shreddit-shimmer h-3 w-32 rounded-full" />
                      <div className="shreddit-shimmer h-3.5 w-3/4 rounded-full" />
                      <div className="shreddit-shimmer h-3.5 w-1/2 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Comments Error */}
            {!loadingComments && commentsError && (
              <div
                role="alert"
                className="mt-4 flex flex-col items-center gap-2 rounded-2xl p-6 text-center"
                style={{
                  backgroundColor: 'var(--bg-weak)',
                  border: '1px solid var(--border-weak)',
                }}
              >
                <p className="text-[13px] text-text-strong">{commentsError}</p>
                <button
                  type="button"
                  onClick={fetchComments}
                  className="shreddit-pill h-8 px-4 text-[12px] hover:bg-bg-hover"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    color: 'var(--text-strong)',
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry
                </button>
              </div>
            )}

            {/* Empty Comments */}
            {!loadingComments && !commentsError && comments.length === 0 && (
              <div className="mt-8 flex flex-col items-center gap-2 py-8 text-center">
                <MessageSquare className="h-8 w-8 text-text-weak opacity-60" />
                <p className="text-[15px] font-semibold text-text-strong">
                  Be the first to comment
                </p>
                <p className="text-[13px] text-text-weak">
                  Nobody&apos;s responded to this post yet. Add your thoughts above!
                </p>
              </div>
            )}

            {/* No Search Matches */}
            {!loadingComments &&
              !commentsError &&
              comments.length > 0 &&
              commentQuery.trim() &&
              visibleComments.length === 0 && (
                <div className="mt-6 flex flex-col items-center gap-2 py-6 text-center">
                  <p className="text-[14px] font-semibold text-text-strong">
                    No comments match &ldquo;{commentQuery.trim()}&rdquo;
                  </p>
                  <button
                    type="button"
                    onClick={() => setCommentQuery('')}
                    className="shreddit-pill h-8 px-3.5 text-[12px] hover:bg-bg-hover"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      color: 'var(--text-strong)',
                    }}
                  >
                    Clear search
                  </button>
                </div>
              )}

            {/* Recursive Nested Comment Tree */}
            {!loadingComments && !commentsError && visibleComments.length > 0 && (
              <div className="pb-12">
                {visibleComments.map((comment) => (
                  <CommentNode
                    key={getEntityId(comment)}
                    comment={comment}
                    postId={postId}
                    postAuthorId={postAuthorId}
                    community={activeCommunity || communityName}
                    isModerator={isViewerMod}
                    depth={0}
                    onReplyCreated={handleReplyCreated}
                    onCommentUpdated={handleCommentUpdated}
                    onCommentRemoved={handleCommentRemoved}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </AppShell>
  );
}
