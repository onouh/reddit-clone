const express = require('express');
const { body, param } = require('express-validator');
const {
  getPostComments,
  createComment,
  updateComment,
  deleteComment,
  removeCommentByModerator,
} = require('../controllers/commentController');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');

const router = express.Router();

const postIdParam = param('postId').isMongoId().withMessage('Invalid post ID.');
const commentIdParam = param('id').isMongoId().withMessage('Invalid comment ID.');

router.get('/posts/:postId/comments', optionalAuth, postIdParam, validate, getPostComments);

router.post(
  '/posts/:postId/comments',
  requireAuth,
  postIdParam,
  [
    body('body')
      .isString()
      .trim()
      .isLength({ min: 1, max: 10000 })
      .withMessage('Comment body is required and cannot exceed 10,000 characters.'),
    body('parentCommentId')
      .optional({ nullable: true, checkFalsy: true })
      .isMongoId()
      .withMessage('parentCommentId must be a valid MongoDB ObjectId.'),
  ],
  validate,
  createComment
);

router.patch(
  '/comments/:id',
  requireAuth,
  commentIdParam,
  [
    body('body')
      .isString()
      .trim()
      .isLength({ min: 1, max: 10000 })
      .withMessage('Comment body is required and cannot exceed 10,000 characters.'),
  ],
  validate,
  updateComment
);

router.delete('/comments/:id', requireAuth, commentIdParam, validate, deleteComment);
router.post('/comments/:id/remove', requireAuth, commentIdParam, validate, removeCommentByModerator);

module.exports = router;
