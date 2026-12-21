import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import communityApi from '../../api/communityApi.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Avatar from '../common/Avatar.jsx';
import { formatScore } from '../common/formatUtils.js';

/**
 * 316px right-rail card listing top 5–8 popular communities with 32px icons & member counts.
 */
export default function PopularCommunitiesCard({
  communities: communitiesProp,
  limit = 6,
  className = '',
}) {
  const { membershipRevision } = useAuth();
  const [communities, setCommunities] = useState(
    Array.isArray(communitiesProp) ? communitiesProp : [],
  );
  const [loading, setLoading] = useState(!Array.isArray(communitiesProp));
  const [error, setError] = useState(false);

  useEffect(() => {
    if (Array.isArray(communitiesProp)) {
      setCommunities(communitiesProp.slice(0, limit));
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError(false);

    communityApi
      .list({ limit, sort: 'popular' })
      .then((data) => {
        if (cancelled) return;
        const items = Array.isArray(data?.items)
          ? data.items
          : Array.isArray(data?.communities)
            ? data.communities
            : [];
        setCommunities(items.slice(0, limit));
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [communitiesProp, limit, membershipRevision]);

  return (
    <section
      className={`shreddit-rail-card ${className}`}
      aria-label="Popular communities"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wider text-text-weak">
          Popular Communities
        </h2>
        <Link
          to="/explore"
          className="text-[12px] font-semibold hover:underline"
          style={{ color: 'var(--link-blue)' }}
        >
          Explore all
        </Link>
      </div>

      {loading && (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="flex items-center gap-3">
              <div className="shreddit-shimmer h-8 w-8 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="shreddit-shimmer h-3 w-28 rounded-full" />
                <div className="shreddit-shimmer h-2.5 w-20 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && error && (
        <p className="text-[12px] text-text-weak">Could not load communities right now.</p>
      )}

      {!loading && !error && communities.length === 0 && (
        <p className="text-[12px] text-text-weak">No communities yet. Create the first one!</p>
      )}

      {!loading && !error && communities.length > 0 && (
        <ul className="space-y-1">
          {communities.map((community) => {
            const count = Number(community.memberCount) || 0;
            return (
              <li key={community._id || community.id || community.name}>
                <Link
                  to={`/r/${encodeURIComponent(community.name)}`}
                  className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-bg-hover"
                >
                  <Avatar
                    fileId={community.iconFileId}
                    name={community.name}
                    size={32}
                    kind="community"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-text-strong truncate">
                      r/{community.name}
                    </div>
                    <div className="text-[11px] text-text-weak tabular-nums">
                      {formatScore(count)} {count === 1 ? 'member' : 'members'}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
