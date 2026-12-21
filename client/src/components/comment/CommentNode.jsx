import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MessageSquare,
  Pencil,
  Trash2,
  Shield,
  ShieldAlert,
  PlusCircle,
  MinusCircle,
  Loader2,
  Flag,
} from 'lucide-react';
import commentApi from '../../api/commentApi.js';
import { extractApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Avatar from '../common/Avatar.jsx';
import Markdown from '../common/Markdown.jsx';
import Modal from '../common/Modal.jsx';
import { useToast } from '../common/Toast.jsx';
import { formatRelativeTime } from '../common/formatUtils.js';
import ReportModal from '../community/ReportModal.jsx';
import VotePill from '../post/VotePill.jsx';
import CommentComposer from './CommentComposer.jsx';

function getEntityId(val) {
  if (!val) return '';
  if (typeof val === 'string') return val;
  return String(val._id || val.id || '');
}

function countDescendants(node) {
  const children = Array.isArray(node?.replies)
    ? node.replies
    : Array.isArray(node?.children)
      ? node.children
      : [];
  let total = children.length;
  for (const child of children) {
    total += countDescendants(child);
  }
  return total;
}

/**
 * Recursive 32px-per-level Shreddit comment node with clickable vertical .threadline,
 * (+)/(-) collapse toggle, OP/MOD badges, inline reply/edit/delete/mod-remove,
 * and preserved [deleted]/[removed by moderator] stubs keeping nested threads intact.
 */
export default function CommentNode({
  comment,
  postId,
  postAuthorId,
  community,
  isModerator: isViewerModProp,
  depth = 0,
  onReplyCreated,
  onCommentUpdated,
  onCommentRemoved,
}) {
  const { user, isAuthenticated, isModeratorOf, openAuthModal } = useAuth();
  const { toast } = useToast();

  const [collapsed, setCollapsed] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState(comment?.body || '');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [confirmAction, setConfirmAction] = useState(null); // 'delete' | 'remove' | null
  const [actionBusy, setActionBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [localVoteScore, setLocalVoteScore] = useState({
    voteVersion: comment?.voteVersion || 0,
    score: Number(comment?.score) || 0,
    userVote: Number(comment?.userVote) || 0,
  });

  useEffect(() => {
    setLocalVoteScore({
      voteVersion: comment?.voteVersion || 0,
      score: Number(comment?.score) || 0,
      userVote: Number(comment?.userVote) || 0,
    });
  }, [comment?.score, comment?.userVote, comment?.voteVersion]);

  if (!comment) return null;

  const commentId = getEntityId(comment);
  const status = comment.status || 'active';
  const isDeleted = status === 'deleted';
  const isRemoved = status === 'removed';
  const isStub = isDeleted || isRemoved;

  const authorObj = typeof comment.author === 'object' ? comment.author : null;
  const authorUsername = isStub
    ? ''
    : authorObj?.username || (typeof comment.author === 'string' ? comment.author : '');
  const authorId = isStub ? '' : getEntityId(comment.author);
  const currentUserId = getEntityId(user);

  const isOwnComment = Boolean(
    !isStub &&
      isAuthenticated &&
      ((currentUserId && authorId && currentUserId === authorId) ||
        (user?.username &&
          authorUsername &&
          user.username.toLowerCase() === authorUsername.toLowerCase())),
  );

  const isViewerMod =
    typeof isViewerModProp === 'boolean'
      ? isViewerModProp
      : isAuthenticated && isModeratorOf(community);

  const isOp = Boolean(
    !isStub &&
      (comment.isOp || (postAuthorId && authorId && String(postAuthorId) === String(authorId))),
  );

  const isAuthorMod = Boolean(!isStub && comment.isMod);
  const children = Array.isArray(comment.replies)
    ? comment.replies
    : Array.isArray(comment.children)
      ? comment.children
      : [];
  const totalReplies = countDescendants(comment);

  const handleReplySubmit = async (bodyText) => {
    const data = await commentApi.create(postId, {
      body: bodyText,
      parentCommentId: commentId,
    });
    const newComment = data?.comment;
    if (newComment) {
      onReplyCreated?.(commentId, newComment);
    }
    setReplyOpen(false);
    setCollapsed(false);
    toast.success('Reply posted');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    const trimmed = editBody.trim();
    if (!trimmed) {
      setEditError('Comment cannot be empty.');
      return;
    }
    setSavingEdit(true);
    setEditError('');
    try {
      const data = await commentApi.update(commentId, { body: trimmed });
      const updated = data?.comment || {
        ...comment,
        body: trimmed,
        editedAt: new Date().toISOString(),
      };
      onCommentUpdated?.(commentId, updated);
      setEditing(false);
      toast.success('Comment updated');
    } catch (err) {
      setEditError(extractApiError(err, 'Could not update comment.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction || actionBusy) return;
    setActionBusy(true);
    try {
      if (confirmAction === 'delete') {
        const data = await commentApi.deleteByAuthor(commentId);
        const stub = data?.comment || {
          ...comment,
          status: 'deleted',
          body: '[deleted]',
          author: null,
        };
        onCommentRemoved?.(commentId, stub, 'deleted');
        toast.success('Comment deleted');
      } else if (confirmAction === 'remove') {
        const data = await commentApi.removeAsMod(commentId);
        const stub = data?.comment || {
          ...comment,
          status: 'removed',
          body: '[removed by moderator]',
          author: null,
        };
        onCommentRemoved?.(commentId, stub, 'removed');
        toast.success('Comment removed by moderator');
      }
      setConfirmAction(null);
    } catch (err) {
      toast.error(
        extractApiError(
          err,
          confirmAction === 'delete' ? 'Could not delete comment.' : 'Could not remove comment.',
        ),
      );
    } finally {
      setActionBusy(false);
    }
  };

  // Collapsed single 40px row hiding entire subtree
  if (collapsed) {
    return (
      <div className={depth > 0 ? 'mt-1.5' : 'mt-3'}>
        <div
          onClick={() => setCollapsed(false)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setCollapsed(false);
            }
          }}
          className="flex h-10 cursor-pointer items-center gap-2 rounded-full px-2 transition-colors hover:bg-bg-weak"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed(false);
            }}
            aria-label="Expand comment thread"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-text-weak hover:text-text-strong"
          >
            <PlusCircle className="h-4 w-4" />
          </button>

          {isStub ? (
            <span className="h-6 w-6 shrink-0 rounded-full bg-bg-pill" />
          ) : (
            <Avatar fileId={authorObj?.avatarFileId} name={authorUsername} size={24} kind="user" />
          )}

          <span className="text-[12px] font-bold text-text-weak truncate">
            {isDeleted
              ? '[deleted]'
              : isRemoved
                ? '[removed by moderator]'
                : `u/${authorUsername}`}
          </span>

          <span className="text-[12px] text-text-weak">•</span>
          <span className="text-[12px] text-text-weak truncate">
            {formatRelativeTime(comment.createdAt)}
          </span>

          {totalReplies > 0 && (
            <span
              className="ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-weak)',
              }}
            >
              +{totalReplies} {totalReplies === 1 ? 'reply' : 'replies'}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={depth > 0 ? 'mt-2' : 'mt-4'}>
      <div className="flex">
        {/* Left 32px Column: Avatar + clickable vertical threadline */}
        <div className="flex w-8 shrink-0 flex-col items-center">
          {isStub ? (
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-text-weak select-none"
              style={{ backgroundColor: 'var(--bg-pill)' }}
              aria-hidden="true"
            >
              {isRemoved ? <ShieldAlert className="h-3.5 w-3.5" /> : '—'}
            </div>
          ) : (
            <Link
              to={`/u/${encodeURIComponent(authorUsername)}`}
              className="shrink-0 rounded-full"
              aria-label={`View u/${authorUsername}`}
            >
              <Avatar
                fileId={authorObj?.avatarFileId}
                name={authorUsername}
                size={32}
                kind="user"
              />
            </Link>
          )}

          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse comment thread"
            title="Collapse thread"
            className="threadline mt-1 flex-1 min-h-[20px] w-8"
          />
        </div>

        {/* Right Content Column */}
        <div className="min-w-0 flex-1 pl-2">
          {/* Header Metadata */}
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-h-[24px] leading-none">
            {isStub ? (
              <span className="text-[12px] font-semibold italic text-text-weak">
                {isRemoved ? '[removed by moderator]' : '[deleted]'}
              </span>
            ) : (
              <Link
                to={`/u/${encodeURIComponent(authorUsername)}`}
                className="text-[12px] font-bold text-text-strong hover:underline"
              >
                u/{authorUsername}
              </Link>
            )}

            {isOp && (
              <span
                className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                style={{
                  color: 'var(--op-blue)',
                  backgroundColor: 'var(--bg-pill)',
                }}
              >
                OP
              </span>
            )}

            {isAuthorMod && (
              <span
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                style={{
                  color: 'var(--mod-green)',
                  backgroundColor: 'var(--bg-pill)',
                }}
              >
                <Shield className="h-3 w-3" strokeWidth={2.4} />
                MOD
              </span>
            )}

            <span className="text-[12px] text-text-weak" aria-hidden="true">
              •
            </span>
            <time
              dateTime={comment.createdAt || undefined}
              className="text-[12px] text-text-weak"
            >
              {formatRelativeTime(comment.createdAt)}
            </time>

            {comment.editedAt && !isStub && (
              <span className="text-[11px] italic text-text-weak">(edited)</span>
            )}
          </div>

          {/* Comment Body or Inline Edit */}
          {editing ? (
            <form onSubmit={handleSaveEdit} className="mt-2 space-y-2">
              <textarea
                rows={3}
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                disabled={savingEdit}
                className="w-full resize-y rounded-xl px-3 py-2 text-[14px] leading-relaxed text-text-default focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-weak)',
                  border: '1px solid var(--border-default)',
                }}
              />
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
                    setEditBody(comment.body || '');
                  }}
                  disabled={savingEdit}
                  className="shreddit-pill h-7 px-3 text-[12px] hover:bg-bg-hover"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    color: 'var(--text-strong)',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit || !editBody.trim()}
                  className="shreddit-pill h-7 px-3.5 text-[12px] text-white disabled:opacity-50"
                  style={{ backgroundColor: 'var(--brand-cta)' }}
                >
                  {savingEdit && <Loader2 className="h-3 w-3 animate-spin" />}
                  Save
                </button>
              </div>
            </form>
          ) : isStub ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-[21px] italic text-text-weak">
              {isDeleted ? '[deleted]' : '[removed by moderator]'}
            </p>
          ) : (
            <div className="mt-1">
              <Markdown content={comment.body} compact />
            </div>
          )}

          {/* Action Bar */}
          {!editing && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {!isStub && (
                <VotePill
                  targetType="Comment"
                  targetId={commentId}
                  voteVersion={localVoteScore.voteVersion}
                  score={localVoteScore.score}
                  userVote={localVoteScore.userVote}
                  size="sm"
                  onVoteChange={(next) => setLocalVoteScore(next)}
                />
              )}

              {!isStub && (
                <button
                  type="button"
                  onClick={() => {
                    if (!isAuthenticated) {
                      openAuthModal('login');
                      return;
                    }
                    setReplyOpen((prev) => !prev);
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold text-text-weak transition-colors hover:bg-bg-hover hover:text-text-strong"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Reply</span>
                </button>
              )}

              {isOwnComment && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditBody(comment.body || '');
                      setEditError('');
                      setEditing(true);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold text-text-weak transition-colors hover:bg-bg-hover hover:text-text-strong"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction('delete')}
                    className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold text-text-weak transition-colors hover:bg-bg-hover hover:text-[var(--danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </>
              )}

              {isViewerMod && !isStub && (
                <button
                  type="button"
                  onClick={() => setConfirmAction('remove')}
                  className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold transition-colors hover:bg-bg-hover"
                  style={{ color: 'var(--mod-green)' }}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>Remove (Mod)</span>
                </button>
              )}

              {!isStub && !isOwnComment && (
                <button
                  type="button"
                  onClick={() => {
                    if (!isAuthenticated) {
                      openAuthModal('login');
                      return;
                    }
                    setReportOpen(true);
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold text-text-weak transition-colors hover:bg-bg-hover hover:text-text-strong"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>Report</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="Collapse thread"
                title="Collapse thread"
                className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[12px] font-semibold text-text-weak transition-colors hover:bg-bg-hover hover:text-text-strong"
              >
                <MinusCircle className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Inline Reply Composer */}
          {replyOpen && (
            <div className="mt-2">
              <CommentComposer
                onSubmit={handleReplySubmit}
                onCancel={() => setReplyOpen(false)}
                placeholder={`Reply to u/${authorUsername}`}
                submitLabel="Reply"
                defaultExpanded
                autoFocus
                minRows={2}
              />
            </div>
          )}

          {/* Recursive Child Threads */}
          {children.length > 0 && (
            <div className="relative mt-1">
              {children.map((child) => (
                <div key={getEntityId(child)} className="relative">
                  <span
                    aria-hidden="true"
                    className="threadline-elbow absolute -left-[24px] top-0"
                  />
                  <CommentNode
                    comment={child}
                    postId={postId}
                    postAuthorId={postAuthorId}
                    community={community}
                    isModerator={isViewerMod}
                    depth={depth + 1}
                    onReplyCreated={onReplyCreated}
                    onCommentUpdated={onCommentUpdated}
                    onCommentRemoved={onCommentRemoved}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Delete / Remove Confirmation Modal */}
      <Modal
        open={Boolean(confirmAction)}
        onClose={() => !actionBusy && setConfirmAction(null)}
        title={confirmAction === 'delete' ? 'Delete comment?' : 'Remove comment as moderator?'}
        maxWidth="400px"
      >
        <p className="text-[14px] leading-relaxed text-text-default">
          {confirmAction === 'delete'
            ? 'Your comment text will be replaced with [deleted]. Nested replies will remain visible.'
            : 'This comment text will be replaced with [removed by moderator]. Nested replies will remain visible.'}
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

      {/* Report Comment Modal */}
      <ReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        targetType="Comment"
        targetId={commentId}
        communityName={typeof community === 'object' ? community?.name || '' : community || ''}
      />
    </div>
  );
}
