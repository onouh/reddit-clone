const express = require('express');
const { body, param } = require('express-validator');
const {
  getProfile,
  getUserPosts,
  getUserComments,
  updateMyProfile,
  getSavedPosts,
} = require('../controllers/userController');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { upload, validateUploadedImages } = require('../middleware/upload');
const validate = require('../middleware/validate');

const router = express.Router();

// Must come before /:username so "me" is not matched as a username parameter
router.get('/me/saved', requireAuth, getSavedPosts);
router.patch(
  '/me',
  requireAuth,
  upload.single('avatar'),
  validateUploadedImages,
  [
    body('displayName')
      .optional()
      .isString()
      .withMessage('Display name must be a string.')
      .trim()
      .isLength({ max: 60 })
      .withMessage('Display name cannot exceed 60 characters.'),
    body('bio')
      .optional()
      .isString()
      .withMessage('Bio must be a string.')
      .trim()
      .isLength({ max: 300 })
      .withMessage('Bio cannot exceed 300 characters.'),
  ],
  validate,
  updateMyProfile
);

const usernameParam = param('username')
  .trim()
  .isLength({ min: 1, max: 30 })
  .withMessage('Invalid username.');

router.get('/:username', usernameParam, validate, getProfile);
router.get('/:username/posts', optionalAuth, usernameParam, validate, getUserPosts);
router.get('/:username/comments', optionalAuth, usernameParam, validate, getUserComments);

module.exports = router;
