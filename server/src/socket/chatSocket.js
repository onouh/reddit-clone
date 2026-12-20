const { resolveUserFromToken } = require('../middleware/auth');
const chatService = require('../services/chatService');
const { createNotification } = require('../services/notificationService');

const TYPING_COOLDOWN_MS = 500;
const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

// Tracks active socket IDs per userId so multi-tab sessions preserve online presence accurately
const onlineUserSockets = new Map();
let ioInstance = null;

function getIo() {
  return ioInstance;
}

function getOnlineUserIds() {
  return Array.from(onlineUserSockets.keys());
}

function addUserSocket(userId, socketId) {
  let sockets = onlineUserSockets.get(userId);
  if (!sockets) {
    sockets = new Set();
    onlineUserSockets.set(userId, sockets);
  }
  sockets.add(socketId);
}

function removeUserSocket(userId, socketId) {
  const sockets = onlineUserSockets.get(userId);
  if (!sockets) {
    return;
  }
  sockets.delete(socketId);
  if (sockets.size === 0) {
    onlineUserSockets.delete(userId);
  }
}

function extractSocketToken(socket) {
  const authToken = socket.handshake?.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.trim().replace(/^Bearer\s+/i, '');
  }

  const headerAuth = socket.handshake?.headers?.authorization;
  if (typeof headerAuth === 'string' && /^Bearer\s+/i.test(headerAuth.trim())) {
    return headerAuth.trim().replace(/^Bearer\s+/i, '');
  }

  return null;
}

function safeAck(ack, payload) {
  if (typeof ack === 'function') {
    ack(payload);
  }
}

function formatSocketError(err) {
  return {
    message: err && err.isOperational ? err.message : 'Unable to process chat request.',
    code: err && err.code ? err.code : 'CHAT_ERROR',
    statusCode: err && err.statusCode ? err.statusCode : 500,
  };
}

function initChatSocket(io) {
  if (!io) {
    throw new Error('Socket.IO server instance is required to initialize chatSocket.');
  }

  ioInstance = io;

  // Authenticate every socket handshake via JWT (never accepts ?token= query strings)
  io.use(async (socket, next) => {
    try {
      const token = extractSocketToken(socket);
      if (!token) {
        const err = new Error('Authentication required.');
        err.data = { code: 'AUTH_REQUIRED' };
        return next(err);
      }

      const user = await resolveUserFromToken(token);
      if (!user) {
        const err = new Error('Invalid authentication token.');
        err.data = { code: 'INVALID_TOKEN' };
        return next(err);
      }

      socket.user = user;
      return next();
    } catch {
      const err = new Error('Invalid or expired authentication token.');
      err.data = { code: 'INVALID_TOKEN' };
      return next(err);
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.user.id;
    const personalRoom = `user:${userId}`;
    const lastTypingAtByConv = new Map();

    socket.join(personalRoom);
    addUserSocket(userId, socket.id);

    io.emit('presence:update', getOnlineUserIds());

    socket.on('chat:send', async (payload, ack) => {
      try {
        const conversationId = payload?.conversationId;
        const body = payload?.body;

        // Always derive senderId from the verified JWT socket user (never trust client payload)
        const result = await chatService.sendMessage({
          conversationId,
          senderId: userId,
          body,
        });

        const {
          message,
          conversationForSender,
          conversationByUser,
          participantIds,
          otherParticipantIds,
          isGroup,
          groupName,
        } = result;

        // Emit personalized conversation preview (unread count) to every participant room
        for (const pid of participantIds) {
          io.to(`user:${pid}`).emit('chat:message', {
            message,
            conversation: conversationByUser[pid],
          });
        }

        // Fire-and-forget persistent notification for recipients (non-blocking)
        const title = isGroup
          ? `${socket.user.username} in ${groupName || 'Group Chat'}`
          : `New message from u/${socket.user.username}`;
        const snippet = (message.body || (message.imageFileId ? 'Sent an image' : '')).slice(0, 140);
        for (const otherId of otherParticipantIds) {
          createNotification({
            recipient: otherId,
            actor: userId,
            type: 'chat_message',
            title,
            body: snippet,
            link: '/chat',
            conversation: conversationForSender.id,
            io,
          }).catch(() => {});
        }

        safeAck(ack, {
          ok: true,
          message,
          conversation: conversationForSender,
        });
      } catch (err) {
        safeAck(ack, {
          ok: false,
          error: formatSocketError(err),
        });
      }
    });

    socket.on('chat:typing', async (payload) => {
      try {
        const conversationId = payload?.conversationId;
        if (typeof conversationId !== 'string' || !OBJECT_ID_REGEX.test(conversationId)) {
          return;
        }

        const isTyping = Boolean(payload?.isTyping);
        const now = Date.now();
        const prevTime = lastTypingAtByConv.get(conversationId) || 0;
        if (now - prevTime < TYPING_COOLDOWN_MS) {
          return;
        }
        lastTypingAtByConv.set(conversationId, now);

        const { otherParticipantIds } = await chatService.assertConversationParticipant(
          conversationId,
          userId
        );

        const typingPayload = {
          conversationId,
          userId,
          username: socket.user.username,
          isTyping,
        };
        for (const otherId of otherParticipantIds) {
          io.to(`user:${otherId}`).emit('chat:typing', typingPayload);
        }
      } catch {
        // Ignore unauthorized or invalid typing events silently
      }
    });

    socket.on('chat:read', async (payload, ack) => {
      try {
        const conversationId = payload?.conversationId;
        const result = await chatService.markConversationRead(conversationId, userId);

        const readPayload = {
          conversationId: result.conversation.id,
          readByUserId: userId,
          markedCount: result.markedCount,
          readAt: new Date().toISOString(),
        };
        for (const otherId of result.otherParticipantIds) {
          io.to(`user:${otherId}`).emit('chat:read', readPayload);
        }

        safeAck(ack, {
          ok: true,
          conversation: result.conversation,
          markedCount: result.markedCount,
        });
      } catch (err) {
        safeAck(ack, {
          ok: false,
          error: formatSocketError(err),
        });
      }
    });

    socket.on('disconnect', () => {
      lastTypingAtByConv.clear();
      removeUserSocket(userId, socket.id);
      io.emit('presence:update', getOnlineUserIds());
    });
  });

  return io;
}

module.exports = {
  initChatSocket,
  getIo,
  getOnlineUserIds,
};
