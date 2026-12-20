import { useEffect, useRef, useState } from 'react';
import { ArrowBigDown, ArrowBigUp } from 'lucide-react';
import voteApi from '../../api/voteApi.js';
import { extractApiError } from '../../api/client.js';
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
  size = 'md', // 'md' | 'sm'
  onVoteChange,
  disabled = false,
  className = '',
}) {
  const { isAuthenticated, openAuthModal } = useAuth();
  const { toast } = useToast();

  const [displayScore, setDisplayScore] = useState(Number(score) || 0);
  const [currentVote, setCurrentVote] = useState(Number(userVote) || 0);
  const [pending, setPending] = useState(false);

  const requestSeqRef = useRef(0);

  // Sync when server/parent prop changes externally
  useEffect(() => {
    if (!pending) {
      setDisplayScore(Number(score) || 0);
    }
  }, [score, pending]);

  useEffect(() => {
    if (!pending) {
      setCurrentVote(Number(userVote) || 0);
    }
  }, [userVote, pending]);

  const handleVote = async (clickedValue, event) => {
    event?.stopPropagation();
    event?.preventDefault();

    if (disabled || !targetId) return;

    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }

    const prevVote = currentVote;
    const prevScore = displayScore;
    const nextVote = prevVote === clickedValue ? 0 : clickedValue;
    const delta = nextVote - prevVote;
    const optimisticScore = prevScore + delta;

    requestSeqRef.current += 1;
    const reqId = requestSeqRef.current;

    setCurrentVote(nextVote);
    setDisplayScore(optimisticScore);
    setPending(true);

    try {
      const data = await voteApi.cast({
        targetType,
        targetId,
        value: nextVote,
      });

      if (reqId === requestSeqRef.current) {
        const serverScore = Number.isFinite(Number(data?.score))
          ? Number(data.score)
          : optimisticScore;
        const serverVote = Number.isFinite(Number(data?.userVote))
          ? Number(data.userVote)
          : nextVote;

        setDisplayScore(serverScore);
        setCurrentVote(serverVote);
        onVoteChange?.({ score: serverScore, userVote: serverVote });
      }
    } catch (err) {
      if (reqId === requestSeqRef.current) {
        setCurrentVote(prevVote);
        setDisplayScore(prevScore);
        onVoteChange?.({ score: prevScore, userVote: prevVote });
      }
      toast.error(extractApiError(err, 'Could not save your vote.'));
    } finally {
      if (reqId === requestSeqRef.current) {
        setPending(false);
      }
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
