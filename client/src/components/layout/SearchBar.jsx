import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import searchApi from '../../api/searchApi.js';
import Avatar from '../common/Avatar.jsx';
import { formatScore } from '../common/formatUtils.js';

function detectRouteContext(pathname) {
  const communityMatch = pathname.match(/^\/r\/([^/]+)/i);
  if (communityMatch?.[1]) {
    try {
      return { type: 'community', label: `r/${decodeURIComponent(communityMatch[1])}`, value: decodeURIComponent(communityMatch[1]) };
    } catch {
      return { type: 'community', label: `r/${communityMatch[1]}`, value: communityMatch[1] };
    }
  }
  const userMatch = pathname.match(/^\/u\/([^/]+)/i);
  if (userMatch?.[1]) {
    try {
      return { type: 'user', label: `u/${decodeURIComponent(userMatch[1])}`, value: decodeURIComponent(userMatch[1]) };
    } catch {
      return { type: 'user', label: `u/${userMatch[1]}`, value: userMatch[1] };
    }
  }
  return null;
}

function extractResults(data) {
  const communities = Array.isArray(data?.communities)
    ? data.communities
    : Array.isArray(data?.communities?.items)
      ? data.communities.items
      : [];
  const users = Array.isArray(data?.users)
    ? data.users
    : Array.isArray(data?.users?.items)
      ? data.users.items
      : [];
  return { communities, users };
}

export default function SearchBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [query, setQuery] = useState(() =>
    location.pathname === '/search' ? searchParams.get('q') || '' : '',
  );
  const [contextChip, setContextChip] = useState(() => detectRouteContext(location.pathname));
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState({ communities: [], users: [] });

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const reqIdRef = useRef(0);

  // Sync context chip when navigating between communities/users
  useEffect(() => {
    setContextChip(detectRouteContext(location.pathname));
  }, [location.pathname]);

  // Sync query input when on /search page
  useEffect(() => {
    if (location.pathname === '/search') {
      setQuery(searchParams.get('q') || '');
    }
  }, [location.pathname, searchParams]);

  // Close dropdown on outside click
  useEffect(() => {
    const onMouseDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  // 250ms debounced live dropdown search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ communities: [], users: [] });
      setLoading(false);
      return undefined;
    }

    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const data = await searchApi.search({
          q: trimmed,
          type: 'all',
          community: contextChip?.type === 'community' ? contextChip.value : '',
          limit: 5,
        });
        if (reqIdRef.current !== reqId) return;
        setResults(extractResults(data));
      } catch {
        if (reqIdRef.current !== reqId) return;
        setResults({ communities: [], users: [] });
      } finally {
        if (reqIdRef.current === reqId) {
          setLoading(false);
        }
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [query, contextChip]);

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmed = query.trim();
    const params = new URLSearchParams();
    if (trimmed) params.set('q', trimmed);
    params.set('type', 'posts');
    if (contextChip?.type === 'community') {
      params.set('community', contextChip.value);
    }
    setIsOpen(false);
    inputRef.current?.blur();
    navigate(`/search?${params.toString()}`);
  };

  const handleNavigate = (path) => {
    setIsOpen(false);
    navigate(path);
  };

  const hasQuery = Boolean(query.trim());
  const showDropdown = isOpen && hasQuery;

  return (
    <div ref={containerRef} className="relative w-full max-w-[560px]">
      <form
        onSubmit={handleSubmit}
        role="search"
        className="flex h-[42px] w-full items-center gap-2 rounded-full px-3.5 transition-colors border"
        style={{
          backgroundColor: isOpen ? 'var(--bg-page)' : 'var(--bg-pill)',
          borderColor: isOpen ? 'var(--link-blue)' : 'transparent',
        }}
      >
        <Search className="h-4 w-4 shrink-0 text-text-weak" strokeWidth={2} />

        {contextChip && (
          <span
            className="inline-flex h-[32px] shrink-0 items-center gap-1 rounded-full pl-2.5 pr-1.5 text-[12px] font-semibold"
            style={{
              backgroundColor: 'var(--bg-selected)',
              color: 'var(--text-strong)',
            }}
          >
            <span className="max-w-[120px] truncate">{contextChip.label}</span>
            <button
              type="button"
              onClick={() => {
                setContextChip(null);
                inputRef.current?.focus();
              }}
              aria-label={`Remove ${contextChip.label} filter`}
              className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-bg-hover"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsOpen(false);
              inputRef.current?.blur();
            }
          }}
          placeholder={contextChip ? `Search in ${contextChip.label}` : 'Search Reddit'}
          aria-label="Search Reddit"
          className="h-full flex-1 min-w-0 bg-transparent text-[14px] text-text-strong placeholder:text-text-weak focus:outline-none"
        />

        {hasQuery && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults({ communities: [], users: [] });
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-text-weak hover:bg-bg-hover hover:text-text-strong"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </form>

      {showDropdown && (
        <div
          role="listbox"
          aria-label="Search suggestions"
          style={{
            backgroundColor: 'var(--bg-modal)',
            borderColor: 'var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
          }}
          className="absolute left-0 right-0 top-[46px] z-50 overflow-hidden rounded-2xl border"
        >
          {loading && (
            <div className="px-4 py-3 text-[13px] text-text-weak">Searching…</div>
          )}

          {!loading &&
            results.communities.length === 0 &&
            results.users.length === 0 && (
              <div className="px-4 py-3 text-[13px] text-text-weak">
                No matching communities or people found.
              </div>
            )}

          {!loading && results.communities.length > 0 && (
            <div className="py-2">
              <div className="px-4 pb-1 text-[11px] font-bold uppercase tracking-wider text-text-weak">
                Communities
              </div>
              {results.communities.map((comm) => (
                <button
                  key={comm._id || comm.id || comm.name}
                  type="button"
                  onClick={() => handleNavigate(`/r/${encodeURIComponent(comm.name)}`)}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-bg-weak transition-colors"
                >
                  <Avatar
                    fileId={comm.iconFileId}
                    name={comm.name}
                    kind="community"
                    size={32}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold text-text-strong">
                      r/{comm.name}
                    </div>
                    <div className="truncate text-[12px] text-text-weak">
                      {formatScore(comm.memberCount ?? 0)} members
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {!loading && results.users.length > 0 && (
            <div
              className="py-2"
              style={
                results.communities.length > 0
                  ? { borderTop: '1px solid var(--border-weak)' }
                  : undefined
              }
            >
              <div className="px-4 pb-1 text-[11px] font-bold uppercase tracking-wider text-text-weak">
                People
              </div>
              {results.users.map((u) => (
                <button
                  key={u._id || u.id || u.username}
                  type="button"
                  onClick={() => handleNavigate(`/u/${encodeURIComponent(u.username)}`)}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-bg-weak transition-colors"
                >
                  <Avatar
                    fileId={u.avatarFileId}
                    name={u.username}
                    kind="user"
                    size={32}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold text-text-strong">
                      u/{u.username}
                    </div>
                    {u.displayName && (
                      <div className="truncate text-[12px] text-text-weak">
                        {u.displayName}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleSubmit}
            style={{ borderTop: '1px solid var(--border-weak)' }}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] font-medium text-text-strong hover:bg-bg-weak transition-colors"
          >
            <Search className="h-4 w-4 text-text-weak shrink-0" />
            <span className="truncate">
              Search for &ldquo;{query.trim()}&rdquo;
              {contextChip?.type === 'community' ? ` in ${contextChip.label}` : ''}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
