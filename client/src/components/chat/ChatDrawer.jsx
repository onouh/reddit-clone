import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ExternalLink,
  ImagePlus,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Minus,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  formatConversationTitle,
  getConversationMemberCount,
  useChat,
} from '../../context/ChatContext.jsx';
import Avatar from '../common/Avatar.jsx';
import Modal from '../common/Modal.jsx';
import { useToast } from '../common/Toast.jsx';
import searchApi from '../../api/searchApi.js';
import { extractApiError } from '../../api/client.js';
import {
  ALLOWED_IMAGE_TYPES,
  formatShortTime,
  mediaUrl,
  validateImageFile,
} from '../common/formatUtils.js';

const MAX_MESSAGE_LENGTH = 2000;
const MAX_GROUP_NAME = 80;
const MAX_GROUP_SELECTED = 19; // + creator = 20 max total participants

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
  if (conversation?.otherUser && typeof conversation.otherUser === 'object') {
    return conversation.otherUser;
  }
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

function GroupBadge({ size = 40 }) {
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
 * Floating bottom-right Reddit-style real-time chat drawer (380x500px).
 * Supports 1:1 Direct Messages, Group Chats, live presence/typing, and pop-out to `/chat`.
 */
export function ChatDrawer() {
  const location = useLocation();
  const { user, isAuthenticated } = useAuth();
  const {
    conversations,
    activeConversationId,
    messagesByConversation,
    typingByConversation,
    unreadTotal,
    isOpen,
    isMinimized,
    loadingConversations,
    loadingMessages,
    closeChat,
    toggleMinimize,
    setActiveConversation,
    openChatWithUser,
    createGroupConversation,
    sendMessage,
    sendImageMessage,
    emitTyping,
    isUserOnline,
  } = useChat();
  const { toast } = useToast();

  const currentUserId = user ? String(user._id || user.id || '') : '';
  const currentUsernameLower = String(user?.username || '').toLowerCase();

  const [newChatMode, setNewChatMode] = useState(false);
  const [composeKind, setComposeKind] = useState('direct'); // 'direct' | 'group'
  const [groupName, setGroupName] = useState('');
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [startingUser, setStartingUser] = useState('');

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingImageFile, setPendingImageFile] = useState(null);
  const [pendingImagePreview, setPendingImagePreview] = useState('');
  const [lightboxImage, setLightboxImage] = useState(null);
  const [inboxFilter, setInboxFilter] = useState('all'); // 'all' | 'direct' | 'group' | 'unread'

  const filteredConversations = useMemo(() => {
    return conversations.filter((conv) => {
      if (inboxFilter === 'direct') return !conv.isGroup;
      if (inboxFilter === 'group') return Boolean(conv.isGroup);
      if (inboxFilter === 'unread') return getUnreadCount(conv, currentUserId) > 0;
      return true;
    });
  }, [conversations, inboxFilter, currentUserId]);

  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const isTypingSentRef = useRef(false);
  const searchInputRef = useRef(null);
  const composerRef = useRef(null);
  const imageInputRef = useRef(null);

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

  const activeMessages = useMemo(
    () => (activeConversationId ? messagesByConversation[activeConversationId] || [] : []),
    [activeConversationId, messagesByConversation],
  );

  const activeTypingLabel = activeConversationId
    ? typingByConversation[activeConversationId]
    : null;

  useEffect(() => {
    if (activeConversationId) {
      setNewChatMode(false);
    }
  }, [activeConversationId]);

  useEffect(() => {
    if (!isOpen || !isAuthenticated) {
      setNewChatMode(false);
      setComposeKind('direct');
      setGroupName('');
      setSelectedMembers([]);
      setSearchQuery('');
      setSearchResults([]);
      setDraft('');
      clearPendingImage();
      setLightboxImage(null);
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      isTypingSentRef.current = false;
    }
  }, [isOpen, isAuthenticated]);

  useEffect(() => {
    if (isOpen && !isMinimized && newChatMode) {
      const timer = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isOpen, isMinimized, newChatMode, composeKind]);

  useEffect(() => {
    if (!isOpen || isMinimized || !activeConversationId || newChatMode) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [
    isOpen,
    isMinimized,
    activeConversationId,
    newChatMode,
    activeMessages.length,
    activeTypingLabel,
  ]);

  // Debounced username search for Direct & Group creation
  useEffect(() => {
    if (!newChatMode || !isOpen || isMinimized) return undefined;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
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
          limit: 8,
        });
        if (cancelled) return;
        const rawUsers = Array.isArray(data?.users)
          ? data.users
          : Array.isArray(data?.items)
            ? data.items
            : [];
        const filtered = rawUsers.filter(
          (u) =>
            u &&
            typeof u.username === 'string' &&
            u.username.toLowerCase() !== currentUsernameLower,
        );
        setSearchResults(filtered);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearchingUsers(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, newChatMode, isOpen, isMinimized, currentUsernameLower]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
      }
    };
  }, []);

  // Avoid duplicate floating drawer when user is inside the full-page /chat workspace
  if (!isAuthenticated || !isOpen || location.pathname === '/chat') return null;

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

  const resetComposeState = () => {
    setNewChatMode(false);
    setComposeKind('direct');
    setGroupName('');
    setSelectedMembers([]);
    setSearchQuery('');
    setSearchResults([]);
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

  const handleStartDirectChat = async (username) => {
    if (!username || startingUser) return;
    setStartingUser(username);
    try {
      await openChatWithUser(username);
      resetComposeState();
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to start conversation.'));
    } finally {
      setStartingUser('');
    }
  };

  const handleToggleGroupMember = (candidate) => {
    if (!candidate?.username) return;
    const unameLower = candidate.username.toLowerCase();
    setSelectedMembers((prev) => {
      const exists = prev.some((m) => m.username.toLowerCase() === unameLower);
      if (exists) {
        return prev.filter((m) => m.username.toLowerCase() !== unameLower);
      }
      if (prev.length >= MAX_GROUP_SELECTED) {
        toast.info(`You can add up to ${MAX_GROUP_SELECTED} participants.`);
        return prev;
      }
      return [...prev, candidate];
    });
  };

  const handleCreateGroup = async (event) => {
    event?.preventDefault();
    if (creatingGroup) return;
    if (selectedMembers.length < 2) {
      toast.error('Select at least 2 people to create a group chat.');
      return;
    }
    setCreatingGroup(true);
    try {
      const trimmedName = groupName.trim().slice(0, MAX_GROUP_NAME);
      await createGroupConversation({
        name: trimmedName,
        participantUsernames: selectedMembers.map((m) => m.username),
      });
      toast.success('Group chat created');
      resetComposeState();
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to create group chat.'));
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleBack = () => {
    stopTypingSignal(activeConversationId);
    if (newChatMode) {
      resetComposeState();
    } else {
      setActiveConversation(null);
    }
  };

  const inThread = Boolean(activeConversationId && !newChatMode);
  const memberCount = activeConversation ? getConversationMemberCount(activeConversation) : 0;
  const headerTitle = newChatMode
    ? composeKind === 'group'
      ? 'New group chat'
      : 'New chat'
    : inThread && activeConversation
      ? isActiveGroup
        ? formatConversationTitle(activeConversation, currentUserId)
        : activeOtherUser?.displayName || activeOtherUser?.username || 'Chat'
      : 'Chat';

  return (
    <aside
      aria-label="Live chat drawer"
      style={{
        height: isMinimized ? '48px' : '506px',
        maxHeight: 'calc(100vh - 72px)',
        backgroundColor: 'var(--bg-modal)',
        border: '1px solid var(--border-default)',
        borderBottom: 'none',
        boxShadow: 'var(--shadow-drawer)',
      }}
      className={`fixed bottom-0 right-2 z-40 flex flex-col overflow-hidden rounded-t-2xl transition-[height,width] duration-150 sm:right-5 max-w-[calc(100vw-16px)] ${
        isMinimized ? 'w-[300px]' : 'w-[380px] md:w-[620px]'
      }`}
    >
      {/* Header */}
      <header
        className="flex h-12 shrink-0 items-center justify-between gap-2 px-3"
        style={{
          backgroundColor: 'var(--bg-weak)',
          borderBottom: isMinimized ? 'none' : '1px solid var(--border-weak)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {(newChatMode || inThread) && !isMinimized && (
            <button
              type="button"
              onClick={handleBack}
              aria-label="Back to conversations"
              className="shreddit-icon-btn h-8 w-8 shrink-0"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2.2} />
            </button>
          )}

          {inThread && !isMinimized && (
            isActiveGroup ? (
              <GroupBadge size={26} />
            ) : activeOtherUser ? (
              <div className="relative shrink-0">
                <Avatar
                  fileId={activeOtherUser.avatarFileId}
                  name={activeOtherUser.displayName || activeOtherUser.username}
                  size={26}
                  kind="user"
                />
                {isUserOnline(activeOtherUser) && (
                  <span
                    aria-label="Online"
                    className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full"
                    style={{
                      backgroundColor: 'var(--mod-green)',
                      border: '2px solid var(--bg-weak)',
                    }}
                  />
                )}
              </div>
            ) : null
          )}

          {inThread && !isActiveGroup && activeOtherUser && !isMinimized && activeOtherUser.username && activeOtherUser.username !== 'Unknown' ? (
            <Link
              to={`/u/${encodeURIComponent(activeOtherUser.username)}`}
              className="flex min-w-0 items-center gap-1.5 text-left hover:underline"
            >
              <span className="truncate text-[14px] font-bold text-text-strong">
                {headerTitle}
              </span>
              <span className="hidden truncate text-[12px] text-text-weak sm:inline">
                u/{activeOtherUser.username}
              </span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (isMinimized) toggleMinimize();
              }}
              className="flex min-w-0 items-center gap-2 text-left"
            >
              <span className="truncate text-[14px] font-bold text-text-strong">
                {headerTitle}
              </span>
              {inThread && isActiveGroup && !isMinimized && memberCount > 0 && (
                <span className="shrink-0 text-[11px] font-medium text-text-weak">
                  {memberCount} members
                </span>
              )}
              {isMinimized && unreadTotal > 0 && (
                <span
                  className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white"
                  style={{ backgroundColor: 'var(--brand-orange)' }}
                >
                  {unreadTotal > 99 ? '99+' : unreadTotal}
                </span>
              )}
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {!isMinimized && !newChatMode && !inThread && (
            <button
              type="button"
              onClick={() => {
                setActiveConversation(null);
                setComposeKind('direct');
                setNewChatMode(true);
              }}
              aria-label="Start new chat"
              title="New chat"
              className="shreddit-icon-btn h-8 w-8"
            >
              <MessageSquarePlus className="h-4 w-4" strokeWidth={2} />
            </button>
          )}

          <Link
            to="/chat"
            aria-label="Open full page chat"
            title="Open full page"
            className="shreddit-icon-btn h-8 w-8"
          >
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={2.2} />
          </Link>

          <button
            type="button"
            onClick={toggleMinimize}
            aria-label={isMinimized ? 'Expand chat' : 'Minimize chat'}
            title={isMinimized ? 'Expand' : 'Minimize'}
            className="shreddit-icon-btn h-8 w-8"
          >
            {isMinimized ? (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={2.2} />
            ) : (
              <Minus className="h-4 w-4" strokeWidth={2.2} />
            )}
          </button>

          <button
            type="button"
            onClick={closeChat}
            aria-label="Close chat"
            title="Close"
            className="shreddit-icon-btn h-8 w-8"
          >
            <X className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>
      </header>

      {/* Body */}
      {!isMinimized && (
        <div className="flex min-h-0 flex-1 flex-col">
          {newChatMode ? (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Direct vs Group pill toggle */}
              <div
                className="flex flex-col gap-2.5 p-3"
                style={{ borderBottom: '1px solid var(--border-weak)' }}
              >
                <div className="flex items-center gap-1.5 rounded-full p-1" style={{ backgroundColor: 'var(--bg-pill)' }}>
                  {[
                    { id: 'direct', label: 'Direct' },
                    { id: 'group', label: 'Group' },
                  ].map((mode) => {
                    const active = composeKind === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          setComposeKind(mode.id);
                          setSearchQuery('');
                          setSearchResults([]);
                        }}
                        className="shreddit-pill h-7 flex-1 text-[12px]"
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
                      aria-label="Group chat name"
                      className="shreddit-input h-9 w-full rounded-xl px-3 text-[13px]"
                    />
                    {selectedMembers.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedMembers.map((m) => (
                          <span
                            key={m.username}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                            style={{
                              backgroundColor: 'var(--bg-selected)',
                              color: 'var(--text-strong)',
                            }}
                          >
                            <span>u/{m.username}</span>
                            <button
                              type="button"
                              onClick={() => handleToggleGroupMember(m)}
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
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      composeKind === 'group'
                        ? 'Add people by username...'
                        : 'Search username...'
                    }
                    aria-label="Search users to chat with"
                    className="shreddit-input h-9 w-full rounded-full pl-9 pr-3 text-[13px]"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2">
                {!searchQuery.trim() ? (
                  <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                    {composeKind === 'group' ? (
                      <Users className="h-8 w-8 text-text-weak" strokeWidth={1.6} />
                    ) : (
                      <MessageSquarePlus className="h-8 w-8 text-text-weak" strokeWidth={1.6} />
                    )}
                    <p className="mt-2 text-[13px] font-semibold text-text-strong">
                      {composeKind === 'group'
                        ? 'Add 2+ members'
                        : 'Find someone to message'}
                    </p>
                    <p className="mt-1 text-[12px] text-text-weak">
                      {composeKind === 'group'
                        ? 'Search usernames above to include them in your group chat.'
                        : 'Type a username above to start a direct conversation.'}
                    </p>
                  </div>
                ) : searchingUsers ? (
                  <div className="flex items-center justify-center py-8 text-text-weak">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                ) : searchResults.length === 0 ? (
                  <p className="py-8 text-center text-[13px] text-text-weak">
                    No users found for &ldquo;{searchQuery.trim()}&rdquo;
                  </p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {searchResults.map((candidate) => {
                      const online = isUserOnline(candidate);
                      const isStarting = startingUser === candidate.username;
                      const isSelected = selectedMembers.some(
                        (m) => m.username.toLowerCase() === candidate.username.toLowerCase(),
                      );
                      return (
                        <li key={getEntityId(candidate) || candidate.username}>
                          <button
                            type="button"
                            onClick={() =>
                              composeKind === 'group'
                                ? handleToggleGroupMember(candidate)
                                : handleStartDirectChat(candidate.username)
                            }
                            disabled={composeKind === 'direct' && Boolean(startingUser)}
                            className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-bg-hover disabled:opacity-60"
                          >
                            <div className="relative shrink-0">
                              <Avatar
                                fileId={candidate.avatarFileId}
                                name={candidate.displayName || candidate.username}
                                size={36}
                                kind="user"
                              />
                              {online && (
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
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-semibold text-text-strong">
                                {candidate.displayName || candidate.username}
                              </p>
                              <p className="truncate text-[12px] text-text-weak">
                                u/{candidate.username}
                              </p>
                            </div>
                            {composeKind === 'group' ? (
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
                            ) : (
                              isStarting && (
                                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-text-weak" />
                              )
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {composeKind === 'group' && (
                <div
                  className="shrink-0 p-3"
                  style={{ borderTop: '1px solid var(--border-weak)' }}
                >
                  <button
                    type="button"
                    onClick={handleCreateGroup}
                    disabled={selectedMembers.length < 2 || creatingGroup}
                    className="shreddit-pill h-9 w-full px-4 text-[13px] disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--brand-cta)',
                      color: '#FFFFFF',
                    }}
                  >
                    {creatingGroup && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>
                      {creatingGroup
                        ? 'Creating...'
                        : `Create group (${selectedMembers.length} selected)`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          ) : inThread ? (
            /* Active conversation thread */
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto px-3 py-3">
                {loadingMessages && activeMessages.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-text-weak">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                ) : activeMessages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                    {isActiveGroup ? (
                      <GroupBadge size={48} />
                    ) : activeOtherUser ? (
                      <Avatar
                        fileId={activeOtherUser.avatarFileId}
                        name={activeOtherUser.displayName || activeOtherUser.username}
                        size={48}
                        kind="user"
                      />
                    ) : null}
                    <p className="mt-2.5 text-[14px] font-bold text-text-strong">
                      {headerTitle}
                    </p>
                    <p className="mt-0.5 text-[12px] text-text-weak">
                      Say hello to start the conversation!
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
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
                            <span className="mb-0.5 px-1 text-[11px] font-semibold text-text-weak">
                              u/{senderLabel}
                            </span>
                          )}
                          <div className="flex max-w-[85%] items-end gap-1.5">
                            {!isMine && isActiveGroup && (
                              <Avatar
                                fileId={senderObj?.avatarFileId}
                                name={senderObj?.displayName || senderLabel || 'U'}
                                size={22}
                                kind="user"
                              />
                            )}
                            <div
                              className={`whitespace-pre-wrap break-words rounded-2xl text-[13px] leading-snug ${
                                imgSrc ? 'p-1.5' : 'px-3.5 py-2'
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
                                <p className={imgSrc ? 'px-2 pt-1.5 pb-0.5' : ''}>{bodyText}</p>
                              )}
                            </div>
                          </div>
                          {timeLabel && (
                            <span className="mt-0.5 px-1 text-[10px] text-text-weak">
                              {timeLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeTypingLabel && (
                  <div className="mt-2 flex items-center gap-1.5 text-[12px] italic text-text-weak">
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

              {pendingImageFile && pendingImagePreview && (
                <div
                  className="flex shrink-0 items-center gap-2.5 px-3 py-2"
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
                  <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-text-strong">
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
                className="flex shrink-0 items-end gap-2 px-3 py-2.5"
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
                  className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-text-strong transition-colors hover:bg-bg-hover disabled:opacity-40"
                  style={{ backgroundColor: 'var(--bg-pill)' }}
                >
                  <ImagePlus className="h-4 w-4" strokeWidth={2} />
                </button>
                <textarea
                  ref={composerRef}
                  value={draft}
                  onChange={handleDraftChange}
                  onKeyDown={handleComposerKeyDown}
                  rows={1}
                  placeholder={pendingImageFile ? 'Add a caption (optional)' : 'Message'}
                  aria-label="Type a chat message"
                  className="shreddit-input max-h-24 min-h-[38px] flex-1 resize-none rounded-full px-4 py-2 text-[13px] leading-snug"
                />
                <button
                  type="submit"
                  disabled={(!draft.trim() && !pendingImageFile) || sending}
                  aria-label="Send message"
                  className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40"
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
            </div>
          ) : (
            /* Conversation list + desktop 2-pane split (230px inbox + 390px welcome/thread pane) */
            <div className="flex min-h-0 flex-1">
              <div className="flex min-h-0 flex-1 flex-col md:w-[235px] md:flex-none md:border-r md:border-border-weak">
                {/* Filter pills matching live Shreddit chat inbox */}
                <div
                  className="flex items-center gap-1 overflow-x-auto px-2 py-2"
                  style={{ borderBottom: '1px solid var(--border-weak)' }}
                >
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'direct', label: 'Direct' },
                    { id: 'group', label: 'Group' },
                    { id: 'unread', label: 'Unread' },
                  ].map((tab) => {
                    const active = inboxFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setInboxFilter(tab.id)}
                        className="shreddit-pill h-7 shrink-0 px-2.5 text-[11px]"
                        style={{
                          backgroundColor: active ? 'var(--bg-selected)' : 'transparent',
                          color: active ? 'var(--text-strong)' : 'var(--text-weak)',
                        }}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex-1 overflow-y-auto p-2">
                  {loadingConversations && conversations.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-text-weak">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                  ) : filteredConversations.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                      <MessageSquarePlus className="h-8 w-8 text-text-weak" strokeWidth={1.6} />
                      <p className="mt-2 text-[13px] font-bold text-text-strong">
                        {inboxFilter === 'all' ? 'No conversations yet' : `No ${inboxFilter} chats`}
                      </p>
                      <p className="mt-0.5 text-[12px] text-text-weak">
                        Start a direct message or group chat.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setComposeKind('direct');
                          setNewChatMode(true);
                        }}
                        className="shreddit-pill mt-3 h-9 px-4 text-[13px] md:hidden"
                        style={{
                          backgroundColor: 'var(--btn-primary-bg)',
                          color: 'var(--btn-primary-text)',
                        }}
                      >
                        <MessageSquarePlus className="h-4 w-4" />
                        <span>New Chat</span>
                      </button>
                    </div>
                  ) : (
                    <ul className="flex flex-col gap-0.5">
                      {filteredConversations.map((conv) => {
                        const cid = getEntityId(conv);
                        if (!cid) return null;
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
                              onClick={() => setActiveConversation(cid)}
                              className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-bg-hover"
                            >
                              {isGroup ? (
                                <GroupBadge size={38} />
                              ) : (
                                <div className="relative shrink-0">
                                  <Avatar
                                    fileId={other?.avatarFileId}
                                    name={other?.displayName || other?.username}
                                    size={38}
                                    kind="user"
                                  />
                                  {online && (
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
              </div>

              {/* Desktop right empty welcome pane (matching live Shreddit 2-pane chat) */}
              <div className="hidden min-w-0 flex-1 flex-col items-center justify-center px-6 text-center md:flex">
                <div
                  className="mb-3 flex h-14 w-14 items-center justify-center rounded-full"
                  style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-strong)' }}
                >
                  <MessageSquarePlus className="h-7 w-7" strokeWidth={1.7} />
                </div>
                <p className="text-[16px] font-bold text-text-strong">
                  Welcome to chat!
                </p>
                <p className="mt-1 max-w-[240px] text-[12px] leading-relaxed text-text-weak">
                  Select a conversation on the left or start a new direct or group chat.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setComposeKind('direct');
                    setNewChatMode(true);
                  }}
                  className="shreddit-pill mt-4 h-10 px-5 text-[13px]"
                  style={{
                    backgroundColor: 'var(--btn-primary-bg)',
                    color: 'var(--btn-primary-text)',
                  }}
                >
                  Start new chat
                </button>
              </div>
            </div>
          )}
        </div>
      )}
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
    </aside>
  );
}

export default ChatDrawer;
