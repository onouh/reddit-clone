import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../common/Avatar.jsx';
import { formatScore } from '../common/formatUtils.js';
import { clearRecentPosts, getRecentPosts } from '../common/recentHistory.js';

/**
 * Right-rail RECENT POSTS card matching live Shreddit's Home feed sidebar.
 */
export default function RecentPostsCard() {
  const [posts, setPosts] = useState(() => getRecentPosts());

  useEffect(() => {
    const sync = () => setPosts(getRecentPosts());
    window.addEventListener('shreddit:recent-posts', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('shreddit:recent-posts', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (posts.length === 0) return null;

  return (
    <section
      aria-label="Recent posts"
      className="shreddit-rail-card w-full p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[12px] font-bold uppercase tracking-[0.06em] text-text-weak">
          Recent posts
        </h2>
        <button
          type="button"
          onClick={clearRecentPosts}
          style={{ color: 'var(--link-blue)' }}
          className="text-[12px] font-medium hover:underline"
        >
          Clear
        </button>
      </div>

      <div className="flex flex-col">
        {posts.map((post, idx) => {
          const href = `/r/${encodeURIComponent(post.communityName)}/posts/${encodeURIComponent(post.id)}`;
          return (
            <div
              key={post.id}
              className="py-2.5 first:pt-0 last:pb-0"
              style={
                idx > 0
                  ? { borderTop: '1px solid var(--border-weak)' }
                  : undefined
              }
            >
              <Link
                to={`/r/${encodeURIComponent(post.communityName)}`}
                className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-text-weak hover:underline"
              >
                <Avatar
                  fileId={post.communityIconFileId}
                  name={post.communityName}
                  kind="community"
                  size={20}
                />
                <span>r/{post.communityName}</span>
              </Link>

              <Link
                to={href}
                className="mt-1 block line-clamp-2 text-[14px] font-semibold leading-snug text-text-strong hover:underline"
              >
                {post.title}
              </Link>

              <p className="mt-1 text-[12px] text-text-weak tabular-nums">
                {formatScore(post.score)} {post.score === 1 ? 'upvote' : 'upvotes'} ·{' '}
                {formatScore(post.commentCount)}{' '}
                {post.commentCount === 1 ? 'comment' : 'comments'}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
