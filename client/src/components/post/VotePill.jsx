import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowBigDown, ArrowBigUp } from 'lucide-react';
import voteApi from '../../api/voteApi.js';
import { extractApiError } from '../../api/client.js';
import { useChat } from '../../context/ChatContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../common/Toast.jsx';
import { formatScore } from '../common/formatUtils.js';

/**
 * Shreddit unified rounded-full vote pill (`32px` for posts, compact inline for comments).
 * Performs optimistic updates with rollback on error and opens AuthModal if logged out.
 */
export default function VotePill({
  targetType = 'Post',
  targetId,
  score = 0,
  userVote = 0,
  voteVersion = 0,
  size = 'md', // 'md' | 'sm'
  onVoteChange,
  disabled = false,
  className = '',
}) {
  const { isAuthenticated, openAuthModal } = useAuth();
  const { toast } = useToast();

  const { subscribeSocketEvent } = useChat();
  const [confirmed, setConfirmed] = useState({ score, userVote, voteVersion });
  const [desired, setDesired] = useState(null);
  const latest = useRef(null);
  const inFlight = useRef(false);
  const ownVersion = useRef(voteVersion);
  const saved = useRef(confirmed);
  const currentVote = desired ?? confirmed.userVote;
  const displayScore = confirmed.score + currentVote - confirmed.userVote;

  // Public score events and private vote responses can arrive in either order.
  // A newer public score must not obscure an earlier personal vote change.
  const accept = useCallback((update) => {
    const next = { ...saved.current };
    if (update.voteVersion >= next.voteVersion) {
      next.score = update.score;
      next.voteVersion = update.voteVersion;
    }
    if (update.userVote !== undefined && update.voteVersion >= ownVersion.current) {
      next.userVote = update.userVote;
      ownVersion.current = update.voteVersion;
    }
    saved.current = next;
    setConfirmed(next);
  }, []);

  useEffect(() => {
    accept({ score, userVote, voteVersion });
  }, [accept, score, userVote, voteVersion]);

  useEffect(() => subscribeSocketEvent('vote:updated', (update) => {
    if (update.targetType === targetType && update.targetId === targetId) accept(update);
  }), [accept, subscribeSocketEvent, targetId, targetType]);

  const handleVote = async (clickedValue, event) => {
    event.stopPropagation();
    event.preventDefault();
    if (disabled || !targetId) return;
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }

    const previous = latest.current ?? saved.current.userVote;
    latest.current = previous === clickedValue ? 0 : clickedValue;
    setDesired(latest.current);
    if (inFlight.current) return;

    // Serialize writes, coalescing intermediate clicks into the latest intent.
    inFlight.current = true;
    try {
      while (latest.current !== null) {
        const value = latest.current;
        try {
          const data = await voteApi.cast({ targetType, targetId, value });
          accept(data);
        } catch (err) {
          if (latest.current === value) {
            toast.error(extractApiError(err, 'Could not save your vote.'));
          }
        }
        if (latest.current === value) break;
      }
    } finally {
      latest.current = null;
      inFlight.current = false;
      setDesired(null);
      onVoteChange?.(saved.current);
    }
  };

  const isUp = currentVote === 1;
  const isDown = currentVote === -1;
  const isCompact = size === 'sm';

  if (isCompact) {
    return (
      <div
        className={`inline-flex items-center gap-0.5 rounded-full select-none ${className}`}
        style={{ height: '28px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={(e) => handleVote(1, e)}
          disabled={disabled}
          aria-busy={desired !== null}
          aria-label={isUp ? 'Remove upvote' : 'Upvote'}
          aria-pressed={isUp}
          className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-bg-hover disabled:opacity-50"
          style={{
            color: isUp ? 'var(--vote-up)' : 'var(--text-weak)',
          }}
        >
          <ArrowBigUp
            className="h-[18px] w-[18px]"
            strokeWidth={1.9}
            fill={isUp ? 'currentColor' : 'none'}
          />
        </button>

        <span
          className="min-w-[20px] px-0.5 text-center text-[12px] font-bold tabular-nums"
          style={{
            color: isUp
              ? 'var(--vote-up)'
              : isDown
                ? 'var(--vote-down)'
                : 'var(--text-strong)',
          }}
        >
          {formatScore(displayScore)}
        </span>

        <button
          type="button"
          onClick={(e) => handleVote(-1, e)}
          disabled={disabled}
          aria-busy={desired !== null}
          aria-label={isDown ? 'Remove downvote' : 'Downvote'}
          aria-pressed={isDown}
          className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-bg-hover disabled:opacity-50"
          style={{
            color: isDown ? 'var(--vote-down)' : 'var(--text-weak)',
          }}
        >
          <ArrowBigDown
            className="h-[18px] w-[18px]"
            strokeWidth={1.9}
            fill={isDown ? 'currentColor' : 'none'}
          />
        </button>
      </div>
    );
  }

  const pillBg = isUp
    ? 'var(--vote-up)'
    : isDown
      ? 'var(--vote-down)'
      : 'var(--bg-pill)';
  const pillColor = isUp || isDown ? '#FFFFFF' : 'var(--text-strong)';
  const neutralHover = isUp || isDown ? 'hover:bg-black/15' : 'hover:bg-bg-hover';

  return (
    <div
      className={`inline-flex h-8 items-center rounded-full select-none transition-colors ${className}`}
      style={{
        backgroundColor: pillBg,
        color: pillColor,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={(e) => handleVote(1, e)}
        disabled={disabled}
        aria-busy={desired !== null}
        aria-label={isUp ? 'Remove upvote' : 'Upvote'}
        aria-pressed={isUp}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${neutralHover}`}
        style={{
          color: isUp || isDown ? '#FFFFFF' : 'var(--text-strong)',
        }}
      >
        <ArrowBigUp
          className="h-[19px] w-[19px]"
          strokeWidth={1.9}
          fill={isUp ? 'currentColor' : 'none'}
        />
      </button>

      <span className="min-w-[20px] px-0.5 text-center text-[12px] font-bold tabular-nums leading-none">
        {formatScore(displayScore)}
      </span>

      <button
        type="button"
        onClick={(e) => handleVote(-1, e)}
        disabled={disabled}
        aria-busy={desired !== null}
        aria-label={isDown ? 'Remove downvote' : 'Downvote'}
        aria-pressed={isDown}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${neutralHover}`}
        style={{
          color: isUp || isDown ? '#FFFFFF' : 'var(--text-strong)',
        }}
      >
        <ArrowBigDown
          className="h-[19px] w-[19px]"
          strokeWidth={1.9}
          fill={isDown ? 'currentColor' : 'none'}
        />
      </button>
    </div>
  );
}
