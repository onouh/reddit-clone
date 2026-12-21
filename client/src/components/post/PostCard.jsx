import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  MessageSquare,
  Share2,
  MoreHorizontal,
  Sparkles,
  Pencil,
  Trash2,
  ShieldAlert,
  Loader2,
  Bookmark,
  Flag,
  ExternalLink,
  Link2,
} from 'lucide-react';
import postApi from '../../api/postApi.js';
import { extractApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Avatar from '../common/Avatar.jsx';
import Markdown from '../common/Markdown.jsx';
import Modal from '../common/Modal.jsx';
import { useToast } from '../common/Toast.jsx';
import { formatRelativeTime, formatScore, mediaUrl } from '../common/formatUtils.js';
import ReportModal from '../community/ReportModal.jsx';
import VotePill from './VotePill.jsx';
import AiSummaryBox, { AiSummaryTrigger } from './AiSummaryBox.jsx';

const MAX_TITLE_LENGTH = 300;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,6}$/;

function isSafeHttpUrl(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (!str) return null;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed;
  } catch {
    return null;
  }
}

function getSafeFlairColor(color) {
  const c = String(color || '').trim();
  return HEX_COLOR_RE.test(c) ? c : '';
}

function getEntityId(val) {
  if (!val) return '';
  if (typeof val === 'string') return val;
  return String(val._id || val.id || '');
}

function getCommunityName(post) {
  if (!post?.community) return post?.communityName || '';
  if (typeof post.community === 'string') return post.community;
  return post.community.name || post?.communityName || '';
}

function getAuthorUsername(post) {
  if (!post?.author) return '';
  if (typeof post.author === 'string') return post.author;
  return post.author.username || '';
}

async function copyTextToClipboard(text) {
  if (navigator?.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

/**
 * Shreddit PostCard component used in Feeds, Community pages, User profiles, Search, and PostDetail.
 */
export default function PostCard({
  post,
  variant = 'feed', // 'feed' | 'detail'
  viewMode = 'card', // 'card' | 'compact'
  showCommunity = true,
  showJoinButton = true,
  isModerator: isModeratorProp,
  onUpdated,
  onDeleted,
  defaultShowSummary = false,
  defaultEditing = false,
  hideDivider = false,
}) {
  const navigate = useNavigate();
  const {
    user,
    isAuthenticated,
    isJoined,
    isModeratorOf,
    isSaved,
    toggleJoinedCommunity,
    toggleSavedPost,
    openAuthModal,
  } = useAuth();
  const { toast } = useToast();

  const [localPost, setLocalPost] = useState(post);
  const [menuOpen, setMenuOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(Boolean(defaultShowSummary));
  const [reportOpen, setReportOpen] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [editing, setEditing] = useState(Boolean(defaultEditing));
  const [editTitle, setEditTitle] = useState(post?.title || '');
  const [editBody, setEditBody] = useState(post?.body || '');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [joining, setJoining] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null); // 'delete' | 'remove' | null
  const [actionBusy, setActionBusy] = useState(false);
  const [imgError, setImgError] = useState(false);

  const menuRef = useRef(null);

  useEffect(() => {
    setLocalPost(post);
    setEditTitle(post?.title || '');
    setEditBody(post?.body || '');
    setImgError(false);
  }, [post]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const currentPost = localPost || post;
  const postId = getEntityId(currentPost);
  const communityName = getCommunityName(currentPost);
  const communityObj = typeof currentPost?.community === 'object' ? currentPost.community : null;
  const authorObj = typeof currentPost?.author === 'object' ? currentPost.author : null;
  const authorUsername = getAuthorUsername(currentPost);
  const authorId = getEntityId(currentPost?.author);
  const currentUserId = getEntityId(user);

  const isDetail = variant === 'detail';
  const isCompact = !isDetail && viewMode === 'compact';
  const isRemoved = currentPost?.status === 'removed';
  const isAuthor = Boolean(
    isAuthenticated &&
      ((currentUserId && authorId && currentUserId === authorId) ||
        (user?.username &&
          authorUsername &&
          user.username.toLowerCase() === authorUsername.toLowerCase())),
  );
  const isMod = useMemo(() => {
    if (typeof isModeratorProp === 'boolean') return isModeratorProp;
    if (!isAuthenticated) return false;
    return isModeratorOf(communityObj || communityName);
  }, [isModeratorProp, isAuthenticated, isModeratorOf, communityObj, communityName]);

  const joined = communityName ? isJoined(communityName) : false;
  const saved = Boolean(isSaved(postId) || currentPost?.isSaved);
  const resolvedImageUrl = mediaUrl(currentPost?.imageFileId || currentPost?.imageUrl);
  const parsedLinkUrl = currentPost?.type === 'link' ? isSafeHttpUrl(currentPost?.linkUrl) : null;
  const flairText = currentPost?.flair?.text ? String(currentPost.flair.text).trim() : '';
  const flairColor = getSafeFlairColor(currentPost?.flair?.color);
  const hasCachedSummary = Boolean(
    currentPost?.aiSummary &&
      (!currentPost?.editedAt ||
        !currentPost?.aiSummaryGeneratedAt ||
        new Date(currentPost.aiSummaryGeneratedAt).getTime() >=
          new Date(currentPost.editedAt).getTime()),
  );
  const handleToggleSummary = () => {
    if (!summaryOpen && !hasCachedSummary && !isAuthenticated) {
      openAuthModal('login');
      return;
    }
    setSummaryOpen((prev) => !prev);
  };
  const postPath = communityName
    ? `/r/${encodeURIComponent(communityName)}/posts/${encodeURIComponent(postId)}`
    : null;

  if (!currentPost || !postId) return null;

  const handleCardNavigate = () => {
    if (isDetail || editing || !postPath) return;
    navigate(postPath);
  };

  const handleJoinToggle = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!communityName || joining) return;
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    setJoining(true);
    try {
      const res = await toggleJoinedCommunity(communityName, communityObj);
      if (res?.requiresAuth) return;
      toast.success(res?.joined ? `Joined r/${communityName}` : `Left r/${communityName}`);
    } catch (err) {
      toast.error(extractApiError(err, 'Could not update membership.'));
    } finally {
      setJoining(false);
    }
  };

  const handleShare = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!postPath) {
      toast.error('Post link is unavailable.');
      return;
    }
    try {
      const absoluteUrl = `${window.location.origin}${postPath}`;
      await copyTextToClipboard(absoluteUrl);
      toast.success('Link copied!');
    } catch {
      toast.error('Could not copy link.');
    }
  };

  const handleVoteChange = ({ score, userVote, voteVersion }) => {
    const next = { ...currentPost, score, userVote, voteVersion };
    setLocalPost(next);
    onUpdated?.(next);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      setEditError('Title is required.');
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setEditError(`Title must be ${MAX_TITLE_LENGTH} characters or fewer.`);
      return;
    }
    setSavingEdit(true);
    setEditError('');
    try {
      const payload = { title: trimmedTitle };
      if (currentPost.type !== 'image' || editBody.trim() !== (currentPost.body || '').trim()) {
        payload.body = editBody;
      }
      const data = await postApi.update(postId, payload);
      const updated = data?.post
        ? { ...currentPost, ...data.post, aiSummary: null, aiSummaryGeneratedAt: null }
        : {
            ...currentPost,
            title: trimmedTitle,
            body: editBody,
            editedAt: new Date().toISOString(),
            aiSummary: null,
            aiSummaryGeneratedAt: null,
          };
      setLocalPost(updated);
      setEditing(false);
      onUpdated?.(updated);
      toast.success('Post updated');
    } catch (err) {
      setEditError(extractApiError(err, 'Could not update post.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction || actionBusy) return;
    setActionBusy(true);
    try {
      if (confirmAction === 'delete') {
        await postApi.removeByAuthor(postId);
        toast.success('Post deleted');
        setConfirmAction(null);
        onDeleted?.(postId);
      } else if (confirmAction === 'remove') {
        const data = await postApi.removeAsMod(postId);
        const updated = data?.post
          ? { ...currentPost, ...data.post }
          : { ...currentPost, status: 'removed', removedBy: user };
        setLocalPost(updated);
        setConfirmAction(null);
        onUpdated?.(updated);
        toast.success('Post removed by moderator');
      }
    } catch (err) {
      toast.error(
        extractApiError(
          err,
          confirmAction === 'delete' ? 'Could not delete post.' : 'Could not remove post.',
        ),
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleSummaryLoaded = ({ tab, summary, generatedAt, provider }) => {
    const updated =
      tab === 'thread'
        ? {
            ...currentPost,
            aiThreadSummary: summary,
            aiThreadSummaryGeneratedAt: generatedAt,
            aiThreadSummaryProvider: provider,
          }
        : {
            ...currentPost,
            aiSummary: summary,
            aiSummaryGeneratedAt: generatedAt,
            aiSummaryProvider: provider,
          };
    setLocalPost(updated);
    onUpdated?.(updated);
  };

  const handleToggleSave = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (savingBookmark) return;
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    setSavingBookmark(true);
    try {
      const res = await toggleSavedPost(postId);
      if (res?.requiresAuth) return;
      const nextSaved = Boolean(res?.isSaved);
      setLocalPost((prev) => (prev ? { ...prev, isSaved: nextSaved } : prev));
      toast.success(nextSaved ? 'Post saved' : 'Removed from saved');
    } catch (err) {
      toast.error(extractApiError(err, 'Could not update saved state.'));
    } finally {
      setSavingBookmark(false);
    }
  };

  const commentCount = Number(currentPost.commentCount) || 0;

  return (
    <>
      <article
        onClick={handleCardNavigate}
        className={`relative transition-colors ${
          isDetail
            ? 'py-2'
            : `${isCompact ? 'rounded-xl px-3 py-2.5' : 'rounded-2xl px-3 py-3 sm:px-4'} ${postPath ? 'cursor-pointer' : ''} hover:bg-bg-weak ${
                hideDivider ? '' : 'my-0.5'
              }`
        }`}
      >
        {/* Top Metadata Row */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px]">
            {showCommunity && communityName && (
              <>
                <Link
                  to={`/r/${encodeURIComponent(communityName)}`}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1.5 font-bold text-text-strong hover:underline"
                >
                  <Avatar
                    fileId={communityObj?.iconFileId}
                    name={communityName}
                    size={24}
                    kind="community"
                  />
                  <span>r/{communityName}</span>
                </Link>
                <span className="text-text-weak" aria-hidden="true">
                  •
                </span>
              </>
            )}

            {authorUsername && !isRemoved && (
              <>
                {!showCommunity && (
                  <Avatar
                    fileId={authorObj?.avatarFileId}
                    name={authorUsername}
                    size={24}
                    kind="user"
                    className="mr-0.5"
                  />
                )}
                <Link
                  to={`/u/${encodeURIComponent(authorUsername)}`}
                  onClick={(e) => e.stopPropagation()}
                  className={`hover:underline ${
                    showCommunity ? 'text-text-weak' : 'font-semibold text-text-strong'
                  }`}
                >
                  u/{authorUsername}
                </Link>
                <span className="text-text-weak" aria-hidden="true">
                  •
                </span>
              </>
            )}

            <time
              dateTime={currentPost.createdAt || undefined}
              className="text-text-weak"
            >
              {formatRelativeTime(currentPost.createdAt)}
            </time>

            {currentPost.editedAt && !isRemoved && (
              <span className="text-text-weak italic">(edited)</span>
            )}
          </div>

          <div
            className="flex shrink-0 items-center gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {showCommunity && showJoinButton && communityName && !isDetail && (
              <button
                type="button"
                onClick={handleJoinToggle}
                disabled={joining}
                className="inline-flex h-6 items-center justify-center rounded-full px-3 text-[12px] font-semibold transition-colors disabled:opacity-60"
                style={{
                  backgroundColor: joined ? 'var(--bg-pill)' : 'var(--btn-primary-bg)',
                  color: joined ? 'var(--text-strong)' : 'var(--btn-primary-text)',
                }}
              >
                {joined ? 'Joined' : 'Join'}
              </button>
            )}

            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Post options"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="shreddit-icon-btn h-8 w-8 text-text-strong"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-9 z-30 min-w-[180px] overflow-hidden rounded-xl py-1.5"
                  style={{
                    backgroundColor: 'var(--bg-modal)',
                    border: '1px solid var(--border-default)',
                    boxShadow: 'var(--shadow-popover)',
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      if (!hasCachedSummary && !isAuthenticated) {
                        openAuthModal('login');
                        return;
                      }
                      setSummaryOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-medium text-text-default transition-colors hover:bg-bg-hover"
                  >
                    <Sparkles className="h-4 w-4 text-link-blue" />
                    <span>Summarize with AI</span>
                  </button>

                  {isAuthor && !isRemoved && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setEditTitle(currentPost.title || '');
                        setEditBody(currentPost.body || '');
                        setEditError('');
                        setEditing(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-medium text-text-default transition-colors hover:bg-bg-hover"
                    >
                      <Pencil className="h-4 w-4 text-text-weak" />
                      <span>Edit post</span>
                    </button>
                  )}

                  {isAuthor && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setConfirmAction('delete');
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-medium transition-colors hover:bg-bg-hover"
                      style={{ color: 'var(--danger)' }}
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Delete post</span>
                    </button>
                  )}

                  {isMod && !isRemoved && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setConfirmAction('remove');
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-medium transition-colors hover:bg-bg-hover"
                      style={{ color: 'var(--mod-green)' }}
                    >
                      <ShieldAlert className="h-4 w-4" />
                      <span>Remove (Mod)</span>
                    </button>
                  )}

                  {!isRemoved && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        if (!isAuthenticated) {
                          openAuthModal('login');
                          return;
                        }
                        setReportOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-medium text-text-default transition-colors hover:bg-bg-hover"
                    >
                      <Flag className="h-4 w-4 text-text-weak" />
                      <span>Report</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Removed by Moderator Indicator */}
        {isRemoved && (
          <div
            className="mt-2 flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger)',
            }}
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>[Removed by moderator]</span>
          </div>
        )}

        {/* Inline Edit Mode */}
        {editing ? (
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="mt-2.5 space-y-3 rounded-2xl p-3"
            style={{
              backgroundColor: 'var(--bg-weak)',
              border: '1px solid var(--border-default)',
            }}
          >
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor={`edit-title-${postId}`}
                  className="text-[12px] font-semibold text-text-weak"
                >
                  Title
                </label>
                <span className="text-[11px] text-text-weak tabular-nums">
                  {editTitle.length}/{MAX_TITLE_LENGTH}
                </span>
              </div>
              <input
                id={`edit-title-${postId}`}
                type="text"
                value={editTitle}
                maxLength={MAX_TITLE_LENGTH}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-[15px] font-semibold text-text-strong focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  border: '1px solid var(--border-default)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor={`edit-body-${postId}`}
                className="mb-1 block text-[12px] font-semibold text-text-weak"
              >
                Body
              </label>
              <textarea
                id={`edit-body-${postId}`}
                rows={isDetail ? 6 : 4}
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                placeholder="Write your post content..."
                className="w-full resize-y rounded-xl px-3 py-2 text-[14px] leading-relaxed text-text-default focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  border: '1px solid var(--border-default)',
                }}
              />
            </div>

            {editError && (
              <p className="text-[12px] font-medium" style={{ color: 'var(--danger)' }}>
                {editError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setEditError('');
                  setEditTitle(currentPost.title || '');
                  setEditBody(currentPost.body || '');
                }}
                disabled={savingEdit}
                className="shreddit-pill h-8 px-4 text-[12px] hover:bg-bg-hover"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  color: 'var(--text-strong)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="shreddit-pill h-8 px-4 text-[12px] text-white transition-colors disabled:opacity-60"
                style={{ backgroundColor: 'var(--brand-cta)' }}
              >
                {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save changes
              </button>
            </div>
          </form>
        ) : (
          <>
            {isCompact ? (
              <div className="mt-1.5 flex items-start gap-3">
                {/* Compact left thumbnail / type icon */}
                {!isRemoved && resolvedImageUrl && !imgError ? (
                  <div
                    className="h-[60px] w-[80px] shrink-0 overflow-hidden rounded-lg"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      border: '1px solid var(--border-weak)',
                    }}
                  >
                    <img
                      src={resolvedImageUrl}
                      alt={currentPost.title || 'Post thumbnail'}
                      onError={() => setImgError(true)}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </div>
                ) : !isRemoved && parsedLinkUrl ? (
                  <a
                    href={parsedLinkUrl.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="flex h-[60px] w-[80px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg text-link-blue transition-colors hover:bg-bg-hover"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      border: '1px solid var(--border-weak)',
                    }}
                    title={parsedLinkUrl.href}
                  >
                    <Link2 className="h-4 w-4" />
                    <span className="max-w-[70px] truncate text-[10px] text-text-weak">
                      {parsedLinkUrl.hostname.replace(/^www\./, '')}
                    </span>
                  </a>
                ) : null}

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {flairText && (
                      <span
                        className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: flairColor || 'var(--bg-pill)',
                          color: flairColor ? '#FFFFFF' : 'var(--text-strong)',
                        }}
                      >
                        {flairText}
                      </span>
                    )}
                    <h2 className="text-[15px] font-semibold leading-snug text-text-strong break-words">
                      {postPath ? (
                        <Link
                          to={postPath}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline decoration-1 underline-offset-2"
                        >
                          {currentPost.title}
                        </Link>
                      ) : (
                        currentPost.title
                      )}
                    </h2>
                  </div>
                  {!isRemoved && parsedLinkUrl && (
                    <a
                      href={parsedLinkUrl.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-link-blue hover:underline"
                    >
                      <span>{parsedLinkUrl.hostname}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* Flair Pill */}
                {flairText && (
                  <div className="mt-2">
                    <span
                      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: flairColor || 'var(--bg-pill)',
                        color: flairColor ? '#FFFFFF' : 'var(--text-strong)',
                      }}
                    >
                      {flairText}
                    </span>
                  </div>
                )}

                {/* Post Title */}
                {isDetail ? (
                  <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-bold leading-snug text-text-strong break-words">
                    {currentPost.title}
                  </h1>
                ) : (
                  <h2 className="mt-1.5 text-[18px] font-bold leading-[24px] text-text-strong break-words">
                    {postPath ? (
                      <Link
                        to={postPath}
                        onClick={(e) => e.stopPropagation()}
                        className="hover:underline decoration-1 underline-offset-2"
                      >
                        {currentPost.title}
                      </Link>
                    ) : (
                      currentPost.title
                    )}
                  </h2>
                )}

                {/* Validated Link Preview Box */}
                {!isRemoved && parsedLinkUrl && (
                  <a
                    href={parsedLinkUrl.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="mt-2.5 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 transition-colors hover:bg-bg-hover"
                    style={{
                      backgroundColor: 'var(--bg-weak)',
                      border: '1px solid var(--border-default)',
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: 'var(--bg-pill)',
                          color: 'var(--link-blue)',
                        }}
                      >
                        <Link2 className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-link-blue truncate">
                          {parsedLinkUrl.hostname}
                        </div>
                        <div className="text-[12px] text-text-weak truncate">
                          {parsedLinkUrl.href}
                        </div>
                      </div>
                    </div>
                    <ExternalLink className="h-4 w-4 shrink-0 text-text-weak" />
                  </a>
                )}

                {/* Markdown Body text */}
                {!isRemoved && currentPost.body && (
                  <div
                    className={`mt-2 ${isDetail ? '' : 'max-h-[124px] overflow-hidden relative'}`}
                  >
                    <Markdown content={currentPost.body} compact={!isDetail} />
                  </div>
                )}

                {/* Image media w/ Shreddit subtle ambient blurred backdrop */}
                {!isRemoved && resolvedImageUrl && !imgError && (
                  <div
                    className="relative mt-3 flex items-center justify-center overflow-hidden rounded-2xl"
                    style={{
                      backgroundColor: 'var(--bg-weak)',
                      border: '1px solid var(--border-weak)',
                    }}
                  >
                    <img
                      src={resolvedImageUrl}
                      alt=""
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-25 blur-2xl"
                    />
                    <img
                      src={resolvedImageUrl}
                      alt={currentPost.title || 'Post image'}
                      onError={() => setImgError(true)}
                      loading={isDetail ? 'eager' : 'lazy'}
                      className={`relative z-10 w-full object-contain ${
                        isDetail ? 'max-h-[720px]' : 'max-h-[540px]'
                      }`}
                    />
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* Action Pill Bar */}
        <div
          className={`${isCompact ? 'mt-2' : 'mt-3'} flex flex-wrap items-center gap-2 sm:gap-3`}
          onClick={(e) => e.stopPropagation()}
        >
          <VotePill
            targetType="Post"
            targetId={postId}
            voteVersion={currentPost.voteVersion}
            score={currentPost.score}
            userVote={currentPost.userVote}
            size="md"
            disabled={isRemoved}
            onVoteChange={handleVoteChange}
          />

          {postPath ? (
            <Link
              to={`${postPath}#comments`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-colors hover:bg-bg-hover"
              style={{
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-strong)',
              }}
              aria-label={`${commentCount} comments`}
            >
              <MessageSquare className="h-4 w-4" strokeWidth={1.9} />
              <span className="tabular-nums">{formatScore(commentCount)}</span>
            </Link>
          ) : (
            <span
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-strong)',
              }}
              aria-label={`${commentCount} comments`}
            >
              <MessageSquare className="h-4 w-4" strokeWidth={1.9} />
              <span className="tabular-nums">{formatScore(commentCount)}</span>
            </span>
          )}

          {!isRemoved && (
            <AiSummaryTrigger
              onClick={handleToggleSummary}
              active={summaryOpen}
            />
          )}

          <button
            type="button"
            onClick={handleToggleSave}
            disabled={savingBookmark}
            aria-pressed={saved}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-colors hover:bg-bg-hover disabled:opacity-60"
            style={{
              backgroundColor: saved ? 'var(--bg-selected)' : 'var(--bg-pill)',
              color: saved ? 'var(--brand-orange)' : 'var(--text-strong)',
            }}
          >
            <Bookmark
              className="h-4 w-4"
              strokeWidth={1.9}
              fill={saved ? 'currentColor' : 'none'}
            />
            <span>{saved ? 'Saved' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-colors hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            <Share2 className="h-4 w-4" strokeWidth={1.9} />
            <span>Share</span>
          </button>
        </div>

        {/* Collapsible AI Summary Card */}
        {!isRemoved && summaryOpen && (
          <div className="mt-3" onClick={(e) => e.stopPropagation()}>
            <AiSummaryBox
              postId={postId}
              initialSummary={currentPost.aiSummary}
              initialGeneratedAt={currentPost.aiSummaryGeneratedAt}
              initialProvider={currentPost.aiSummaryProvider}
              initialThreadSummary={currentPost.aiThreadSummary}
              initialThreadGeneratedAt={currentPost.aiThreadSummaryGeneratedAt}
              initialThreadProvider={currentPost.aiThreadSummaryProvider}
              editedAt={currentPost.editedAt}
              open={summaryOpen}
              onOpenChange={setSummaryOpen}
              onSummaryLoaded={handleSummaryLoaded}
              showTrigger={false}
            />
          </div>
        )}
      </article>

      {!isDetail && !hideDivider && <div className="shreddit-card-divider mx-3 sm:mx-4" />}

      {/* Delete / Moderator Removal Confirmation Modal */}
      <Modal
        open={Boolean(confirmAction)}
        onClose={() => !actionBusy && setConfirmAction(null)}
        title={confirmAction === 'delete' ? 'Delete post?' : 'Remove post as moderator?'}
        maxWidth="420px"
      >
        <p className="text-[14px] leading-relaxed text-text-default">
          {confirmAction === 'delete'
            ? 'This will permanently delete your post and its comments. This action cannot be undone.'
            : 'This post will be marked as [Removed by moderator] and hidden from community members.'}
        </p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmAction(null)}
            disabled={actionBusy}
            className="shreddit-pill h-9 px-4 text-[13px] hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmAction}
            disabled={actionBusy}
            className="shreddit-pill h-9 px-4 text-[13px] text-white disabled:opacity-60"
            style={{
              backgroundColor:
                confirmAction === 'delete' ? 'var(--brand-cta)' : 'var(--mod-green)',
            }}
          >
            {actionBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirmAction === 'delete' ? 'Delete' : 'Remove'}
          </button>
        </div>
      </Modal>

      {/* Report Post Modal */}
      <ReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        targetType="Post"
        targetId={postId}
        communityName={communityName}
      />
    </>
  );
}
