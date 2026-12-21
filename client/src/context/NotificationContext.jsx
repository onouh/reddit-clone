import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import notificationApi from '../api/notificationApi.js';
import { useAuth } from './AuthContext.jsx';
import { useChat } from './ChatContext.jsx';

const NotificationContext = createContext(null);

function getNotificationId(item) {
  return String(item?._id || item?.id || '');
}

export function NotificationProvider({ children }) {
  const { user, token } = useAuth();
  const { subscribeSocketEvent } = useChat();
  const currentUserId = user ? String(user._id || user.id || '') : '';

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const sessionVersionRef = useRef(0);

  const refreshNotifications = useCallback(async () => {
    if (!token || !currentUserId) {
      setNotifications([]);
      setUnreadCount(0);
      return [];
    }
    const version = sessionVersionRef.current;
    setLoading(true);
    try {
      const data = await notificationApi.list({ limit: 30 });
      if (version !== sessionVersionRef.current) return [];
      const items = Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.notifications)
          ? data.notifications
          : [];
      setNotifications(items);
      if (typeof data?.unreadCount === 'number') {
        setUnreadCount(Math.max(0, data.unreadCount));
      } else {
        setUnreadCount(items.filter((n) => !n.read).length);
      }
      return items;
    } catch {
      return [];
    } finally {
      if (version === sessionVersionRef.current) {
        setLoading(false);
      }
    }
  }, [token, currentUserId]);

  useEffect(() => {
    sessionVersionRef.current += 1;

    if (!token || !currentUserId) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return undefined;
    }

    refreshNotifications();

    const version = sessionVersionRef.current;
    const unsubscribe = subscribeSocketEvent('notification:new', (payload) => {
      if (version !== sessionVersionRef.current) return;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
      const item =
        payload.notification && typeof payload.notification === 'object'
          ? payload.notification
          : payload;
      if (!item || typeof item !== 'object' || Array.isArray(item)) return;
      const nid = getNotificationId(item);

      setNotifications((prev) => {
        if (nid && prev.some((n) => getNotificationId(n) === nid)) {
          return prev;
        }
        return [item, ...prev].slice(0, 50);
      });

      if (typeof payload.unreadCount === 'number') {
        setUnreadCount(Math.max(0, payload.unreadCount));
      } else if (!item.read) {
        setUnreadCount((prev) => prev + 1);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [token, currentUserId, refreshNotifications, subscribeSocketEvent]);

  const markRead = useCallback(
    async (id) => {
      if (!id || !currentUserId) return;
      const nid = String(id);
      const version = sessionVersionRef.current;

      let wasUnread = false;
      setNotifications((prev) =>
        prev.map((item) => {
          if (getNotificationId(item) !== nid) return item;
          if (!item.read) wasUnread = true;
          return { ...item, read: true };
        }),
      );
      if (wasUnread) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }

      try {
        const data = await notificationApi.markRead(nid);
        if (version !== sessionVersionRef.current) return;
        if (typeof data?.unreadCount === 'number') {
          setUnreadCount(Math.max(0, data.unreadCount));
        }
      } catch {
        // Non-fatal; re-sync on next refresh
      }
    },
    [currentUserId],
  );

  const markAllRead = useCallback(async () => {
    if (!currentUserId) return;
    const version = sessionVersionRef.current;
    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
    setUnreadCount(0);
    try {
      await notificationApi.markAllRead();
      if (version !== sessionVersionRef.current) return;
    } catch {
      // Non-fatal
    }
  }, [currentUserId]);

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      loading,
      refreshNotifications,
      markRead,
      markAllRead,
    }),
    [notifications, unreadCount, loading, refreshNotifications, markRead, markAllRead],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return ctx;
}

export default NotificationContext;
