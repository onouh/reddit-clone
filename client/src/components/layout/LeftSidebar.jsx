import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Compass,
  FileCode2,
  Flame,
  Home,
  Menu,
  Plus,
  Shield,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import Avatar from '../common/Avatar.jsx';
import { getRecentCommunities } from '../common/recentHistory.js';

function SidebarContent({ onNavigate }) {
  const {
    user,
    joinedCommunityList,
    isModeratorOf,
    openCreateCommunity,
    openAuthModal,
  } = useAuth();
  const [recentOpen, setRecentOpen] = useState(true);
  const [communitiesOpen, setCommunitiesOpen] = useState(true);
  const [resourcesOpen, setResourcesOpen] = useState(true);
  const [recentCommunities, setRecentCommunities] = useState(() => getRecentCommunities());

  useEffect(() => {
    const sync = () => setRecentCommunities(getRecentCommunities());
    window.addEventListener('shreddit:recent-communities', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('shreddit:recent-communities', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const navItemClass = ({ isActive }) =>
    `flex h-[40px] items-center gap-3 rounded-lg px-3 text-[14px] transition-colors ${
      isActive
        ? 'bg-bg-selected font-semibold text-text-strong'
        : 'text-text-default hover:bg-bg-weak font-normal'
    }`;

  return (
    <nav aria-label="Primary navigation" className="flex flex-col gap-0.5 px-4 py-4">
      <NavLink to="/" end className={navItemClass} onClick={onNavigate}>
        <Home className="h-5 w-5 shrink-0" strokeWidth={1.9} />
        <span>Home</span>
      </NavLink>

      <NavLink to="/popular" className={navItemClass} onClick={onNavigate}>
        <Flame className="h-5 w-5 shrink-0" strokeWidth={1.9} />
        <span>Popular</span>
      </NavLink>

      <NavLink to="/explore" className={navItemClass} onClick={onNavigate}>
        <Compass className="h-5 w-5 shrink-0" strokeWidth={1.9} />
        <span>Explore</span>
      </NavLink>

      <button
        type="button"
        onClick={() => {
          onNavigate?.();
          if (!user) {
            openAuthModal('login');
          } else {
            openCreateCommunity();
          }
        }}
        className="flex h-[40px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] text-text-default hover:bg-bg-weak transition-colors"
      >
        <Plus className="h-5 w-5 shrink-0 text-text-strong" />
        <span>Start a community</span>
      </button>

      {/* RECENT Communities Accordion */}
      {recentCommunities.length > 0 && (
        <>
          <div
            className="my-2.5"
            style={{ borderTop: '1px solid var(--border-weak)' }}
          />
          <button
            type="button"
            onClick={() => setRecentOpen((prev) => !prev)}
            aria-expanded={recentOpen}
            className="flex h-8 w-full items-center justify-between rounded-lg px-3 text-[11px] font-bold uppercase tracking-[0.06em] text-text-weak hover:bg-bg-weak transition-colors"
          >
            <span>Recent</span>
            {recentOpen ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {recentOpen && (
            <div className="mt-1 flex flex-col gap-0.5">
              {recentCommunities.map((comm) => (
                <NavLink
                  key={`recent-${comm.name.toLowerCase()}`}
                  to={`/r/${encodeURIComponent(comm.name)}`}
                  onClick={onNavigate}
                  className={navItemClass}
                >
                  <Avatar
                    fileId={comm.iconFileId}
                    name={comm.name}
                    kind="community"
                    size={24}
                  />
                  <span className="flex-1 min-w-0 truncate">r/{comm.name}</span>
                </NavLink>
              ))}
            </div>
          )}
        </>
      )}

      <div
        className="my-2.5"
        style={{ borderTop: '1px solid var(--border-weak)' }}
      />

      {/* COMMUNITIES Accordion */}
      <button
        type="button"
        onClick={() => setCommunitiesOpen((prev) => !prev)}
        aria-expanded={communitiesOpen}
        className="flex h-8 w-full items-center justify-between rounded-lg px-3 text-[11px] font-bold uppercase tracking-[0.06em] text-text-weak hover:bg-bg-weak transition-colors"
      >
        <span>Communities</span>
        {communitiesOpen ? (
          <ChevronUp className="h-4 w-4" />
        ) : (
          <ChevronDown className="h-4 w-4" />
        )}
      </button>

      {communitiesOpen && (
        <div className="mt-1 flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              if (!user) {
                openAuthModal('login');
              } else {
                openCreateCommunity();
              }
            }}
            className="flex h-[40px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] text-text-default hover:bg-bg-weak transition-colors"
          >
            <Plus className="h-5 w-5 shrink-0 text-text-strong" />
            <span>Create a community</span>
          </button>

          {user && joinedCommunityList.length === 0 && (
            <p className="px-3 py-2 text-[12px] leading-snug text-text-weak">
              Join communities from Popular to see them here.
            </p>
          )}

          {joinedCommunityList.map((comm) => {
            const isMod = isModeratorOf(comm);
            return (
              <NavLink
                key={comm._id || comm.nameLower || comm.name}
                to={`/r/${encodeURIComponent(comm.name)}`}
                onClick={onNavigate}
                className={navItemClass}
              >
                <Avatar
                  fileId={comm.iconFileId}
                  name={comm.name}
                  kind="community"
                  size={24}
                />
                <span className="flex-1 min-w-0 truncate">r/{comm.name}</span>
                {isMod && (
                  <span
                    title="Moderator"
                    style={{ color: 'var(--mod-green)' }}
                    className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold uppercase tracking-wide"
                  >
                    <Shield className="h-3 w-3" strokeWidth={2.3} />
                    MOD
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      )}

      <div
        className="my-2.5"
        style={{ borderTop: '1px solid var(--border-weak)' }}
      />

      {/* RESOURCES Accordion */}
      <button
        type="button"
        onClick={() => setResourcesOpen((prev) => !prev)}
        aria-expanded={resourcesOpen}
        className="flex h-8 w-full items-center justify-between rounded-lg px-3 text-[11px] font-bold uppercase tracking-[0.06em] text-text-weak hover:bg-bg-weak transition-colors"
      >
        <span>Resources</span>
        {resourcesOpen ? (
          <ChevronUp className="h-4 w-4" />
        ) : (
          <ChevronDown className="h-4 w-4" />
        )}
      </button>

      {resourcesOpen && (
        <div className="mt-1 flex flex-col gap-0.5">
          <a
            href="/api-docs"
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-[40px] items-center gap-3 rounded-lg px-3 text-[14px] text-text-default hover:bg-bg-weak transition-colors"
          >
            <FileCode2 className="h-5 w-5 shrink-0 text-text-weak" strokeWidth={1.8} />
            <span>API Docs</span>
          </a>
          <NavLink to="/popular" onClick={onNavigate} className={navItemClass}>
            <BookOpen className="h-5 w-5 shrink-0 text-text-weak" strokeWidth={1.8} />
            <span>Community Guidelines</span>
          </NavLink>
          <p className="mt-3 px-3 text-[11px] leading-relaxed text-text-weak">
            Reddit Clone · Web Dev Fall 26
          </p>
        </div>
      )}
    </nav>
  );
}

export default function LeftSidebar({ mobileOpen, onCloseMobile }) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <>
      {/* Desktop collapsible sidebar (>=1200px) — 272px expanded / 32px collapsed */}
      <aside
        style={{
          width: collapsed ? '32px' : '272px',
          minWidth: collapsed ? '32px' : '272px',
          height: 'calc(100vh - 57px)',
          top: '57px',
          backgroundColor: 'var(--bg-page)',
          borderRight: '1px solid var(--border-default)',
          transitionTimingFunction: collapsed
            ? 'cubic-bezier(0.87, 0, 0.13, 1)'
            : 'cubic-bezier(0.65, 0, 0.35, 1)',
        }}
        className="sticky z-20 hidden shrink-0 nav:block transition-[width,min-width] duration-300"
      >
        {/* Floating circular collapse toggle */}
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          style={{
            top: '20px',
            right: '-16px',
            backgroundColor: 'var(--bg-page)',
            borderColor: 'var(--border-default)',
            color: 'var(--text-strong)',
            boxShadow: 'var(--shadow-popover)',
          }}
          className="absolute z-30 inline-flex h-8 w-8 items-center justify-center rounded-full border hover:bg-bg-hover transition-colors"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <Menu className="h-4 w-4" />
          )}
        </button>

        {!collapsed && (
          <div className="h-full overflow-y-auto overflow-x-hidden">
            <SidebarContent />
          </div>
        )}
      </aside>

      {/* Mobile slide-over drawer (<1200px) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex nav:hidden"
          style={{ backgroundColor: 'var(--backdrop)' }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMobile?.();
          }}
          role="presentation"
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            style={{
              backgroundColor: 'var(--bg-page)',
              borderRight: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-modal)',
            }}
            className="flex h-full w-[280px] max-w-[85vw] flex-col"
          >
            <div
              className="flex h-[57px] items-center justify-between px-4"
              style={{ borderBottom: '1px solid var(--border-weak)' }}
            >
              <span className="text-[16px] font-bold text-text-strong">Navigation</span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-bg-pill text-text-strong hover:bg-bg-hover transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SidebarContent onNavigate={onCloseMobile} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
