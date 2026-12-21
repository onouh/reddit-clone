const express = require('express');
const { body, param } = require('express-validator');
const {
  listCommunities,
  createCommunity,
  getCommunity,
  joinCommunity,
  leaveCommunity,
  updateCommunitySettings,
  banUser,
  unbanUser,
} = require('../controllers/communityController');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { upload, validateUploadedImages } = require('../middleware/upload');
const validate = require('../middleware/validate');

const router = express.Router();

const communityNameParam = param('name')
  .isString()
  .trim()
  .isLength({ min: 3, max: 24 })
  .withMessage('Community name must be between 3 and 24 characters.')
  .matches(/^[a-zA-Z0-9_]+$/)
  .withMessage('Community name may only contain letters, numbers, and underscores.');

const usernameParam = param('username')
  .isString()
  .trim()
  .isLength({ min: 1, max: 30 })
  .withMessage('Invalid username.');

router.get('/communities', optionalAuth, listCommunities);

router.post(
  '/communities',
  requireAuth,
  upload.fields([
    { name: 'icon', maxCount: 1 },
    { name: 'banner', maxCount: 1 },
  ]),
  validateUploadedImages,
  [
    body('name')
      .isString()
      .trim()
      .isLength({ min: 3, max: 24 })
      .withMessage('Community name must be between 3 and 24 characters.')
      .matches(/^[a-zA-Z0-9_]+$/)
      .withMessage('Community name may only contain letters, numbers, and underscores.'),
    body('description')
      .optional()
      .isString()
      .trim()
      .isLength({ max: 500 })
      .withMessage('Description cannot exceed 500 characters.'),
  ],
  validate,
  createCommunity
);

router.get('/communities/:name', optionalAuth, communityNameParam, validate, getCommunity);
router.post('/communities/:name/join', requireAuth, communityNameParam, validate, joinCommunity);
router.delete('/communities/:name/join', requireAuth, communityNameParam, validate, leaveCommunity);
router.delete('/communities/:name/leave', requireAuth, communityNameParam, validate, leaveCommunity);

router.patch(
  '/communities/:name/settings',
  requireAuth,
  communityNameParam,
  [
    body('description')
      .optional()
      .isString()
      .trim()
      .isLength({ max: 500 })
      .withMessage('Description cannot exceed 500 characters.'),
    body('rules').optional().isArray({ max: 15 }).withMessage('Rules must be an array (max 15).'),
    body('flairs').optional().isArray({ max: 20 }).withMessage('Flairs must be an array (max 20).'),
  ],
  validate,
  updateCommunitySettings
);

router.post(
  '/communities/:name/mod/ban',
  requireAuth,
  communityNameParam,
  [
    body('username')
      .isString()
      .trim()
      .isLength({ min: 1, max: 30 })
      .withMessage('Username is required.'),
  ],
  validate,
  banUser
);

router.delete(
  '/communities/:name/mod/ban/:username',
  requireAuth,
  communityNameParam,
  usernameParam,
  validate,
  unbanUser
);

module.exports = router;
