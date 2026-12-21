const express = require('express');
const { body } = require('express-validator');
const { register, login, refresh, logout, me } = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const oauth = require('../controllers/oauthController');

const router = express.Router();

router.get('/oauth/providers', oauth.list);
router.get('/oauth/:provider', oauth.start);
router.get('/oauth/:provider/callback', oauth.callback);
router.post('/oauth/:provider/callback', oauth.callback);

router.post(
  '/register',
  [
    body('username')
      .isString()
      .withMessage('Username must be a string.')
      .trim()
      .isLength({ min: 3, max: 24 })
      .withMessage('Username must be between 3 and 24 characters.')
      .matches(/^[a-zA-Z0-9_]+$/)
      .withMessage('Username may only contain letters, numbers, and underscores.'),
    body('email')
      .isString()
      .withMessage('Email must be a string.')
      .trim()
      .toLowerCase()
      .isEmail()
      .withMessage('Please provide a valid email address.'),
    body('password')
      .isString()
      .isLength({ min: 8, max: 128 })
      .withMessage('Password must be at least 8 characters long.'),
    body('displayName')
      .optional()
      .isString()
      .withMessage('Display name must be a string.')
      .trim()
      .isLength({ max: 60 })
      .withMessage('Display name cannot exceed 60 characters.'),
  ],
  validate,
  register
);

router.post(
  '/login',
  [
    body('password').isString().notEmpty().withMessage('Password is required.'),
    body().custom((value) => {
      const id = value?.identifier || value?.email || value?.username;
      if (!id || typeof id !== 'string' || !id.trim()) {
        throw new Error('Username or email is required.');
      }
      return true;
    }),
  ],
  validate,
  login
);

router.post('/refresh', refresh);
router.post('/logout', logout);
router.get('/me', requireAuth, me);

module.exports = router;
