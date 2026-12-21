const express = require('express');
const { param, query } = require('express-validator');
const {
  listNotifications,
  markRead,
  markAllRead,
} = require('../controllers/notificationController');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');

const router = express.Router();

router.use(requireAuth);

router.get(
  '/',
  [
    query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer.'),
    query('limit')
      .optional()
      .isInt({ min: 1, max: 50 })
      .withMessage('limit must be between 1 and 50.'),
  ],
  validate,
  listNotifications
);

// Must come before /:id/read
router.patch('/read-all', markAllRead);

router.patch(
  '/:id/read',
  [param('id').isMongoId().withMessage('Invalid notification id.')],
  validate,
  markRead
);

module.exports = router;
