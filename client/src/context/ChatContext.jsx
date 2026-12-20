import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { io } from 'socket.io-client';
import chatApi from '../api/chatApi.js';
import { useAuth } from './AuthContext.jsx';

const ChatContext = createContext(null);

function extractUnreadForUser(conversation, userId) {
  if (!conversation || !userId) return 0;
  if (typeof conversation.unreadCount === 'number') return conversation.unreadCount;
  const counts = conversation.unreadCounts;
  if (!counts || typeof counts !== 'object') return 0;
  const val = counts[userId];
  return Number.isFinite(Number(val)) ? Number(val) : 0;
}

function normalizeListResponse(data, key) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.[key])) return data[key];
  return [];
}

function getConversationId(conv) {
  return String(conv?._id || conv?.id || '');
}

export function formatConversationTitle(conversation, currentUserId = '') {
  if (!conversation || typeof conversation !== 'object') return 'Chat';
  if (conversation.isGroup) {
    if (typeof conversation.name === 'string' && conversation.name.trim()) {
      return conversation.name.trim();
    }
    const others = (Array.isArray(conversation.participants) ? conversation.participants : [])
      .filter((p) => {
        const pid = typeof p === 'object' ? String(p?._id || p?.id || '') : String(p || '');
        return pid && pid !== String(currentUserId);
      })
      .map((p) => (typeof p === 'object' ? p.username || p.displayName : ''))
      .filter(Boolean);
    return others.length > 0 ? others.slice(0, 3).join(', ') : 'Group Chat';
  }
  const other = (Array.isArray(conversation.participants) ? conversation.participants : []).find(
    (p) => {
      const pid = typeof p === 'object' ? String(p?._id || p?.id || '') : String(p || '');
      return pid && pid !== String(currentUserId);
    },
  );
  if (other && typeof other === 'object') {
    return other.username ? `u/${other.username}` : other.displayName || 'Chat';
  }
  return 'Chat';
}

export function getConversationMemberCount(conversation) {
  if (!conversation || typeof conversation !== 'object') return 0;
  return Array.isArray(conversation.participants) ? conversation.participants.length : 0;
}

function formatTypingLabel(usersMap) {
  if (!usersMap || usersMap.size === 0) return null;
  const names = Array.from(usersMap.values())
    .map((entry) => entry.username)
    .filter(Boolean);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} +${names.length - 2}`;
}

export function ChatProvider({ children }) {
  const { user, token, openAuthModal, logout } = useAuth();
  const currentUserId = user ? String(user._id || user.id || '') : '';

  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationIdState] = useState(null);
  const [messagesByConversation, setMessagesByConversation] = useState({});
  const [typingByConversation, setTypingByConversation] = useState({});
  const [onlineUsers, setOnlineUsers] = useState(() => new Set());
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const socketRef = useRef(null);
  const activeConversationIdRef = useRef(null);
  const isOpenRef = useRef(false);
  const isMinimizedRef = useRef(false);
  const sessionVersionRef = useRef(0);
  // Map<conversationId, Map<senderKey, { username, timer }>>
  const typingUsersRef = useRef(new Map());
  // Shared event listener registry so NotificationContext reuses the single Socket.IO connection
  const externalListenersRef = useRef(new Map());

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    isMinimizedRef.current = isMinimized;
  }, [isMinimized]);

  const subscribeSocketEvent = useCallback((eventName, handler) => {
    if (!eventName || typeof handler !== 'function') {
      return () => {};
    }
    const registry = externalListenersRef.current;
    if (!registry.has(eventName)) {
      registry.set(eventName, new Set());
    }
    registry.get(eventName).add(handler);

    const activeSocket = socketRef.current;
    if (activeSocket) {
      activeSocket.on(eventName, handler);
    }

    return () => {
      const set = registry.get(eventName);
      if (set) {
        set.delete(handler);
        if (set.size === 0) registry.delete(eventName);
      }
      if (socketRef.current) {
        socketRef.current.off(eventName, handler);
      }
    };
  }, []);

  const unreadTotal = useMemo(() => {
    if (!currentUserId) return 0;
    return conversations.reduce(
      (sum, conv) => sum + extractUnreadForUser(conv, currentUserId),
      0,
    );
  }, [conversations, currentUserId]);

  const refreshConversations = useCallback(async () => {
    if (!token || !currentUserId) {
      setConversations([]);
      return [];
    }
    const version = sessionVersionRef.current;
    setLoadingConversations(true);
    try {
      const data = await chatApi.getConversations();
      if (version !== sessionVersionRef.current) return [];
      const list = normalizeListResponse(data, 'conversations');
      setConversations(list);
      return list;
    } catch {
      return [];
    } finally {
      if (version === sessionVersionRef.current) {
        setLoadingConversations(false);
      }
    }
  }, [token, currentUserId]);

  const markRead = useCallback(
    async (conversationId) => {
      if (!conversationId || !currentUserId) return;
      const cid = String(conversationId);

      setConversations((prev) =>
        prev.map((conv) => {
          if (getConversationId(conv) !== cid) return conv;
          const nextCounts =
            conv.unreadCounts && typeof conv.unreadCounts === 'object'
              ? { ...conv.unreadCounts, [currentUserId]: 0 }
              : { [currentUserId]: 0 };
          return { ...conv, unreadCount: 0, unreadCounts: nextCounts };
        }),
      );

      try {
        await chatApi.markRead(cid);
      } catch {
        // Non-fatal
      }

      if (socketRef.current?.connected) {
        socketRef.current.emit('chat:read', { conversationId: cid });
      }
    },
    [currentUserId],
  );

  const fetchMessages = useCallback(async (conversationId) => {
    if (!conversationId) return [];
    const cid = String(conversationId);
    const version = sessionVersionRef.current;
    setLoadingMessages(true);
    try {
      const data = await chatApi.getMessages(cid, { limit: 50 });
      if (version !== sessionVersionRef.current) return [];
      const list = normalizeListResponse(data, 'messages');
      setMessagesByConversation((prev) => ({
        ...prev,
        [cid]: list,
      }));
      return list;
    } catch {
      return [];
    } finally {
      if (version === sessionVersionRef.current) {
        setLoadingMessages(false);
      }
    }
  }, []);

  const setActiveConversation = useCallback(
    async (conversationId) => {
      if (!conversationId) {
        setActiveConversationIdState(null);
        return;
      }
      const version = sessionVersionRef.current;
      const cid = String(conversationId);
      setActiveConversationIdState(cid);
      setIsOpen(true);
      setIsMinimized(false);
      await fetchMessages(cid);
      if (version !== sessionVersionRef.current) return;
      await markRead(cid);
    },
    [fetchMessages, markRead],
  );

  const clearTypingEntry = useCallback((cid, senderKey) => {
    const convMap = typingUsersRef.current.get(cid);
    if (!convMap) return;
    const entry = convMap.get(senderKey);
    if (entry?.timer) {
      window.clearTimeout(entry.timer);
    }
    convMap.delete(senderKey);
    if (convMap.size === 0) {
      typingUsersRef.current.delete(cid);
    }
    setTypingByConversation((prev) => ({
      ...prev,
      [cid]: formatTypingLabel(convMap),
    }));
  }, []);

  // Socket.IO lifecycle tied strictly to in-memory JWT access token
  useEffect(() => {
    sessionVersionRef.current += 1;

    if (!token || !currentUserId) {
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      typingUsersRef.current.forEach((convMap) => {
        convMap.forEach((entry) => {
          if (entry?.timer) window.clearTimeout(entry.timer);
        });
      });
      typingUsersRef.current.clear();
      setConversations([]);
      setActiveConversationIdState(null);
      setMessagesByConversation({});
      setTypingByConversation({});
      setOnlineUsers(new Set());
      setIsOpen(false);
      setIsMinimized(false);
      return undefined;
    }

    refreshConversations();

    const socket = io('/', {
      path: '/socket.io',
      auth: { token },
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    });
    socketRef.current = socket;

    // Attach any listeners already registered via subscribeSocketEvent
    const listenerRegistry = externalListenersRef.current;
    listenerRegistry.forEach((handlers, eventName) => {
      handlers.forEach((handler) => {
        socket.on(eventName, handler);
      });
    });

    const handleIncomingMessage = (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const message =
        payload.message && typeof payload.message === 'object' ? payload.message : payload;
      if (!message || typeof message !== 'object' || Array.isArray(message)) return;
      const cid = String(message.conversation || payload.conversationId || '');
      if (!cid) return;

      const msgId = String(message._id || message.id || '');
      const safeBody = typeof message.body === 'string' ? message.body : '';
      const previewText = safeBody || (message.imageFileId ? 'Photo' : '');

      setMessagesByConversation((prev) => {
        const existing = prev[cid] || [];
        if (msgId && existing.some((m) => String(m._id || m.id || '') === msgId)) {
          return prev;
        }
        return {
          ...prev,
          [cid]: [...existing, message],
        };
      });

      const senderId =
        message.sender && typeof message.sender === 'object'
          ? String(message.sender._id || message.sender.id || '')
          : String(message.sender || '');
      const isMine = senderId && senderId === currentUserId;
      const isViewing =
        activeConversationIdRef.current === cid &&
        (!isMinimizedRef.current || window.location.pathname === '/chat') &&
        (isOpenRef.current || window.location.pathname === '/chat');

      setConversations((prev) => {
        const exists = prev.some((c) => getConversationId(c) === cid);
        if (!exists) {
          refreshConversations();
          return prev;
        }
        const updated = prev.map((conv) => {
          if (getConversationId(conv) !== cid) return conv;
          const prevUnread = extractUnreadForUser(conv, currentUserId);
          const nextUnread = isMine || isViewing ? 0 : prevUnread + 1;
          const nextCounts =
            conv.unreadCounts && typeof conv.unreadCounts === 'object'
              ? { ...conv.unreadCounts, [currentUserId]: nextUnread }
              : { [currentUserId]: nextUnread };
          return {
            ...conv,
            lastMessageText: previewText || conv.lastMessageText,
            lastMessageSender: message.sender || conv.lastMessageSender,
            lastMessageAt:
              typeof message.createdAt === 'string'
                ? message.createdAt
                : new Date().toISOString(),
            unreadCount: nextUnread,
            unreadCounts: nextCounts,
          };
        });
        return [...updated].sort(
          (a, b) =>
            new Date(b.lastMessageAt || b.updatedAt || 0).getTime() -
            new Date(a.lastMessageAt || a.updatedAt || 0).getTime(),
        );
      });

      if (isViewing && !isMine) {
        markRead(cid);
      }

      if (senderId) {
        clearTypingEntry(cid, senderId);
      }
    };

    const handleTyping = (payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
      const cid = String(payload.conversationId || '');
      if (!cid) return;
      const senderId = String(payload.userId || payload.senderId || '');
      if (senderId && senderId === currentUserId) return;

      const isTyping = Boolean(payload.isTyping ?? payload.typing ?? true);
      const label =
        typeof payload.username === 'string' && payload.username.trim()
          ? payload.username.trim()
          : 'Someone';
      const senderKey = senderId || label;

      if (!isTyping) {
        clearTypingEntry(cid, senderKey);
        return;
      }

      if (!typingUsersRef.current.has(cid)) {
        typingUsersRef.current.set(cid, new Map());
      }
      const convMap = typingUsersRef.current.get(cid);
      const prevEntry = convMap.get(senderKey);
      if (prevEntry?.timer) {
        window.clearTimeout(prevEntry.timer);
      }

      const timer = window.setTimeout(() => {
        clearTypingEntry(cid, senderKey);
      }, 3500);

      convMap.set(senderKey, { username: label, timer });
      setTypingByConversation((prev) => ({
        ...prev,
        [cid]: formatTypingLabel(convMap),
      }));
    };

    const handleRead = (payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
      const cid = String(payload.conversationId || '');
      const readerId = String(payload.readByUserId || payload.userId || '');
      if (!cid) return;
      if (readerId === currentUserId) {
        setConversations((prev) =>
          prev.map((conv) => {
            if (getConversationId(conv) !== cid) return conv;
            const nextCounts =
              conv.unreadCounts && typeof conv.unreadCounts === 'object'
                ? { ...conv.unreadCounts, [currentUserId]: 0 }
                : { [currentUserId]: 0 };
            return { ...conv, unreadCount: 0, unreadCounts: nextCounts };
          }),
        );
      }
    };

    const handlePresence = (payload) => {
      if (!payload) return;
      if (Array.isArray(payload)) {
        setOnlineUsers(new Set(payload.filter((id) => typeof id === 'string' && id.trim())));
        return;
      }
      if (typeof payload !== 'object') return;
      if (Array.isArray(payload.onlineUserIds)) {
        setOnlineUsers(
          new Set(payload.onlineUserIds.filter((id) => typeof id === 'string' && id.trim())),
        );
        return;
      }
      if (Array.isArray(payload.users)) {
        setOnlineUsers(
          new Set(payload.users.filter((id) => typeof id === 'string' && id.trim())),
        );
        return;
      }
      if (typeof payload.userId === 'string' && payload.userId.trim()) {
        const uid = payload.userId.trim();
        const online = Boolean(payload.online ?? payload.status === 'online');
        setOnlineUsers((prev) => {
          const next = new Set(prev);
          if (online) next.add(uid);
          else next.delete(uid);
          return next;
        });
      }
    };

    const handleNewConversation = (payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
      const conversation =
        payload.conversation && typeof payload.conversation === 'object'
          ? payload.conversation
          : payload;
      if (!conversation || typeof conversation !== 'object' || Array.isArray(conversation)) return;
      const cid = getConversationId(conversation);
      if (!cid) return;

      setConversations((prev) => {
        const next = prev.some((c) => getConversationId(c) === cid)
          ? prev.map((c) => (getConversationId(c) === cid ? { ...c, ...conversation } : c))
          : [conversation, ...prev];
        return [...next].sort(
          (a, b) =>
            new Date(b.lastMessageAt || b.updatedAt || b.createdAt || 0).getTime() -
            new Date(a.lastMessageAt || a.updatedAt || a.createdAt || 0).getTime(),
        );
      });
    };

    const handleConnectError = (err) => {
      const code = err?.data?.code;
      if (code === 'INVALID_TOKEN' || code === 'AUTH_REQUIRED') {
        socket.disconnect();
        logout();
      }
    };

    socket.on('chat:message', handleIncomingMessage);
    socket.on('chat:conversation', handleNewConversation);
    socket.on('chat:typing', handleTyping);
    socket.on('chat:read', handleRead);
    socket.on('presence:update', handlePresence);
    socket.on('connect_error', handleConnectError);

    const typingMaps = typingUsersRef.current;

    return () => {
      typingMaps.forEach((convMap) => {
        convMap.forEach((entry) => {
          if (entry?.timer) window.clearTimeout(entry.timer);
        });
      });
      typingMaps.clear();
      listenerRegistry.forEach((handlers, eventName) => {
        handlers.forEach((handler) => {
          socket.off(eventName, handler);
        });
      });
      socket.off('chat:message', handleIncomingMessage);
      socket.off('chat:conversation', handleNewConversation);
      socket.off('chat:typing', handleTyping);
      socket.off('chat:read', handleRead);
      socket.off('presence:update', handlePresence);
      socket.off('connect_error', handleConnectError);
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [token, currentUserId, refreshConversations, markRead, logout, clearTypingEntry]);

  const openChat = useCallback(() => {
    if (!currentUserId) {
      openAuthModal('login');
      return;
    }
    setIsOpen(true);
    setIsMinimized(false);
    refreshConversations();
  }, [currentUserId, openAuthModal, refreshConversations]);

  const closeChat = useCallback(() => {
    setIsOpen(false);
    setIsMinimized(false);
  }, []);

  const toggleMinimize = useCallback(() => {
    setIsMinimized((prev) => !prev);
  }, []);

  const openChatWithUser = useCallback(
    async (username) => {
      if (!currentUserId) {
        openAuthModal('login');
        return null;
      }
      if (!username) return null;
      const version = sessionVersionRef.current;
      setIsOpen(true);
      setIsMinimized(false);
      const data = await chatApi.createOrGetConversation(username);
      if (version !== sessionVersionRef.current) return null;
      const conversation = data?.conversation || data;
      const cid = getConversationId(conversation);
      if (cid) {
        setConversations((prev) => {
          if (prev.some((c) => getConversationId(c) === cid)) return prev;
          return [conversation, ...prev];
        });
        await setActiveConversation(cid);
      }
      return conversation;
    },
    [currentUserId, openAuthModal, setActiveConversation],
  );

  const createGroupConversation = useCallback(
    async ({ name, participantUsernames }) => {
      if (!currentUserId) {
        openAuthModal('login');
        return null;
      }
      const version = sessionVersionRef.current;
      const cleanName = String(name || '').trim();
      const cleanMembers = Array.isArray(participantUsernames)
        ? participantUsernames.map((u) => String(u || '').trim()).filter(Boolean)
        : [];
      const data = await chatApi.createGroupConversation({
        name: cleanName,
        participantUsernames: cleanMembers,
      });
      if (version !== sessionVersionRef.current) return null;
      const conversation = data?.conversation || data;
      const cid = getConversationId(conversation);
      if (cid) {
        setConversations((prev) => {
          if (prev.some((c) => getConversationId(c) === cid)) {
            return prev.map((c) => (getConversationId(c) === cid ? conversation : c));
          }
          return [conversation, ...prev];
        });
        await setActiveConversation(cid);
      }
      return conversation;
    },
    [currentUserId, openAuthModal, setActiveConversation],
  );

  const sendMessage = useCallback(async (conversationId, body) => {
    const cid = String(conversationId || activeConversationIdRef.current || '');
    const text = String(body || '').trim();
    if (!cid || !text) return null;

    return new Promise((resolve, reject) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        reject(new Error('Chat connection unavailable. Please try again.'));
        return;
      }
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 6000);

      socket.emit('chat:send', { conversationId: cid, body: text }, (ack) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (ack?.error) {
          const errMsg =
            typeof ack.error === 'string'
              ? ack.error
              : typeof ack.error?.message === 'string'
                ? ack.error.message
                : 'Failed to send message';
          reject(new Error(errMsg));
          return;
        }
        resolve(ack?.message || ack || null);
      });
    });
  }, []);

  const sendImageMessage = useCallback(async (conversationId, { file, body = '' } = {}) => {
    const cid = String(conversationId || activeConversationIdRef.current || '');
    const trimmed = typeof body === 'string' ? body.trim() : '';
    if (!cid || (!file && !trimmed)) return null;

    const version = sessionVersionRef.current;
    const data = await chatApi.sendImageMessage(cid, { file, body: trimmed });
    if (version !== sessionVersionRef.current) return null;

    const message = data?.message || null;
    const updatedConv = data?.conversation || null;

    if (message) {
      const msgId = String(message._id || message.id || '');
      setMessagesByConversation((prev) => {
        const existing = prev[cid] || [];
        if (msgId && existing.some((m) => String(m._id || m.id || '') === msgId)) {
          return prev;
        }
        return {
          ...prev,
          [cid]: [...existing, message],
        };
      });
    }

    if (updatedConv) {
      const convId = getConversationId(updatedConv) || cid;
      setConversations((prev) => {
        const next = prev.some((c) => getConversationId(c) === convId)
          ? prev.map((c) => (getConversationId(c) === convId ? { ...c, ...updatedConv } : c))
          : [updatedConv, ...prev];
        return [...next].sort(
          (a, b) =>
            new Date(b.lastMessageAt || b.updatedAt || b.createdAt || 0).getTime() -
            new Date(a.lastMessageAt || a.updatedAt || a.createdAt || 0).getTime(),
        );
      });
    }

    return message;
  }, []);

  const emitTyping = useCallback((conversationId, isTyping = true) => {
    const cid = String(conversationId || activeConversationIdRef.current || '');
    if (!cid || !socketRef.current?.connected) return;
    socketRef.current.emit('chat:typing', { conversationId: cid, isTyping });
  }, []);

  const isUserOnline = useCallback(
    (userOrId) => {
      if (!userOrId) return false;
      const id =
        typeof userOrId === 'object'
          ? String(userOrId._id || userOrId.id || '')
          : String(userOrId);
      return Boolean(id && onlineUsers.has(id));
    },
    [onlineUsers],
  );

  const value = useMemo(
    () => ({
      conversations,
      activeConversationId,
      messagesByConversation,
      typingByConversation,
      onlineUsers,
      unreadTotal,
      isOpen,
      isMinimized,
      loadingConversations,
      loadingMessages,
      openChat,
      closeChat,
      toggleMinimize,
      setActiveConversation,
      openChatWithUser,
      createGroupConversation,
      sendMessage,
      sendImageMessage,
      emitTyping,
      markRead,
      refreshConversations,
      fetchMessages,
      isUserOnline,
      subscribeSocketEvent,
    }),
    [
      conversations,
      activeConversationId,
      messagesByConversation,
      typingByConversation,
      onlineUsers,
      unreadTotal,
      isOpen,
      isMinimized,
      loadingConversations,
      loadingMessages,
      openChat,
      closeChat,
      toggleMinimize,
      setActiveConversation,
      openChatWithUser,
      createGroupConversation,
      sendMessage,
      sendImageMessage,
      emitTyping,
      markRead,
      refreshConversations,
      fetchMessages,
      isUserOnline,
      subscribeSocketEvent,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) {
    throw new Error('useChat must be used within a ChatProvider');
  }
  return ctx;
}

export default ChatContext;
