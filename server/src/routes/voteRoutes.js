const express = require('express');
const { body } = require('express-validator');
const { submitVote } = require('../controllers/voteController');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');

const router = express.Router();

router.post(
  '/',
  requireAuth,
  [
    body('mode').optional().custom((mode) => mode === 'set').withMessage('Votes are idempotent. Send value 0 to remove a vote.'),
    body('targetType')
      .isIn(['Post', 'Comment'])
      .withMessage('targetType must be "Post" or "Comment".'),
    body('targetId').isMongoId().withMessage('targetId must be a valid MongoDB ObjectId.'),
    body('value')
      .custom((val) => typeof val === 'number' && Number.isInteger(val) && (val === -1 || val === 0 || val === 1))
      .withMessage('value must be the integer -1, 0, or 1.'),
  ],
  validate,
  submitVote
);

module.exports = router;
