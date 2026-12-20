const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const { AppError } = require('../middleware/errorHandler');
const { parsePagination, buildPagination } = require('../utils/pagination');

const MAX_MESSAGE_LENGTH = 2000;
const MAX_GROUP_PARTICIPANTS = 20;
const MIN_GROUP_PARTICIPANTS = 2;
const USER_PREVIEW_FIELDS = '_id username displayName avatarFileId';

function buildParticipantsKey(userIdA, userIdB) {
  return [String(userIdA), String(userIdB)].sort().join(':');
}

function getUnreadCountFromMap(unreadCounts, userId) {
  const key = String(userId);
  if (!unreadCounts) {
    return 0;
  }
  if (unreadCounts instanceof Map) {
    return Number(unreadCounts.get(key) || 0);
  }
  if (typeof unreadCounts === 'object') {
    return Number(unreadCounts[key] || 0);
  }
  return 0;
}

function normalizeUnreadCounts(unreadCounts) {
  if (!unreadCounts) {
    return {};
  }
  if (unreadCounts instanceof Map) {
    return Object.fromEntries(unreadCounts.entries());
  }
  if (typeof unreadCounts === 'object') {
    return { ...unreadCounts };
  }
  return {};
}

function sanitizeUserPreview(user) {
  if (!user) {
    return null;
  }
  if (user instanceof mongoose.Types.ObjectId || typeof user === 'string') {
    return {
      id: user.toString(),
      _id: user,
    };
  }
  return {
    id: user._id ? user._id.toString() : user.id,
    _id: user._id,
    username: user.username,
    displayName: user.displayName || user.username,
    avatarFileId: user.avatarFileId || null,
  };
}

function formatConversationForUser(conversation, currentUserId) {
  const currentId = String(currentUserId);
  const rawParticipants = Array.isArray(conversation.participants)
    ? conversation.participants
    : [];
  const participants = rawParticipants.map(sanitizeUserPreview).filter(Boolean);
  const isGroup = Boolean(conversation.isGroup);
  const partner = isGroup ? null : participants.find((p) => p.id !== currentId) || participants[0] || null;
  const unreadCountsObj = normalizeUnreadCounts(conversation.unreadCounts);
  const unreadCount = getUnreadCountFromMap(conversation.unreadCounts, currentId);

  return {
    id: conversation._id.toString(),
    _id: conversation._id,
    isGroup,
    name: isGroup ? conversation.name || '' : '',
    createdBy: conversation.createdBy ? String(conversation.createdBy) : null,
    participants,
    participantCount: participants.length,
    partner,
    lastMessageText: conversation.lastMessageText || '',
    lastMessageSender: conversation.lastMessageSender
      ? sanitizeUserPreview(conversation.lastMessageSender)
      : null,
    lastMessageAt: conversation.lastMessageAt || null,
    unreadCount,
    unreadCounts: unreadCountsObj,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  };
}

function formatMessage(message) {
  const sender = sanitizeUserPreview(message.sender);
  const readBy = Array.isArray(message.readBy)
    ? message.readBy.map((id) => (id && id._id ? id._id.toString() : String(id)))
    : [];
  const imageFileId = message.imageFileId
    ? message.imageFileId._id
      ? message.imageFileId._id.toString()
      : String(message.imageFileId)
    : null;

  return {
    id: message._id.toString(),
    _id: message._id,
    conversation: message.conversation
      ? message.conversation._id
        ? message.conversation._id.toString()
        : String(message.conversation)
      : null,
    conversationId: message.conversation
      ? message.conversation._id
        ? message.conversation._id.toString()
        : String(message.conversation)
      : null,
    sender,
    body: typeof message.body === 'string' ? message.body : '',
    imageFileId,
    imageUrl: imageFileId ? `/api/media/${imageFileId}` : null,
    readBy,
    createdAt: message.createdAt,
    updatedAt: message.updatedAt,
  };
}

async function assertConversationParticipant(conversationId, userId) {
  if (!conversationId || !mongoose.isValidObjectId(conversationId)) {
    throw new AppError('Invalid conversation identifier.', 400, 'INVALID_ID');
  }

  const conversation = await Conversation.findById(conversationId)
    .populate('participants', USER_PREVIEW_FIELDS)
    .populate('lastMessageSender', USER_PREVIEW_FIELDS)
    .lean();

  if (!conversation) {
    throw new AppError('Conversation not found.', 404, 'CONVERSATION_NOT_FOUND');
  }

  const callerId = String(userId);
  const participantIds = (conversation.participants || []).map((p) =>
    p && p._id ? p._id.toString() : String(p)
  );

  if (!participantIds.includes(callerId)) {
    throw new AppError('You are not a participant in this conversation.', 403, 'FORBIDDEN');
  }

  const otherParticipantIds = participantIds.filter((id) => id !== callerId);
  const partnerId = otherParticipantIds[0] || callerId;
  return { conversation, participantIds, otherParticipantIds, partnerId };
}

async function getOrCreateConversation(currentUserId, recipientUsername) {
  if (typeof recipientUsername !== 'string') {
    throw new AppError('recipientUsername must be a string.', 400, 'VALIDATION_ERROR');
  }
  const normalizedUsername = recipientUsername.trim().toLowerCase();
  if (!normalizedUsername || normalizedUsername.length > 24 || !/^[a-z0-9_]+$/.test(normalizedUsername)) {
    throw new AppError('Please provide a valid recipient username.', 400, 'VALIDATION_ERROR');
  }

  const recipient = await User.findOne({ usernameLower: normalizedUsername })
    .select(USER_PREVIEW_FIELDS)
    .lean();

  if (!recipient) {
    throw new AppError('Recipient user not found.', 404, 'USER_NOT_FOUND');
  }

  const callerId = String(currentUserId);
  const recipientId = recipient._id.toString();

  if (callerId === recipientId) {
    throw new AppError('You cannot start a conversation with yourself.', 400, 'INVALID_RECIPIENT');
  }

  const sortedIds = [callerId, recipientId].sort();
  const participantsKey = sortedIds.join(':');
  const participantObjectIds = sortedIds.map((id) => new mongoose.Types.ObjectId(id));

  let conversation;
  try {
    conversation = await Conversation.findOneAndUpdate(
      { participantsKey, isGroup: false },
      {
        $setOnInsert: {
          participants: participantObjectIds,
          isGroup: false,
          name: '',
          createdBy: new mongoose.Types.ObjectId(callerId),
          participantsKey,
          lastMessageText: '',
          lastMessageSender: null,
          lastMessageAt: null,
          unreadCounts: {
            [sortedIds[0]]: 0,
            [sortedIds[1]]: 0,
          },
        },
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      }
    )
      .populate('participants', USER_PREVIEW_FIELDS)
      .populate('lastMessageSender', USER_PREVIEW_FIELDS)
      .lean();
  } catch (err) {
    if (err && err.code === 11000) {
      conversation = await Conversation.findOne({ participantsKey, isGroup: false })
        .populate('participants', USER_PREVIEW_FIELDS)
        .populate('lastMessageSender', USER_PREVIEW_FIELDS)
        .lean();
    } else {
      throw err;
    }
  }

  return formatConversationForUser(conversation, callerId);
}

async function createGroupConversation(currentUserId, { name = '', participantUsernames = [] }) {
  if (!Array.isArray(participantUsernames)) {
    throw new AppError('participantUsernames must be an array.', 400, 'VALIDATION_ERROR');
  }

  const safeName = typeof name === 'string' ? name.trim().slice(0, 80) : '';
  const callerId = String(currentUserId);

  const normalizedNames = Array.from(
    new Set(
      participantUsernames
        .filter((u) => typeof u === 'string')
        .map((u) => u.trim().toLowerCase())
        .filter((u) => u && u.length <= 24 && /^[a-z0-9_]+$/.test(u))
    )
  );

  if (normalizedNames.length === 0) {
    throw new AppError('Please provide at least one valid participant username.', 400, 'VALIDATION_ERROR');
  }

  if (normalizedNames.length > MAX_GROUP_PARTICIPANTS) {
    throw new AppError(
      `Group chats can include at most ${MAX_GROUP_PARTICIPANTS} participants.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const users = await User.find({ usernameLower: { $in: normalizedNames } })
    .select(USER_PREVIEW_FIELDS)
    .lean();

  const participantIdSet = new Set([callerId]);
  for (const user of users) {
    participantIdSet.add(user._id.toString());
  }

  const participantIds = Array.from(participantIdSet);
  if (participantIds.length < MIN_GROUP_PARTICIPANTS) {
    throw new AppError(
      'Group chat requires at least 2 distinct valid participants.',
      400,
      'VALIDATION_ERROR'
    );
  }

  if (participantIds.length > MAX_GROUP_PARTICIPANTS) {
    throw new AppError(
      `Group chats can include at most ${MAX_GROUP_PARTICIPANTS} participants.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  // Ensure every requested username resolved to an actual user
  const foundSet = new Set(users.map((u) => u.username.toLowerCase()));
  const missing = normalizedNames.filter((n) => !foundSet.has(n));
  if (missing.length > 0) {
    throw new AppError(`User(s) not found: ${missing.join(', ')}.`, 404, 'USER_NOT_FOUND');
  }

  const unreadCounts = {};
  for (const id of participantIds) {
    unreadCounts[id] = 0;
  }

  const created = await Conversation.create({
    participants: participantIds.map((id) => new mongoose.Types.ObjectId(id)),
    isGroup: true,
    name: safeName,
    createdBy: new mongoose.Types.ObjectId(callerId),
    // Explicitly omitted so partial unique index { participantsKey: 1 } ignores group chats
    participantsKey: undefined,
    lastMessageText: '',
    lastMessageSender: null,
    lastMessageAt: null,
    unreadCounts,
  });

  const populated = await Conversation.findById(created._id)
    .populate('participants', USER_PREVIEW_FIELDS)
    .populate('lastMessageSender', USER_PREVIEW_FIELDS)
    .lean();

  return {
    conversation: formatConversationForUser(populated, callerId),
    participantIds,
    rawConversation: populated,
  };
}

async function listConversationsForUser(userId) {
  const userObjectId = new mongoose.Types.ObjectId(String(userId));
  const conversations = await Conversation.find({ participants: userObjectId })
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .populate('participants', USER_PREVIEW_FIELDS)
    .populate('lastMessageSender', USER_PREVIEW_FIELDS)
    .lean();

  return conversations.map((conv) => formatConversationForUser(conv, userId));
}

async function getConversationMessages(conversationId, userId, query = {}) {
  const { conversation } = await assertConversationParticipant(conversationId, userId);
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 30, maxLimit: 100 });

  const filter = { conversation: conversation._id };
  const [recentMessages, totalItems] = await Promise.all([
    Message.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('sender', USER_PREVIEW_FIELDS)
      .lean(),
    Message.countDocuments(filter),
  ]);

  // Reverse so messages inside the returned page are ordered oldest -> newest for chat display
  const chronological = recentMessages.reverse().map(formatMessage);

  return {
    items: chronological,
    pagination: buildPagination(page, limit, totalItems),
  };
}

async function markConversationRead(conversationId, userId) {
  const { conversation, participantIds, otherParticipantIds, partnerId } =
    await assertConversationParticipant(conversationId, userId);
  const callerId = String(userId);
  const callerObjectId = new mongoose.Types.ObjectId(callerId);

  const [updatedConv, msgResult] = await Promise.all([
    Conversation.findByIdAndUpdate(
      conversation._id,
      { $set: { [`unreadCounts.${callerId}`]: 0 } },
      { new: true }
    )
      .populate('participants', USER_PREVIEW_FIELDS)
      .populate('lastMessageSender', USER_PREVIEW_FIELDS)
      .lean(),
    Message.updateMany(
      {
        conversation: conversation._id,
        sender: { $ne: callerObjectId },
        readBy: { $ne: callerObjectId },
      },
      {
        $addToSet: { readBy: callerObjectId },
      }
    ),
  ]);

  return {
    conversation: formatConversationForUser(updatedConv, callerId),
    participantIds,
    otherParticipantIds,
    partnerId,
    markedCount: msgResult.modifiedCount || 0,
  };
}

async function sendMessage({ conversationId, senderId, body = '', imageFileId = null }) {
  if (body !== undefined && body !== null && typeof body !== 'string') {
    throw new AppError('Message body must be a string.', 400, 'VALIDATION_ERROR');
  }
  const trimmedBody = typeof body === 'string' ? body.trim() : '';
  let normalizedImageFileId = null;
  if (imageFileId !== null && imageFileId !== undefined && imageFileId !== '') {
    if (!mongoose.isValidObjectId(imageFileId)) {
      throw new AppError('Invalid imageFileId.', 400, 'INVALID_ID');
    }
    normalizedImageFileId = new mongoose.Types.ObjectId(String(imageFileId));
  }
  if (!trimmedBody && !normalizedImageFileId) {
    throw new AppError('Message body cannot be empty.', 400, 'VALIDATION_ERROR');
  }
  if (trimmedBody.length > MAX_MESSAGE_LENGTH) {
    throw new AppError(
      `Message body cannot exceed ${MAX_MESSAGE_LENGTH} characters.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const { conversation, participantIds, otherParticipantIds, partnerId } =
    await assertConversationParticipant(conversationId, senderId);
  const senderStr = String(senderId);
  const senderObjectId = new mongoose.Types.ObjectId(senderStr);

  const created = await Message.create({
    conversation: conversation._id,
    sender: senderObjectId,
    body: trimmedBody,
    imageFileId: normalizedImageFileId,
    readBy: [senderObjectId],
  });

  const updateOps = {
    $set: {
      lastMessageText: trimmedBody || (normalizedImageFileId ? 'Photo' : ''),
      lastMessageSender: senderObjectId,
      lastMessageAt: created.createdAt || new Date(),
      [`unreadCounts.${senderStr}`]: 0,
    },
  };

  if (otherParticipantIds.length > 0) {
    updateOps.$inc = {};
    for (const otherId of otherParticipantIds) {
      updateOps.$inc[`unreadCounts.${otherId}`] = 1;
    }
  }

  const [populatedMessage, updatedConv] = await Promise.all([
    Message.findById(created._id).populate('sender', USER_PREVIEW_FIELDS).lean(),
    Conversation.findByIdAndUpdate(conversation._id, updateOps, { new: true })
      .populate('participants', USER_PREVIEW_FIELDS)
      .populate('lastMessageSender', USER_PREVIEW_FIELDS)
      .lean(),
  ]);

  const conversationByUser = {};
  for (const pid of participantIds) {
    conversationByUser[pid] = formatConversationForUser(updatedConv, pid);
  }

  return {
    message: formatMessage(populatedMessage),
    conversationForSender: conversationByUser[senderStr],
    conversationByUser,
    participantIds,
    otherParticipantIds,
    recipientId: partnerId,
    isGroup: Boolean(updatedConv.isGroup),
    groupName: updatedConv.name || '',
  };
}

module.exports = {
  MAX_MESSAGE_LENGTH,
  MAX_GROUP_PARTICIPANTS,
  buildParticipantsKey,
  formatConversationForUser,
  formatMessage,
  assertConversationParticipant,
  getOrCreateConversation,
  createGroupConversation,
  listConversationsForUser,
  getConversationMessages,
  markConversationRead,
  sendMessage,
};
