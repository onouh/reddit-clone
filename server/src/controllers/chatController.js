const chatService = require('../services/chatService');
const gridfsService = require('../services/gridfsService');
const { createNotification } = require('../services/notificationService');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const listConversations = asyncHandler(async (req, res) => {
  const conversations = await chatService.listConversationsForUser(req.user.id);
  return res.status(200).json({ conversations });
});

const createOrGetConversation = asyncHandler(async (req, res) => {
  if (req.body.isGroup === true || Array.isArray(req.body.participantUsernames)) {
    const result = await chatService.createGroupConversation(req.user.id, {
      name: req.body.name || '',
      participantUsernames: req.body.participantUsernames || [],
    });

    // Notify added participants immediately if Socket.IO is attached
    const io = req.app.get('io');
    if (io && result.rawConversation) {
      for (const pid of result.participantIds) {
        if (pid !== req.user.id) {
          io.to(`user:${pid}`).emit('chat:conversation', {
            conversation: chatService.formatConversationForUser(result.rawConversation, pid),
          });
        }
      }
    }

    return res.status(201).json({ conversation: result.conversation });
  }

  const { recipientUsername } = req.body;
  const conversation = await chatService.getOrCreateConversation(req.user.id, recipientUsername);
  return res.status(200).json({ conversation });
});

const listMessages = asyncHandler(async (req, res) => {
  const result = await chatService.getConversationMessages(req.params.id, req.user.id, req.query);
  return res.status(200).json(result);
});

const sendMessageHttp = asyncHandler(async (req, res) => {
  const conversationId = req.params.id;
  const rawBody = typeof req.body?.body === 'string' ? req.body.body : '';
  const trimmedBody = rawBody.trim();

  if (!req.file && !trimmedBody) {
    throw new AppError('Message must include text or an image.', 400, 'VALIDATION_ERROR');
  }
  if (trimmedBody.length > chatService.MAX_MESSAGE_LENGTH) {
    throw new AppError(
      `Message body cannot exceed ${chatService.MAX_MESSAGE_LENGTH} characters.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  // Authorize participant BEFORE uploading any binary to GridFS
  await chatService.assertConversationParticipant(conversationId, req.user.id);

  let uploadedFileId = null;
  if (req.file) {
    uploadedFileId = await gridfsService.uploadBuffer(req.file.buffer, {
      filename: req.file.originalname || 'chat-image',
      contentType: req.file.detectedMimeType || req.file.mimetype,
      metadata: {
        kind: 'chat_image',
        conversationId,
        uploadedBy: req.user.id,
      },
    });
  }

  let result;
  try {
    result = await chatService.sendMessage({
      conversationId,
      senderId: req.user.id,
      body: trimmedBody,
      imageFileId: uploadedFileId,
    });
  } catch (err) {
    if (uploadedFileId) {
      await gridfsService.deleteFileById(uploadedFileId).catch(() => {});
    }
    throw err;
  }

  const {
    message,
    conversationForSender,
    conversationByUser,
    participantIds,
    otherParticipantIds,
    isGroup,
    groupName,
  } = result;

  const io = req.app.get('io');
  if (io) {
    for (const pid of participantIds) {
      io.to(`user:${pid}`).emit('chat:message', {
        message,
        conversation: conversationByUser[pid],
      });
    }
  }

  const title = isGroup
    ? `${req.user.username} in ${groupName || 'Group Chat'}`
    : `New message from u/${req.user.username}`;
  const snippet = (message.body || (message.imageFileId ? 'Sent an image' : '')).slice(0, 140);
  for (const otherId of otherParticipantIds) {
    createNotification({
      recipient: otherId,
      actor: req.user.id,
      type: 'chat_message',
      title,
      body: snippet,
      link: '/chat',
      conversation: conversationForSender.id,
      io,
    }).catch(() => {});
  }

  return res.status(201).json({
    message,
    conversation: conversationForSender,
  });
});

const markRead = asyncHandler(async (req, res) => {
  const result = await chatService.markConversationRead(req.params.id, req.user.id);

  // Notify all other participants in real time if Socket.IO is attached
  const io = req.app.get('io');
  if (io && Array.isArray(result.otherParticipantIds)) {
    const payload = {
      conversationId: result.conversation.id,
      readByUserId: req.user.id,
      markedCount: result.markedCount,
      readAt: new Date().toISOString(),
    };
    for (const otherId of result.otherParticipantIds) {
      io.to(`user:${otherId}`).emit('chat:read', payload);
    }
  }

  return res.status(200).json({
    conversation: result.conversation,
    markedCount: result.markedCount,
  });
});

module.exports = {
  listConversations,
  createOrGetConversation,
  listMessages,
  sendMessageHttp,
  markRead,
};
