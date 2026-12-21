const express = require('express');
const { body, param, query } = require('express-validator');
const {
  listConversations,
  createOrGetConversation,
  listMessages,
  sendMessageHttp,
  markRead,
} = require('../controllers/chatController');
const { requireAuth } = require('../middleware/auth');
const { upload, validateUploadedImages } = require('../middleware/upload');
const validate = require('../middleware/validate');

const router = express.Router();

// Every chat endpoint requires a valid JWT Bearer token
router.use(requireAuth);

router.get('/conversations', listConversations);

router.post(
  '/conversations',
  [
    body('isGroup').optional().isBoolean().withMessage('isGroup must be a boolean.'),
    body('name')
      .optional()
      .isString()
      .withMessage('name must be a string.')
      .trim()
      .isLength({ max: 80 })
      .withMessage('Group name cannot exceed 80 characters.'),
    body('participantUsernames')
      .optional()
      .isArray({ min: 1, max: 20 })
      .withMessage('participantUsernames must be an array of 1 to 20 usernames.'),
    body('recipientUsername')
      .optional()
      .isString()
      .withMessage('recipientUsername must be a string.')
      .trim()
      .isLength({ min: 3, max: 24 })
      .withMessage('recipientUsername must be between 3 and 24 characters.')
      .matches(/^[a-zA-Z0-9_]+$/)
      .withMessage('recipientUsername may only contain letters, numbers, and underscores.'),
    body().custom((value) => {
      const wantsGroup = value?.isGroup === true || Array.isArray(value?.participantUsernames);
      if (wantsGroup) {
        if (!Array.isArray(value?.participantUsernames) || value.participantUsernames.length === 0) {
          throw new Error('participantUsernames is required for group conversations.');
        }
        return true;
      }
      if (!value?.recipientUsername || typeof value.recipientUsername !== 'string') {
        throw new Error('recipientUsername is required for direct conversations.');
      }
      return true;
    }),
  ],
  validate,
  createOrGetConversation
);

router.get(
  '/conversations/:id/messages',
  [
    param('id').isMongoId().withMessage('Invalid conversation id.'),
    query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer.'),
    query('limit')
      .optional()
      .isInt({ min: 1, max: 100 })
      .withMessage('limit must be between 1 and 100.'),
  ],
  validate,
  listMessages
);

router.post(
  '/conversations/:id/messages',
  [param('id').isMongoId().withMessage('Invalid conversation id.')],
  validate,
  upload.single('image'),
  validateUploadedImages,
  sendMessageHttp
);

router.patch(
  '/conversations/:id/read',
  [param('id').isMongoId().withMessage('Invalid conversation id.')],
  validate,
  markRead
);

module.exports = router;
