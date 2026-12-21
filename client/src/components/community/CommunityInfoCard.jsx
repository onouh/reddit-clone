import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Shield, Users, ChevronDown, Tag } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import Avatar from '../common/Avatar.jsx';
import { formatFullDate, formatScore } from '../common/formatUtils.js';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,6}$/;

function safeFlairColor(color) {
  return HEX_COLOR_RE.test(String(color || '').trim()) ? color.trim() : '';
}

/**
 * 316px right-rail card showing community description, Created date, member count,
 * rules accordion, flairs, Mod Tools link, and moderators list with green MOD shield badges.
 */
export default function CommunityInfoCard({ community, className = '' }) {
  const { isAuthenticated, isModeratorOf } = useAuth();
  const [openRuleIdx, setOpenRuleIdx] = useState(null);

  if (!community) return null;

  const name = community.name || '';
  const memberCount = Number(community.memberCount) || 0;
  const isViewerMod = isAuthenticated && isModeratorOf(community);
  const moderators =
    Array.isArray(community.moderatorDetails) && community.moderatorDetails.length > 0
      ? community.moderatorDetails
      : Array.isArray(community.moderators)
        ? community.moderators
        : [];
  const rules = Array.isArray(community.rules) ? community.rules : [];
  const flairs = Array.isArray(community.flairs) ? community.flairs : [];

  return (
    <section className={`shreddit-rail-card ${className}`} aria-label={`About r/${name}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link to={`/r/${encodeURIComponent(name)}`} className="shrink-0">
            <Avatar fileId={community.iconFileId} name={name} size={36} kind="community" />
          </Link>
          <div className="min-w-0">
            <Link
              to={`/r/${encodeURIComponent(name)}`}
              className="block text-[16px] font-bold text-text-strong hover:underline truncate"
            >
              r/{name}
            </Link>
            <span className="text-[11px] font-medium text-text-weak">Community</span>
          </div>
        </div>

        {isViewerMod && (
          <Link
            to={`/r/${encodeURIComponent(name)}/mod`}
            className="shreddit-pill h-7 shrink-0 px-2.5 text-[11px] transition-colors hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--mod-green)',
            }}
          >
            <Shield className="h-3 w-3" strokeWidth={2.4} />
            Mod Tools
          </Link>
        )}
      </div>

      {community.description && (
        <p className="mt-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-text-default">
          {community.description}
        </p>
      )}

      <div className="mt-4 space-y-2 border-t border-border-weak pt-3 text-[12px] text-text-weak">
        {community.createdAt && (
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 shrink-0" />
            <span>Created {formatFullDate(community.createdAt)}</span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 shrink-0" />
          <span>
            <strong className="font-bold text-text-strong tabular-nums">
              {formatScore(memberCount)}
            </strong>{' '}
            {memberCount === 1 ? 'member' : 'members'}
          </span>
        </div>
      </div>

      {/* Flairs */}
      {flairs.length > 0 && (
        <div className="mt-4 border-t border-border-weak pt-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-text-weak">
            <Tag className="h-3 w-3" />
            Post Flairs
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {flairs.map((flair, idx) => {
              const color = safeFlairColor(flair?.color);
              if (!flair?.text) return null;
              return (
                <span
                  key={`${flair.text}-${idx}`}
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: color || 'var(--bg-pill)',
                    color: color ? '#FFFFFF' : 'var(--text-strong)',
                  }}
                >
                  {flair.text}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Rules Accordion */}
      {rules.length > 0 && (
        <div className="mt-4 border-t border-border-weak pt-3">
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-text-weak">
            r/{name} Rules
          </h3>
          <ol className="divide-y divide-border-weak">
            {rules.map((rule, idx) => {
              const isOpen = openRuleIdx === idx;
              return (
                <li key={`${rule.title}-${idx}`} className="py-1.5">
                  <button
                    type="button"
                    onClick={() => setOpenRuleIdx(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-2 py-1 text-left text-[12.5px] font-semibold text-text-strong hover:opacity-85"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      {idx + 1}. {rule.title}
                    </span>
                    {rule.description && (
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 text-text-weak transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    )}
                  </button>
                  {isOpen && rule.description && (
                    <p className="mt-1 pb-1 pl-4 text-[12px] leading-relaxed text-text-weak break-words">
                      {rule.description}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {moderators.length > 0 && (
        <div className="mt-4 border-t border-border-weak pt-3">
          <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-text-weak">
            Moderators
          </h3>
          <ul className="space-y-2">
            {moderators.map((mod, idx) => {
              const isObj = typeof mod === 'object' && mod !== null;
              const username = isObj ? mod.username : '';
              const modId = isObj ? String(mod._id || mod.id || idx) : String(mod || idx);
              if (!username) return null;
              return (
                <li key={modId} className="flex items-center justify-between gap-2">
                  <Link
                    to={`/u/${encodeURIComponent(username)}`}
                    className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-text-strong hover:underline"
                  >
                    <Avatar
                      fileId={mod.avatarFileId}
                      name={username}
                      size={24}
                      kind="user"
                    />
                    <span className="truncate">u/{username}</span>
                  </Link>
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                    style={{
                      color: 'var(--mod-green)',
                      backgroundColor: 'var(--bg-pill)',
                    }}
                  >
                    <Shield className="h-3 w-3" strokeWidth={2.4} />
                    MOD
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
