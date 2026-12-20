import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ImagePlus,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import AppShell from '../components/layout/AppShell.jsx';
import Avatar from '../components/common/Avatar.jsx';
import Modal from '../components/common/Modal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  formatConversationTitle,
  getConversationMemberCount,
  useChat,
} from '../context/ChatContext.jsx';
import { useToast } from '../components/common/Toast.jsx';
import searchApi from '../api/searchApi.js';
import { extractApiError } from '../api/client.js';
import {
  ALLOWED_IMAGE_TYPES,
  formatShortTime,
  mediaUrl,
  validateImageFile,
} from '../components/common/formatUtils.js';

const MAX_MESSAGE_LENGTH = 2000;
const MAX_GROUP_NAME = 80;
const MAX_GROUP_SELECTED = 19;

function getEntityId(entity) {
  if (!entity) return '';
  if (typeof entity === 'string') return entity;
  return String(entity._id || entity.id || '');
}

function getOtherParticipant(conversation, currentUserId) {
  const participants = Array.isArray(conversation?.participants)
    ? conversation.participants
    : [];
  const other = participants.find((p) => {
    const pid = getEntityId(p);
    return pid && pid !== currentUserId;
  });
  if (other && typeof other === 'object') return other;
  return {
    _id: typeof other === 'string' ? other : '',
    username: 'Unknown',
    displayName: 'Unknown',
    avatarFileId: null,
  };
}

function getUnreadCount(conversation, currentUserId) {
  if (!conversation || !currentUserId) return 0;
  if (typeof conversation.unreadCount === 'number') return conversation.unreadCount;
  const counts = conversation.unreadCounts;
  if (!counts || typeof counts !== 'object') return 0;
  const val = Number(counts[currentUserId]);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function formatMessageClock(input) {
  if (!input) return '';
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function typingVerb(label) {
  if (!label) return 'is';
  return label.includes(' and ') || label.includes(' +') ? 'are' : 'is';
}

function GroupIcon({ size = 40 }) {
  const iconSize = Math.round(size * 0.48);
  return (
    <span
      aria-hidden="true"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        minWidth: `${size}px`,
        minHeight: `${size}px`,
        backgroundColor: 'var(--bg-selected)',
        color: 'var(--text-strong)',
      }}
      className="inline-flex shrink-0 items-center justify-center rounded-full"
    >
      <Users style={{ width: `${iconSize}px`, height: `${iconSize}px` }} strokeWidth={2} />
    </span>
  );
}

/**
 * Full-page 2-column real-time Chat workspace (`/chat`).
 * Supports 1:1 Direct Messages, Group Chats, live Socket.IO updates, presence, typing, and member drawer.
 */
export function ChatPage() {
  const { user, isAuthenticated, loading: authLoading, openAuthModal } = useAuth();
  const {
    conversations,
    activeConversationId,
    messagesByConversation,
    typingByConversation,
    unreadTotal,
    loadingConversations,
    loadingMessages,
    setActiveConversation,
    openChatWithUser,
    createGroupConversation,
    sendMessage,
    sendImageMessage,
    emitTyping,
    refreshConversations,
    isUserOnline,
  } = useChat();
  const { toast } = useToast();

  const currentUserId = user ? String(user._id || user.id || '') : '';
  const currentUsernameLower = String(user?.username || '').toLowerCase();

  const [filterQuery, setFilterQuery] = useState('');
  const [mobileShowThread, setMobileShowThread] = useState(Boolean(activeConversationId));
  const [membersOpen, setMembersOpen] = useState(false);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [composeKind, setComposeKind] = useState('direct'); // 'direct' | 'group'
  const [groupName, setGroupName] = useState('');
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [creating, setCreating] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingImageFile, setPendingImageFile] = useState(null);
  const [pendingImagePreview, setPendingImagePreview] = useState('');
  const [lightboxImage, setLightboxImage] = useState(null);

  const messagesEndRef = useRef(null);
  const composerRef = useRef(null);
  const imageInputRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const isTypingSentRef = useRef(false);

  const clearPendingImage = () => {
    setPendingImageFile(null);
    setPendingImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  };

  useEffect(() => {
    return () => {
      if (pendingImagePreview) URL.revokeObjectURL(pendingImagePreview);
    };
  }, [pendingImagePreview]);

  useEffect(() => {
    setPendingImageFile(null);
    setPendingImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  }, [activeConversationId]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshConversations();
    }
  }, [isAuthenticated, refreshConversations]);

  // Auto-select first conversation on desktop if none selected
  useEffect(() => {
    if (!isAuthenticated || activeConversationId || conversations.length === 0) return;
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      const firstId = getEntityId(conversations[0]);
      if (firstId) setActiveConversation(firstId);
    }
  }, [isAuthenticated, activeConversationId, conversations, setActiveConversation]);

  useEffect(() => {
    if (activeConversationId) {
      setMobileShowThread(true);
    }
  }, [activeConversationId]);

  const filteredConversations = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) => {
      const title = formatConversationTitle(conv, currentUserId).toLowerCase();
      const snippet = String(conv.lastMessageText || '').toLowerCase();
      return title.includes(q) || snippet.includes(q);
    });
  }, [conversations, filterQuery, currentUserId]);

  const activeConversation = useMemo(
    () => conversations.find((c) => getEntityId(c) === activeConversationId) || null,
    [conversations, activeConversationId],
  );

  const isActiveGroup = Boolean(activeConversation?.isGroup);
  const activeOtherUser = useMemo(
    () =>
      activeConversation && !isActiveGroup
        ? getOtherParticipant(activeConversation, currentUserId)
        : null,
    [activeConversation, isActiveGroup, currentUserId],
  );

  const activeParticipants = useMemo(
    () =>
      Array.isArray(activeConversation?.participants)
        ? activeConversation.participants.filter((p) => p && typeof p === 'object')
        : [],
    [activeConversation],
  );

  const activeMessages = useMemo(
    () => (activeConversationId ? messagesByConversation[activeConversationId] || [] : []),
    [activeConversationId, messagesByConversation],
  );

  const activeTypingLabel = activeConversationId
    ? typingByConversation[activeConversationId]
    : null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeConversationId, activeMessages.length, activeTypingLabel]);

  // Debounced user search inside modal
  useEffect(() => {
    if (!newModalOpen) return undefined;
    const trimmed = userSearchQuery.trim();
    if (!trimmed) {
      setUserSearchResults([]);
      setSearchingUsers(false);
      return undefined;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const data = await searchApi.search({
          q: trimmed,
          type: 'users',
          page: 1,
          limit: 10,
        });
        if (cancelled) return;
        const rawUsers = Array.isArray(data?.users)
          ? data.users
          : Array.isArray(data?.items)
            ? data.items
            : [];
        setUserSearchResults(
          rawUsers.filter(
            (u) =>
              u &&
              typeof u.username === 'string' &&
              u.username.toLowerCase() !== currentUsernameLower,
          ),
        );
      } catch {
        if (!cancelled) setUserSearchResults([]);
      } finally {
        if (!cancelled) setSearchingUsers(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [newModalOpen, userSearchQuery, currentUsernameLower]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
      }
    };
  }, []);

  const stopTypingSignal = (cid) => {
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingSentRef.current && cid) {
      emitTyping(cid, false);
      isTypingSentRef.current = false;
    }
  };

  const openNewModal = (kind = 'direct') => {
    setComposeKind(kind);
    setGroupName('');
    setSelectedMembers([]);
    setUserSearchQuery('');
    setUserSearchResults([]);
    setNewModalOpen(true);
  };

  const handleSelectConversation = (cid) => {
    stopTypingSignal(activeConversationId);
    setMembersOpen(false);
    setActiveConversation(cid);
    setMobileShowThread(true);
  };

  const handleDraftChange = (event) => {
    const val = event.target.value;
    if (val.length > MAX_MESSAGE_LENGTH) return;
    setDraft(val);

    if (!activeConversationId) return;
    if (!val.trim()) {
      stopTypingSignal(activeConversationId);
      return;
    }
    if (!isTypingSentRef.current) {
      emitTyping(activeConversationId, true);
      isTypingSentRef.current = true;
    }
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = window.setTimeout(() => {
      emitTyping(activeConversationId, false);
      isTypingSentRef.current = false;
      typingTimeoutRef.current = null;
    }, 2000);
  };

  const handleSelectImage = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const check = validateImageFile(file);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    setPendingImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return previewUrl;
    });
    setPendingImageFile(file);
  };

  const handleSend = async (event) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!activeConversationId || (!text && !pendingImageFile) || sending) return;

    setSending(true);
    stopTypingSignal(activeConversationId);
    try {
      if (pendingImageFile) {
        await sendImageMessage(activeConversationId, { file: pendingImageFile, body: text });
        clearPendingImage();
      } else {
        await sendMessage(activeConversationId, text);
      }
      setDraft('');
      composerRef.current?.focus();
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to send message.'));
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  const handleStartDirect = async (username) => {
    if (!username || creating) return;
    setCreating(true);
    try {
      await openChatWithUser(username);
      setNewModalOpen(false);
      setMobileShowThread(true);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to start conversation.'));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleMember = (candidate) => {
    if (!candidate?.username) return;
    const unameLower = candidate.username.toLowerCase();
    setSelectedMembers((prev) => {
      if (prev.some((m) => m.username.toLowerCase() === unameLower)) {
        return prev.filter((m) => m.username.toLowerCase() !== unameLower);
      }
      if (prev.length >= MAX_GROUP_SELECTED) {
        toast.info(`Maximum ${MAX_GROUP_SELECTED} participants allowed.`);
        return prev;
      }
      return [...prev, candidate];
    });
  };

  const handleCreateGroup = async (event) => {
    event?.preventDefault();
    if (creating) return;
    if (selectedMembers.length < 2) {
      toast.error('Please select at least 2 participants for a group chat.');
      return;
    }
    setCreating(true);
    try {
      await createGroupConversation({
        name: groupName.trim().slice(0, MAX_GROUP_NAME),
        participantUsernames: selectedMembers.map((m) => m.username),
      });
      toast.success('Group chat created');
      setNewModalOpen(false);
      setMobileShowThread(true);
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to create group chat.'));
    } finally {
      setCreating(false);
    }
  };

  if (authLoading) {
    return (
      <AppShell wide>
        <div className="flex items-center justify-center py-24 text-text-weak">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
        <Modal
        open={Boolean(lightboxImage)}
        onClose={() => setLightboxImage(null)}
        title="Image preview"
        maxWidth="760px"
      >
        {lightboxImage && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={lightboxImage.src}
              alt={lightboxImage.caption || 'Chat image preview'}
              className="max-h-[72vh] w-auto rounded-xl object-contain"
            />
            {lightboxImage.caption && (
              <p className="text-center text-[13px] text-text-default break-words">
                {lightboxImage.caption}
              </p>
            )}
          </div>
        )}
      </Modal>
    </AppShell>
    );
  }

  if (!isAuthenticated) {
    return (
      <AppShell wide>
        <div
          className="mx-auto my-10 flex max-w-[460px] flex-col items-center justify-center rounded-2xl px-6 py-12 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <MessageCircle className="h-12 w-12 text-text-weak" strokeWidth={1.6} />
          <h1 className="mt-3 text-[20px] font-bold text-text-strong">
            Log in to use Chat
          </h1>
          <p className="mt-1.5 text-[14px] text-text-weak">
            Send direct messages and create group chats in real time.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="shreddit-pill mt-5 h-10 px-6 text-[14px]"
            style={{
              backgroundColor: 'var(--brand-cta)',
              color: '#FFFFFF',
            }}
          >
            Log In
          </button>
        </div>
        <Modal
        open={Boolean(lightboxImage)}
        onClose={() => setLightboxImage(null)}
        title="Image preview"
        maxWidth="760px"
      >
        {lightboxImage && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={lightboxImage.src}
              alt={lightboxImage.caption || 'Chat image preview'}
              className="max-h-[72vh] w-auto rounded-xl object-contain"
            />
            {lightboxImage.caption && (
              <p className="text-center text-[13px] text-text-default break-words">
                {lightboxImage.caption}
              </p>
            )}
          </div>
        )}
      </Modal>
    </AppShell>
    );
  }

  const memberCount = activeConversation ? getConversationMemberCount(activeConversation) : 0;
  const activeTitle = activeConversation
    ? isActiveGroup
      ? formatConversationTitle(activeConversation, currentUserId)
      : activeOtherUser?.displayName || activeOtherUser?.username || 'Chat'
    : '';

  return (
    <AppShell wide>
      <section
        aria-label="Full page chat workspace"
        className="flex h-[calc(100vh-105px)] min-h-[520px] w-full overflow-hidden rounded-2xl"
        style={{
          backgroundColor: 'var(--bg-modal)',
          border: '1px solid var(--border-default)',
        }}
      >
        {/* Left pane: Conversation sidebar */}
        <aside
          className={`${
            mobileShowThread && activeConversationId ? 'hidden md:flex' : 'flex'
          } w-full shrink-0 flex-col md:w-[320px]`}
          style={{
            backgroundColor: 'var(--bg-weak)',
            borderRight: '1px solid var(--border-weak)',
          }}
        >
          <div
            className="flex h-14 shrink-0 items-center justify-between gap-2 px-4"
            style={{ borderBottom: '1px solid var(--border-weak)' }}
          >
            <div className="flex items-center gap-2">
              <h1 className="text-[18px] font-bold text-text-strong">Chats</h1>
              {unreadTotal > 0 && (
                <span
                  className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white"
                  style={{ backgroundColor: 'var(--brand-orange)' }}
                >
                  {unreadTotal > 99 ? '99+' : unreadTotal}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => openNewModal('direct')}
                title="New direct message"
                aria-label="New direct message"
                className="shreddit-icon-btn h-8 w-8"
              >
                <MessageSquarePlus className="h-4 w-4" strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => openNewModal('group')}
                title="New group chat"
                aria-label="New group chat"
                className="shreddit-icon-btn h-8 w-8"
              >
                <Users className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          </div>

          <div className="p-3">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-text-weak" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter conversations..."
                aria-label="Filter conversations"
                className="shreddit-input h-9 w-full rounded-full pl-9 pr-3 text-[13px]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 pb-3">
            {loadingConversations && conversations.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-text-weak">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                <p className="text-[14px] font-semibold text-text-strong">
                  {filterQuery.trim() ? 'No matching chats' : 'No conversations yet'}
                </p>
                <p className="mt-1 text-[12px] text-text-weak">
                  {filterQuery.trim()
                    ? 'Try another search term.'
                    : 'Start a direct message or group chat.'}
                </p>
                {!filterQuery.trim() && (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => openNewModal('direct')}
                      className="shreddit-pill h-8 px-3.5 text-[12px]"
                      style={{
                        backgroundColor: 'var(--brand-cta)',
                        color: '#FFFFFF',
                      }}
                    >
                      New DM
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewModal('group')}
                      className="shreddit-pill h-8 px-3.5 text-[12px]"
                      style={{
                        backgroundColor: 'var(--bg-pill)',
                        color: 'var(--text-strong)',
                      }}
                    >
                      New Group
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {filteredConversations.map((conv) => {
                  const cid = getEntityId(conv);
                  if (!cid) return null;
                  const isActive = cid === activeConversationId;
                  const isGroup = Boolean(conv.isGroup);
                  const other = isGroup ? null : getOtherParticipant(conv, currentUserId);
                  const title = isGroup
                    ? formatConversationTitle(conv, currentUserId)
                    : other?.displayName || other?.username || 'Chat';
                  const online = !isGroup && other ? isUserOnline(other) : false;
                  const unread = getUnreadCount(conv, currentUserId);
                  const snippet =
                    typeof conv.lastMessageText === 'string' && conv.lastMessageText
                      ? conv.lastMessageText
                      : isGroup
                        ? `${getConversationMemberCount(conv)} members`
                        : 'No messages yet';
                  const relTime = formatShortTime(conv.lastMessageAt || conv.updatedAt);

                  return (
                    <li key={cid}>
                      <button
                        type="button"
                        onClick={() => handleSelectConversation(cid)}
                        className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-bg-hover"
                        style={
                          isActive ? { backgroundColor: 'var(--bg-selected)' } : undefined
                        }
                      >
                        {isGroup ? (
                          <GroupIcon size={40} />
                        ) : (
                          <div className="relative shrink-0">
                            <Avatar
                              fileId={other?.avatarFileId}
                              name={other?.displayName || other?.username}
                              size={40}
                              kind="user"
                            />
                            {online && (
                              <span
                                aria-label="Online"
                                className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full"
                                style={{
                                  backgroundColor: 'var(--mod-green)',
                                  border: '2px solid var(--bg-weak)',
                                }}
                              />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-[13px] text-text-strong ${
                                unread > 0 ? 'font-bold' : 'font-semibold'
                              }`}
                            >
                              {title}
                            </span>
                            {relTime && (
                              <span className="shrink-0 text-[11px] text-text-weak">
                                {relTime}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-[12px] ${
                                unread > 0
                                  ? 'font-semibold text-text-strong'
                                  : 'text-text-weak'
                              }`}
                            >
                              {snippet}
                            </span>
                            {unread > 0 && (
                              <span
                                className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white"
                                style={{ backgroundColor: 'var(--brand-orange)' }}
                              >
                                {unread > 99 ? '99+' : unread}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Right pane: Active thread */}
        <div
          className={`${
            mobileShowThread && activeConversationId ? 'flex' : 'hidden md:flex'
          } min-w-0 flex-1 flex-col`}
        >
          {!activeConversation ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <MessageCircle className="h-12 w-12 text-text-weak" strokeWidth={1.5} />
              <h2 className="mt-3 text-[18px] font-bold text-text-strong">
                Select a conversation
              </h2>
              <p className="mt-1 max-w-[340px] text-[13px] text-text-weak">
                Pick a thread from the sidebar or start a new direct message or group chat.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openNewModal('direct')}
                  className="shreddit-pill h-9 px-4 text-[13px]"
                  style={{
                    backgroundColor: 'var(--brand-cta)',
                    color: '#FFFFFF',
                  }}
                >
                  <MessageSquarePlus className="h-4 w-4" />
                  <span>New Direct Message</span>
                </button>
                <button
                  type="button"
                  onClick={() => openNewModal('group')}
                  className="shreddit-pill h-9 px-4 text-[13px]"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    color: 'var(--text-strong)',
                  }}
                >
                  <Users className="h-4 w-4" />
                  <span>New Group Chat</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Thread header */}
              <header
                className="relative flex h-14 shrink-0 items-center justify-between gap-3 px-4"
                style={{ borderBottom: '1px solid var(--border-weak)' }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    aria-label="Back to conversation list"
                    className="shreddit-icon-btn h-8 w-8 md:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  {isActiveGroup ? (
                    <GroupIcon size={36} />
                  ) : (
                    <div className="relative shrink-0">
                      <Avatar
                        fileId={activeOtherUser?.avatarFileId}
                        name={activeOtherUser?.displayName || activeOtherUser?.username}
                        size={36}
                        kind="user"
                      />
                      {isUserOnline(activeOtherUser) && (
                        <span
                          aria-label="Online"
                          className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor: 'var(--mod-green)',
                            border: '2px solid var(--bg-modal)',
                          }}
                        />
                      )}
                    </div>
                  )}

                  <div className="min-w-0">
                    {!isActiveGroup && activeOtherUser?.username && activeOtherUser.username !== 'Unknown' ? (
                      <Link
                        to={`/u/${encodeURIComponent(activeOtherUser.username)}`}
                        className="block truncate text-[15px] font-bold text-text-strong hover:underline"
                      >
                        {activeTitle}
                      </Link>
                    ) : (
                      <h2 className="truncate text-[15px] font-bold text-text-strong">
                        {activeTitle}
                      </h2>
                    )}
                    <p className="text-[12px] text-text-weak">
                      {isActiveGroup
                        ? `${memberCount} members`
                        : isUserOnline(activeOtherUser)
                          ? 'Online now'
                          : activeOtherUser?.username
                            ? `u/${activeOtherUser.username}`
                            : 'Offline'}
                    </p>
                  </div>
                </div>

                {isActiveGroup && (
                  <button
                    type="button"
                    onClick={() => setMembersOpen((prev) => !prev)}
                    className="shreddit-pill h-8 px-3 text-[12px]"
                    style={{
                      backgroundColor: membersOpen ? 'var(--bg-selected)' : 'var(--bg-pill)',
                      color: 'var(--text-strong)',
                    }}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Members</span>
                  </button>
                )}

                {isActiveGroup && membersOpen && (
                  <div
                    className="absolute right-4 top-14 z-20 w-64 rounded-2xl p-3"
                    style={{
                      backgroundColor: 'var(--bg-modal)',
                      border: '1px solid var(--border-default)',
                      boxShadow: 'var(--shadow-popover)',
                    }}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[12px] font-bold uppercase tracking-wide text-text-weak">
                        Members ({activeParticipants.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setMembersOpen(false)}
                        aria-label="Close members list"
                        className="shreddit-icon-btn h-6 w-6"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                      {activeParticipants.map((member) => (
                        <li key={getEntityId(member) || member.username}>
                          <Link
                            to={`/u/${encodeURIComponent(member.username || '')}`}
                            onClick={() => setMembersOpen(false)}
                            className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-bg-hover"
                          >
                            <div className="relative shrink-0">
                              <Avatar
                                fileId={member.avatarFileId}
                                name={member.displayName || member.username}
                                size={28}
                                kind="user"
                              />
                              {isUserOnline(member) && (
                                <span
                                  className="absolute bottom-0 right-0 h-2 w-2 rounded-full"
                                  style={{
                                    backgroundColor: 'var(--mod-green)',
                                    border: '1.5px solid var(--bg-modal)',
                                  }}
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-semibold text-text-strong">
                                {member.displayName || member.username}
                              </p>
                              <p className="truncate text-[11px] text-text-weak">
                                u/{member.username}
                              </p>
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </header>

              {/* Messages pane */}
              <div className="flex-1 overflow-y-auto px-4 py-4">
                {loadingMessages && activeMessages.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-text-weak">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                ) : activeMessages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    {isActiveGroup ? (
                      <GroupIcon size={56} />
                    ) : (
                      <Avatar
                        fileId={activeOtherUser?.avatarFileId}
                        name={activeOtherUser?.displayName || activeOtherUser?.username}
                        size={56}
                        kind="user"
                      />
                    )}
                    <p className="mt-3 text-[16px] font-bold text-text-strong">
                      {activeTitle}
                    </p>
                    <p className="mt-1 text-[13px] text-text-weak">
                      This is the beginning of your conversation.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {activeMessages.map((msg, idx) => {
                      const msgKey = getEntityId(msg) || `msg-${idx}`;
                      const senderObj =
                        msg?.sender && typeof msg.sender === 'object' ? msg.sender : null;
                      const senderId = getEntityId(msg?.sender);
                      const isMine = Boolean(currentUserId && senderId === currentUserId);
                      const senderLabel = senderObj?.username || '';
                      const bodyText = typeof msg?.body === 'string' ? msg.body : '';
                      const imgSrc = msg?.imageFileId ? mediaUrl(msg.imageFileId) : '';
                      const timeLabel = formatMessageClock(msg?.createdAt);

                      return (
                        <div
                          key={msgKey}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          {!isMine && isActiveGroup && senderLabel && (
                            <span className="mb-0.5 px-8 text-[11px] font-semibold text-text-weak">
                              u/{senderLabel}
                            </span>
                          )}
                          <div className="flex max-w-[78%] items-end gap-2">
                            {!isMine && isActiveGroup && (
                              <Avatar
                                fileId={senderObj?.avatarFileId}
                                name={senderObj?.displayName || senderLabel || 'U'}
                                size={26}
                                kind="user"
                              />
                            )}
                            <div
                              className={`whitespace-pre-wrap break-words rounded-2xl text-[14px] leading-snug ${
                                imgSrc ? 'p-1.5' : 'px-4 py-2'
                              }`}
                              style={
                                isMine
                                  ? {
                                      backgroundColor: 'var(--btn-primary-bg)',
                                      color: 'var(--btn-primary-text)',
                                      borderBottomRightRadius: '4px',
                                    }
                                  : {
                                      backgroundColor: 'var(--bg-pill)',
                                      color: 'var(--text-strong)',
                                      borderBottomLeftRadius: '4px',
                                    }
                              }
                            >
                              {imgSrc && (
                                <button
                                  type="button"
                                  onClick={() => setLightboxImage({ src: imgSrc, caption: bodyText })}
                                  aria-label="Open full-size image"
                                  className="block overflow-hidden rounded-xl focus:outline-none"
                                >
                                  <img
                                    src={imgSrc}
                                    alt={bodyText || 'Chat image'}
                                    loading="lazy"
                                    className="max-h-[240px] max-w-[220px] rounded-xl object-contain"
                                  />
                                </button>
                              )}
                              {bodyText && (
                                <p className={imgSrc ? 'px-2.5 pt-1.5 pb-0.5' : ''}>{bodyText}</p>
                              )}
                            </div>
                          </div>
                          {timeLabel && (
                            <span
                              className={`mt-0.5 text-[11px] text-text-weak ${
                                !isMine && isActiveGroup ? 'px-8' : 'px-1'
                              }`}
                            >
                              {timeLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeTypingLabel && (
                  <div className="mt-3 flex items-center gap-1.5 text-[12px] italic text-text-weak">
                    <span className="inline-flex gap-0.5" aria-hidden="true">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-weak [animation-delay:-0.2s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-weak [animation-delay:-0.1s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-weak" />
                    </span>
                    <span>
                      {activeTypingLabel} {typingVerb(activeTypingLabel)} typing...
                    </span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              {pendingImageFile && pendingImagePreview && (
                <div
                  className="flex shrink-0 items-center gap-3 px-4 py-2"
                  style={{
                    backgroundColor: 'var(--bg-weak)',
                    borderTop: '1px solid var(--border-weak)',
                  }}
                >
                  <img
                    src={pendingImagePreview}
                    alt="Selected image preview"
                    className="h-12 w-12 shrink-0 rounded-lg object-cover"
                    style={{ border: '1px solid var(--border-default)' }}
                  />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-text-strong">
                    {pendingImageFile.name}
                  </span>
                  <button
                    type="button"
                    onClick={clearPendingImage}
                    aria-label="Remove selected image"
                    className="shreddit-icon-btn h-7 w-7 shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              <form
                onSubmit={handleSend}
                className="flex shrink-0 items-end gap-2.5 px-4 py-3"
                style={{ borderTop: '1px solid var(--border-weak)' }}
              >
                <input
                  ref={imageInputRef}
                  type="file"
                  accept={ALLOWED_IMAGE_TYPES.join(',')}
                  className="hidden"
                  onChange={handleSelectImage}
                />
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={sending}
                  aria-label="Attach image"
                  title="Send image"
                  className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full text-text-strong transition-colors hover:bg-bg-hover disabled:opacity-40"
                  style={{ backgroundColor: 'var(--bg-pill)' }}
                >
                  <ImagePlus className="h-4 w-4" strokeWidth={2} />
                </button>
                <div className="relative flex-1">
                  <textarea
                    ref={composerRef}
                    value={draft}
                    onChange={handleDraftChange}
                    onKeyDown={handleComposerKeyDown}
                    rows={1}
                    placeholder={
                      pendingImageFile ? 'Add a caption (optional)...' : 'Write a message...'
                    }
                    aria-label="Type a chat message"
                    className="shreddit-input max-h-28 min-h-[42px] w-full resize-none rounded-full px-4 py-2.5 text-[14px] leading-snug"
                  />
                  {draft.length > 1800 && (
                    <span className="absolute -top-5 right-3 text-[11px] text-text-weak">
                      {draft.length}/{MAX_MESSAGE_LENGTH}
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={(!draft.trim() && !pendingImageFile) || sending}
                  aria-label="Send message"
                  className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--brand-cta)',
                    color: '#FFFFFF',
                  }}
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" strokeWidth={2.2} />
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      </section>

      {/* New Direct / Group Chat Modal */}
      <Modal
        open={newModalOpen}
        onClose={() => !creating && setNewModalOpen(false)}
        title={composeKind === 'group' ? 'New group chat' : 'New direct message'}
        maxWidth="460px"
      >
        <div className="flex flex-col gap-3">
          <div
            className="flex items-center gap-1 rounded-full p-1"
            style={{ backgroundColor: 'var(--bg-pill)' }}
          >
            {[
              { id: 'direct', label: 'Direct Message' },
              { id: 'group', label: 'Group Chat' },
            ].map((mode) => {
              const active = composeKind === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setComposeKind(mode.id)}
                  className="shreddit-pill h-8 flex-1 text-[13px]"
                  style={{
                    backgroundColor: active ? 'var(--bg-modal)' : 'transparent',
                    color: active ? 'var(--text-strong)' : 'var(--text-weak)',
                  }}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          {composeKind === 'group' && (
            <>
              <input
                type="text"
                value={groupName}
                maxLength={MAX_GROUP_NAME}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group name (optional)"
                aria-label="Group name"
                className="shreddit-input h-10 w-full rounded-xl px-3.5 text-[14px]"
              />
              {selectedMembers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedMembers.map((m) => (
                    <span
                      key={m.username}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-selected)',
                        color: 'var(--text-strong)',
                      }}
                    >
                      <span>u/{m.username}</span>
                      <button
                        type="button"
                        onClick={() => handleToggleMember(m)}
                        aria-label={`Remove u/${m.username}`}
                        className="hover:opacity-75"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-text-weak" />
            <input
              type="text"
              value={userSearchQuery}
              onChange={(e) => setUserSearchQuery(e.target.value)}
              placeholder="Search users by username..."
              aria-label="Search users"
              className="shreddit-input h-10 w-full rounded-full pl-9 pr-3 text-[14px]"
            />
          </div>

          <div className="max-h-64 min-h-[140px] overflow-y-auto">
            {!userSearchQuery.trim() ? (
              <p className="py-10 text-center text-[13px] text-text-weak">
                {composeKind === 'group'
                  ? 'Type a username to add at least 2 participants.'
                  : 'Type a username to start a conversation.'}
              </p>
            ) : searchingUsers ? (
              <div className="flex items-center justify-center py-10 text-text-weak">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : userSearchResults.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-text-weak">
                No users found for &ldquo;{userSearchQuery.trim()}&rdquo;
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {userSearchResults.map((candidate) => {
                  const isSelected = selectedMembers.some(
                    (m) => m.username.toLowerCase() === candidate.username.toLowerCase(),
                  );
                  return (
                    <li key={getEntityId(candidate) || candidate.username}>
                      <button
                        type="button"
                        onClick={() =>
                          composeKind === 'group'
                            ? handleToggleMember(candidate)
                            : handleStartDirect(candidate.username)
                        }
                        disabled={composeKind === 'direct' && creating}
                        className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-bg-hover disabled:opacity-60"
                      >
                        <Avatar
                          fileId={candidate.avatarFileId}
                          name={candidate.displayName || candidate.username}
                          size={36}
                          kind="user"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-text-strong">
                            {candidate.displayName || candidate.username}
                          </p>
                          <p className="truncate text-[12px] text-text-weak">
                            u/{candidate.username}
                          </p>
                        </div>
                        {composeKind === 'group' && (
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                            style={{
                              backgroundColor: isSelected
                                ? 'var(--brand-cta)'
                                : 'var(--bg-pill)',
                              color: isSelected ? '#FFFFFF' : 'var(--text-weak)',
                            }}
                          >
                            {isSelected && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {composeKind === 'group' && (
            <button
              type="button"
              onClick={handleCreateGroup}
              disabled={selectedMembers.length < 2 || creating}
              className="shreddit-pill h-10 w-full px-5 text-[14px] disabled:opacity-50"
              style={{
                backgroundColor: 'var(--brand-cta)',
                color: '#FFFFFF',
              }}
            >
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {creating
                  ? 'Creating group...'
                  : `Create group (${selectedMembers.length} selected)`}
              </span>
            </button>
          )}
        </div>
      </Modal>
      <Modal
        open={Boolean(lightboxImage)}
        onClose={() => setLightboxImage(null)}
        title="Image preview"
        maxWidth="760px"
      >
        {lightboxImage && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={lightboxImage.src}
              alt={lightboxImage.caption || 'Chat image preview'}
              className="max-h-[72vh] w-auto rounded-xl object-contain"
            />
            {lightboxImage.caption && (
              <p className="text-center text-[13px] text-text-default break-words">
                {lightboxImage.caption}
              </p>
            )}
          </div>
        )}
      </Modal>
    </AppShell>
  );
}

export default ChatPage;
