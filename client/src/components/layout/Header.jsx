import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Plus,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useChat } from '../../context/ChatContext.jsx';
import { useNotifications } from '../../context/NotificationContext.jsx';
import Avatar from '../common/Avatar.jsx';
import { formatRelativeTime } from '../common/formatUtils.js';
import SearchBar from './SearchBar.jsx';

function isSafeInternalLink(link) {
  if (typeof link !== 'string') return false;
  const trimmed = link.trim();
  return trimmed.startsWith('/') && !trimmed.startsWith('//');
}

function SnooLogo() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="16" cy="16" r="16" fill="#FF4500" />
      <circle cx="9.2" cy="15.1" r="2.6" fill="#FFFFFF" />
      <circle cx="22.8" cy="15.1" r="2.6" fill="#FFFFFF" />
      <ellipse cx="16" cy="18.3" rx="8.3" ry="6.1" fill="#FFFFFF" />
      <circle cx="12.9" cy="17.5" r="1.45" fill="#FF4500" />
      <circle cx="19.1" cy="17.5" r="1.45" fill="#FF4500" />
      <path
        d="M12.5 21.1C13.6 22.1 18.4 22.1 19.5 21.1"
        stroke="#FF4500"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M16 12.2L17.6 7.9L21.7 8.9"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="22.6" cy="9.2" r="2" fill="#FFFFFF" />
    </svg>
  );
}

export default function Header({ onToggleMobileMenu }) {
  const navigate = useNavigate();
  const { user, openAuthModal, openCreateCommunity, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { unreadTotal, openChat } = useChat();
  const {
    notifications,
    unreadCount: unreadNotifications,
    loading: notificationsLoading,
    refreshNotifications,
    markRead: markNotificationRead,
    markAllRead: markAllNotificationsRead,
  } = useNotifications();

  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const menuRef = useRef(null);
  const notifRef = useRef(null);

  useEffect(() => {
    const handleOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false);
      }
    };
    const handleEsc = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const chatBadgeText = unreadTotal > 99 ? '99+' : String(unreadTotal);
  const notifBadgeText = unreadNotifications > 99 ? '99+' : String(unreadNotifications);

  const handleToggleNotif = () => {
    setMenuOpen(false);
    setNotifOpen((prev) => {
      const next = !prev;
      if (next) refreshNotifications();
      return next;
    });
  };

  const handleNotificationClick = async (item) => {
    const nid = item?._id || item?.id;
    if (nid && !item.read) {
      await markNotificationRead(nid);
    }
    setNotifOpen(false);
    if (isSafeInternalLink(item?.link)) {
      navigate(item.link.trim());
    }
  };

  return (
    <header
      style={{
        height: '57px',
        backgroundColor: 'var(--bg-page)',
        borderBottom: '1px solid var(--border-default)',
      }}
      className="sticky top-0 z-40 flex w-full items-center justify-between gap-2 sm:gap-3 px-3 nav:px-5"
    >
      {/* Left: Mobile hamburger + Brand */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-strong hover:bg-bg-hover transition-colors nav:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <Link
          to="/"
          className="flex items-center gap-2 rounded-full pr-1 focus-visible:outline-2"
          aria-label="Reddit Home"
        >
          <SnooLogo />
          <span
            style={{ color: '#FF4500', letterSpacing: '-0.04em' }}
            className="hidden text-[22px] font-bold leading-none sm:inline"
          >
            reddit
          </span>
        </Link>
      </div>

      {/* Center: Search */}
      <div className="flex flex-1 items-center justify-center px-1 sm:px-4 min-w-0">
        <SearchBar />
      </div>

      {/* Right: Actions (matches live Shreddit order: Chat -> + Create -> Bell -> Avatar) */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {!user ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Light mode' : 'Dark mode'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-strong hover:bg-bg-hover transition-colors"
            >
              {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('signup')}
              className="hidden sm:inline-flex h-10 items-center justify-center rounded-full px-4 text-[14px] font-semibold bg-bg-pill text-text-strong hover:bg-bg-hover transition-colors whitespace-nowrap"
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              style={{
                backgroundColor: 'var(--brand-cta)',
                color: '#FFFFFF',
              }}
              className="inline-flex h-10 items-center justify-center rounded-full px-4 text-[14px] font-semibold hover:brightness-90 transition whitespace-nowrap"
            >
              Log In
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={openChat}
              aria-label="Open chat"
              title="Chat"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-text-strong hover:bg-bg-hover transition-colors"
            >
              <MessageCircle className="h-5 w-5" />
              {unreadTotal > 0 && (
                <span
                  style={{
                    backgroundColor: 'var(--brand-orange)',
                    color: '#FFFFFF',
                  }}
                  className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none"
                >
                  {chatBadgeText}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigate('/submit')}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-3 sm:px-3.5 text-[14px] font-semibold text-text-strong hover:bg-bg-hover transition-colors whitespace-nowrap"
            >
              <Plus className="h-5 w-5" strokeWidth={2.2} />
              <span className="hidden sm:inline">Create</span>
            </button>

            {/* Notifications Bell Popover */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={handleToggleNotif}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                aria-haspopup="menu"
                title="Notifications"
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-text-strong hover:bg-bg-hover transition-colors"
              >
                <Bell className="h-5 w-5" />
                {unreadNotifications > 0 && (
                  <span
                    style={{
                      backgroundColor: 'var(--brand-orange)',
                      color: '#FFFFFF',
                    }}
                    className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none"
                  >
                    {notifBadgeText}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="menu"
                  aria-label="Notifications"
                  style={{
                    backgroundColor: 'var(--bg-modal)',
                    borderColor: 'var(--border-default)',
                    boxShadow: 'var(--shadow-popover)',
                  }}
                  className="absolute right-0 top-[46px] z-50 w-[340px] max-w-[90vw] overflow-hidden rounded-2xl border"
                >
                  <div
                    className="flex items-center justify-between gap-2 px-4 py-3"
                    style={{ borderBottom: '1px solid var(--border-weak)' }}
                  >
                    <span className="text-[15px] font-bold text-text-strong">
                      Notifications
                    </span>
                    {unreadNotifications > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllNotificationsRead()}
                        style={{ color: 'var(--link-blue)' }}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-semibold hover:bg-bg-weak transition-colors"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="max-h-[380px] overflow-y-auto">
                    {notificationsLoading && notifications.length === 0 && (
                      <div className="px-4 py-6 text-center text-[13px] text-text-weak">
                        Loading notifications…
                      </div>
                    )}

                    {!notificationsLoading && notifications.length === 0 && (
                      <div className="px-4 py-8 text-center">
                        <Bell className="mx-auto mb-2 h-6 w-6 text-text-weak opacity-70" />
                        <p className="text-[13px] font-medium text-text-strong">
                          You're all caught up
                        </p>
                        <p className="mt-0.5 text-[12px] text-text-weak">
                          Replies, mentions, and mod updates appear here.
                        </p>
                      </div>
                    )}

                    {notifications.map((item, idx) => {
                      const nid = String(item._id || item.id || idx);
                      const isUnread = !item.read;
                      return (
                        <button
                          key={nid}
                          type="button"
                          role="menuitem"
                          onClick={() => handleNotificationClick(item)}
                          style={{
                            backgroundColor: isUnread ? 'var(--bg-weak)' : 'transparent',
                            borderBottom: '1px solid var(--border-weak)',
                          }}
                          className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-bg-hover transition-colors last:border-b-0"
                        >
                          <Avatar
                            fileId={item.actor?.avatarFileId}
                            name={item.actor?.username || item.title || 'R'}
                            kind="user"
                            size={32}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[13px] font-semibold text-text-strong leading-snug">
                                {typeof item.title === 'string' ? item.title : 'Notification'}
                              </span>
                              {isUnread && (
                                <span
                                  aria-label="Unread"
                                  style={{ backgroundColor: 'var(--brand-orange)' }}
                                  className="mt-1 h-2 w-2 shrink-0 rounded-full"
                                />
                              )}
                            </div>
                            {typeof item.body === 'string' && item.body.trim() && (
                              <p className="mt-0.5 line-clamp-2 text-[12px] text-text-weak leading-snug">
                                {item.body}
                              </p>
                            )}
                            {item.createdAt && (
                              <span className="mt-1 block text-[11px] text-text-weak">
                                {formatRelativeTime(item.createdAt)}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* User Avatar Dropdown (40x40 w/ online green dot, 256px popover) */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(false);
                  setMenuOpen((prev) => !prev);
                }}
                aria-label="Open user menu"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-bg-hover transition-colors"
              >
                <Avatar
                  fileId={user.avatarFileId}
                  name={user.username}
                  kind="user"
                  size={32}
                />
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 right-1 h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: 'var(--mod-green)',
                    border: '2px solid var(--bg-page)',
                  }}
                />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  style={{
                    backgroundColor: 'var(--bg-modal)',
                    borderColor: 'var(--border-default)',
                    boxShadow: 'var(--shadow-popover)',
                  }}
                  className="absolute right-0 top-[46px] z-50 w-[256px] overflow-hidden rounded-2xl border py-2"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate(`/u/${encodeURIComponent(user.username)}`);
                    }}
                    className="flex h-[64px] w-full items-center gap-3 px-4 text-left hover:bg-bg-weak transition-colors"
                  >
                    <Avatar
                      fileId={user.avatarFileId}
                      name={user.username}
                      kind="user"
                      size={36}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold text-text-strong truncate">
                        View Profile
                      </div>
                      <div className="text-[12px] text-text-weak truncate">
                        u/{user.username}
                      </div>
                    </div>
                  </button>

                  <div
                    className="my-1.5"
                    style={{ borderTop: '1px solid var(--border-weak)' }}
                  />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate(`/u/${encodeURIComponent(user.username)}`);
                    }}
                    className="flex h-[48px] w-full items-center gap-3 px-4 text-left text-[14px] text-text-default hover:bg-bg-weak transition-colors"
                  >
                    <UserIcon className="h-4 w-4 text-text-weak" />
                    <span>My Profile</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate('/chat');
                    }}
                    className="flex h-[48px] w-full items-center justify-between gap-3 px-4 text-left text-[14px] text-text-default hover:bg-bg-weak transition-colors"
                  >
                    <span className="flex items-center gap-3">
                      <MessageCircle className="h-4 w-4 text-text-weak" />
                      <span>Open Full Chat</span>
                    </span>
                    {unreadTotal > 0 && (
                      <span
                        style={{
                          backgroundColor: 'var(--brand-orange)',
                          color: '#FFFFFF',
                        }}
                        className="rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none"
                      >
                        {chatBadgeText}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      openCreateCommunity();
                    }}
                    className="flex h-[48px] w-full items-center gap-3 px-4 text-left text-[14px] text-text-default hover:bg-bg-weak transition-colors"
                  >
                    <Plus className="h-4 w-4 text-text-weak" />
                    <span>Create a community</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={toggleTheme}
                    aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                    className="flex h-[48px] w-full items-center justify-between gap-3 px-4 text-left text-[14px] text-text-default hover:bg-bg-weak transition-colors"
                  >
                    <span className="flex items-center gap-3">
                      {isDark ? (
                        <Sun className="h-4 w-4 text-text-weak" />
                      ) : (
                        <Moon className="h-4 w-4 text-text-weak" />
                      )}
                      <span>{isDark ? 'Dark Mode' : 'Dark Mode'}</span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="relative inline-flex h-6 w-10 items-center rounded-full transition-colors"
                      style={{
                        backgroundColor: isDark ? 'var(--link-blue)' : 'var(--bg-selected)',
                      }}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                          isDark ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </span>
                  </button>

                  <div
                    className="my-1.5"
                    style={{ borderTop: '1px solid var(--border-weak)' }}
                  />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      setMenuOpen(false);
                      await logout();
                      navigate('/');
                    }}
                    className="flex h-[48px] w-full items-center gap-3 px-4 text-left text-[14px] text-text-default hover:bg-bg-weak transition-colors"
                  >
                    <LogOut className="h-4 w-4 text-text-weak" />
                    <span>Log Out</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </header>
  );
}
