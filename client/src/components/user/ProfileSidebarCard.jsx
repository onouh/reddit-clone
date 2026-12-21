import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Cake, MessageCircle, Pencil, Share2, ShieldCheck, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useChat } from '../../context/ChatContext.jsx';
import { useToast } from '../common/Toast.jsx';
import { extractApiError } from '../../api/client.js';
import { formatFullDate, formatScore } from '../common/formatUtils.js';

/**
 * Right-rail profile card (316px inside RightRail) displaying karma breakdown,
 * contributions count, cake day, moderated communities, and Edit/Chat CTA.
 */
export function ProfileSidebarCard({ profile, isOwnProfile = false, onEditProfile }) {
  const { isAuthenticated, openAuthModal } = useAuth();
  const { openChatWithUser } = useChat();
  const { toast } = useToast();
  const [startingChat, setStartingChat] = useState(false);

  if (!profile) return null;

  const postKarma = Number(profile.postKarma) || 0;
  const commentKarma = Number(profile.commentKarma) || 0;
  const totalKarma = Number.isFinite(Number(profile.karma))
    ? Number(profile.karma)
    : postKarma + commentKarma;
  const postCount = Number(profile.postCount) || 0;
  const commentCount = Number(profile.commentCount) || 0;
  const contributions = postCount + commentCount;
  const moderated = Array.isArray(profile.moderatedCommunities)
    ? profile.moderatedCommunities
    : [];

  const handleStartChat = async () => {
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    if (!profile.username || startingChat) return;
    setStartingChat(true);
    try {
      await openChatWithUser(profile.username);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to open chat right now.'));
    } finally {
      setStartingChat(false);
    }
  };

  const handleShareProfile = async () => {
    try {
      const url = `${window.location.origin}/u/${encodeURIComponent(profile.username)}`;
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      toast.success('Profile link copied!');
    } catch {
      toast.error('Could not copy profile link.');
    }
  };

  return (
    <section
      aria-label="User profile summary"
      className="w-full overflow-hidden rounded-2xl"
      style={{
        backgroundColor: 'var(--bg-rail-card)',
        border: '1px solid var(--border-weak)',
      }}
    >
      {/* Top gradient banner matching live Shreddit profile card */}
      <div
        className="h-16 w-full"
        style={{
          background:
            'linear-gradient(135deg, #0045ac 0%, #0f1a1c 65%, #ff4500 140%)',
        }}
        aria-hidden="true"
      />

      <div className="p-4">
      {/* Header identity + Share pill */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <h2 className="text-[18px] font-bold leading-snug text-text-strong break-words">
            {profile.displayName || profile.username}
          </h2>
          <p className="text-[13px] font-medium text-text-weak break-all">
            u/{profile.username}
          </p>
        </div>
        <button
          type="button"
          onClick={handleShareProfile}
          className="shreddit-pill h-8 shrink-0 px-3 text-[12px] hover:bg-bg-hover"
          style={{
            backgroundColor: 'var(--bg-pill)',
            color: 'var(--text-strong)',
          }}
        >
          <Share2 className="h-3.5 w-3.5" strokeWidth={2} />
          <span>Share</span>
        </button>
      </div>

      {/* Bio */}
      {profile.bio ? (
        <p className="mt-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-text-default">
          {profile.bio}
        </p>
      ) : (
        <p className="mt-3 text-[13px] italic text-text-weak">
          {isOwnProfile ? 'Add a bio to tell others about yourself.' : 'No bio yet.'}
        </p>
      )}

      {/* Primary action button */}
      <div className="mt-4">
        {isOwnProfile ? (
          <button
            type="button"
            onClick={onEditProfile}
            className="shreddit-pill h-9 w-full px-4 text-[13px]"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={2.2} />
            <span>Edit Profile</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStartChat}
            disabled={startingChat}
            className="shreddit-pill h-9 w-full px-4 text-[13px] disabled:opacity-60"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }}
          >
            {startingChat ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageCircle className="h-4 w-4" strokeWidth={2.2} />
            )}
            <span>{startingChat ? 'Opening...' : 'Chat'}</span>
          </button>
        )}
      </div>

      {/* Stats grid */}
      <div
        className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 pt-4"
        style={{ borderTop: '1px solid var(--border-weak)' }}
      >
        <div>
          <p className="text-[15px] font-bold text-text-strong tabular-nums">
            {formatScore(totalKarma)}
          </p>
          <p className="text-[12px] text-text-weak">Total Karma</p>
        </div>
        <div>
          <p className="text-[15px] font-bold text-text-strong tabular-nums">
            {formatScore(contributions)}
          </p>
          <p className="text-[12px] text-text-weak">Contributions</p>
        </div>
        <div>
          <p className="text-[14px] font-semibold text-text-strong tabular-nums">
            {formatScore(postKarma)}
          </p>
          <p className="text-[12px] text-text-weak">Post Karma</p>
        </div>
        <div>
          <p className="text-[14px] font-semibold text-text-strong tabular-nums">
            {formatScore(commentKarma)}
          </p>
          <p className="text-[12px] text-text-weak">Comment Karma</p>
        </div>
      </div>

      {/* Cake Day */}
      <div
        className="mt-4 flex items-center gap-2.5 pt-4"
        style={{ borderTop: '1px solid var(--border-weak)' }}
      >
        <Cake className="h-4 w-4 shrink-0 text-text-weak" strokeWidth={2} />
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-text-strong">
            {formatFullDate(profile.createdAt) || 'Unknown'}
          </p>
          <p className="text-[12px] text-text-weak">Cake Day</p>
        </div>
      </div>

      {/* Moderated communities */}
      {moderated.length > 0 && (
        <div
          className="mt-4 pt-4"
          style={{ borderTop: '1px solid var(--border-weak)' }}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-text-weak">
            <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--mod-green)' }} />
            <span>Moderator of</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {moderated.map((comm) => {
              const name = typeof comm === 'string' ? comm : comm?.name;
              if (!name) return null;
              return (
                <Link
                  key={name}
                  to={`/r/${encodeURIComponent(name)}`}
                  className="inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    color: 'var(--text-strong)',
                  }}
                >
                  r/{name}
                </Link>
              );
            })}
          </div>
        </div>
      )}
      </div>
    </section>
  );
}

export default ProfileSidebarCard;
