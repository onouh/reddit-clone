const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { AppError } = require('../middleware/errorHandler');
const { parsePagination, buildPagination } = require('../utils/pagination');

const ACTOR_FIELDS = '_id username displayName avatarFileId';

function toIdString(val) {
  if (!val) return '';
  if (val._id) return val._id.toString();
  return String(val);
}

function sanitizeSafeLink(link) {
  if (typeof link !== 'string') return '/';
  const trimmed = link.trim().slice(0, 300);
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return '/';
}

function serializeNotification(doc) {
  if (!doc) return null;
  const actor =
    doc.actor && typeof doc.actor === 'object' && doc.actor.username
      ? {
          _id: doc.actor._id,
          id: doc.actor._id ? doc.actor._id.toString() : doc.actor.id,
          username: doc.actor.username,
          displayName: doc.actor.displayName || doc.actor.username,
          avatarFileId: doc.actor.avatarFileId || null,
        }
      : null;

  return {
    _id: doc._id,
    id: doc._id ? doc._id.toString() : doc.id,
    recipient: toIdString(doc.recipient),
    actor,
    type: doc.type,
    title: doc.title,
    body: doc.body || '',
    link: sanitizeSafeLink(doc.link),
    post: doc.post ? toIdString(doc.post) : null,
    comment: doc.comment ? toIdString(doc.comment) : null,
    conversation: doc.conversation ? toIdString(doc.conversation) : null,
    read: Boolean(doc.read),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function tryGetIo() {
  try {
    // Lazy require avoids circular dependency with chatSocket.js
    const chatSocket = require('../socket/chatSocket');
    return typeof chatSocket.getIo === 'function' ? chatSocket.getIo() : null;
  } catch {
    return null;
  }
}

async function createNotification({
  recipient,
  actor = null,
  type,
  title,
  body = '',
  link = '/',
  post = null,
  comment = null,
  conversation = null,
  io = null,
}) {
  const recipientId = toIdString(recipient);
  const actorId = toIdString(actor);

  if (!recipientId || !mongoose.isValidObjectId(recipientId)) {
    return null;
  }

  // Never notify users about their own actions
  if (actorId && actorId === recipientId) {
    return null;
  }

  const created = await Notification.create({
    recipient: new mongoose.Types.ObjectId(recipientId),
    actor: actorId && mongoose.isValidObjectId(actorId) ? new mongoose.Types.ObjectId(actorId) : null,
    type,
    title: String(title || 'Notification').trim().slice(0, 160),
    body: String(body || '').trim().slice(0, 300),
    link: sanitizeSafeLink(link),
    post: post && mongoose.isValidObjectId(toIdString(post)) ? new mongoose.Types.ObjectId(toIdString(post)) : null,
    comment: comment && mongoose.isValidObjectId(toIdString(comment)) ? new mongoose.Types.ObjectId(toIdString(comment)) : null,
    conversation:
      conversation && mongoose.isValidObjectId(toIdString(conversation))
        ? new mongoose.Types.ObjectId(toIdString(conversation))
        : null,
    read: false,
  });

  const [populated, unreadCount] = await Promise.all([
    Notification.findById(created._id).populate('actor', ACTOR_FIELDS).lean(),
    Notification.countDocuments({ recipient: new mongoose.Types.ObjectId(recipientId), read: false }),
  ]);

  const serialized = serializeNotification(populated);
  const targetIo = io || tryGetIo();
  if (targetIo) {
    targetIo.to(`user:${recipientId}`).emit('notification:new', {
      notification: serialized,
      unreadCount,
    });
  }

  return serialized;
}

async function listNotificationsForUser(userId, query = {}) {
  const userObjectId = new mongoose.Types.ObjectId(String(userId));
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20, maxLimit: 50 });

  const filter = { recipient: userObjectId };
  const [docs, totalItems, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('actor', ACTOR_FIELDS)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipient: userObjectId, read: false }),
  ]);

  return {
    items: docs.map(serializeNotification),
    unreadCount,
    pagination: buildPagination(page, limit, totalItems),
  };
}

async function markNotificationRead(notificationId, userId) {
  if (!notificationId || !mongoose.isValidObjectId(notificationId)) {
    throw new AppError('Invalid notification identifier.', 400, 'INVALID_ID');
  }

  const userObjectId = new mongoose.Types.ObjectId(String(userId));
  const existing = await Notification.findById(notificationId).populate('actor', ACTOR_FIELDS);
  if (!existing) {
    throw new AppError('Notification not found.', 404, 'NOTIFICATION_NOT_FOUND');
  }

  if (existing.recipient.toString() !== userObjectId.toString()) {
    throw new AppError('You cannot modify another user\'s notification.', 403, 'FORBIDDEN');
  }

  if (!existing.read) {
    existing.read = true;
    await existing.save();
  }

  const unreadCount = await Notification.countDocuments({ recipient: userObjectId, read: false });

  return {
    notification: serializeNotification(existing.toObject()),
    unreadCount,
  };
}

async function markAllNotificationsRead(userId) {
  const userObjectId = new mongoose.Types.ObjectId(String(userId));
  await Notification.updateMany({ recipient: userObjectId, read: false }, { $set: { read: true } });
  return {
    ok: true,
    unreadCount: 0,
  };
}

module.exports = {
  serializeNotification,
  createNotification,
  listNotificationsForUser,
  markNotificationRead,
  markAllNotificationsRead,
};
