const express = require('express');
const { body, param } = require('express-validator');
const {
  getFeed,
  getCommunityPosts,
  createPost,
  getPostById,
  updatePost,
  deletePost,
  removePostByModerator,
  toggleSavePost,
  summarizePostHandler,
  summarizeThreadHandler,
} = require('../controllers/postController');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { upload, validateUploadedImages } = require('../middleware/upload');
const validate = require('../middleware/validate');

const router = express.Router();

const postIdParam = param('id').isMongoId().withMessage('Invalid post ID.');

const communityNameParam = param('name')
  .isString()
  .trim()
  .isLength({ min: 3, max: 24 })
  .withMessage('Community name must be between 3 and 24 characters.')
  .matches(/^[a-zA-Z0-9_]+$/)
  .withMessage('Community name may only contain letters, numbers, and underscores.');

const createPostValidators = [
  body('title')
    .isString()
    .trim()
    .isLength({ min: 1, max: 300 })
    .withMessage('Post title is required and cannot exceed 300 characters.'),
  body('type')
    .optional()
    .isIn(['text', 'image', 'link'])
    .withMessage('Post type must be "text", "image", or "link".'),
  body('body')
    .optional()
    .isString()
    .isLength({ max: 40000 })
    .withMessage('Post body cannot exceed 40,000 characters.'),
  body('linkUrl')
    .optional({ nullable: true, checkFalsy: true })
    .isString()
    .isLength({ max: 2048 })
    .withMessage('Link URL cannot exceed 2048 characters.'),
];

// Must come before /posts/:id so "feed" is not matched as an ObjectId
router.get('/posts/feed', optionalAuth, getFeed);

router.post(
  '/posts',
  requireAuth,
  upload.single('image'),
  validateUploadedImages,
  [
    ...createPostValidators,
    body().custom((value) => {
      const target = value?.communityName || value?.community;
      if (!target || typeof target !== 'string' || !target.trim()) {
        throw new Error('Target community name is required.');
      }
      return true;
    }),
  ],
  validate,
  createPost
);

router.get(
  '/communities/:name/posts',
  optionalAuth,
  communityNameParam,
  validate,
  getCommunityPosts
);

router.post(
  '/communities/:name/posts',
  requireAuth,
  communityNameParam,
  upload.single('image'),
  validateUploadedImages,
  createPostValidators,
  validate,
  createPost
);

router.get('/posts/:id', optionalAuth, postIdParam, validate, getPostById);

router.patch(
  '/posts/:id',
  requireAuth,
  postIdParam,
  [
    body('title')
      .optional()
      .isString()
      .trim()
      .isLength({ min: 1, max: 300 })
      .withMessage('Post title must be between 1 and 300 characters.'),
    body('body')
      .optional()
      .isString()
      .isLength({ max: 40000 })
      .withMessage('Post body cannot exceed 40,000 characters.'),
    body('linkUrl')
      .optional()
      .isString()
      .isLength({ max: 2048 })
      .withMessage('Link URL cannot exceed 2048 characters.'),
  ],
  validate,
  updatePost
);

router.delete('/posts/:id', requireAuth, postIdParam, validate, deletePost);
router.post('/posts/:id/save', requireAuth, postIdParam, validate, toggleSavePost);
router.post('/posts/:id/remove', requireAuth, postIdParam, validate, removePostByModerator);
router.post('/posts/:id/summarize', requireAuth, postIdParam, validate, summarizePostHandler);
router.post('/posts/:id/summarize-thread', requireAuth, postIdParam, validate, summarizeThreadHandler);

module.exports = router;
