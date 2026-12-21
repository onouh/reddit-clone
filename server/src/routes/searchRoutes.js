const express = require('express');
const { query } = require('express-validator');
const { search, MAX_QUERY_LENGTH } = require('../controllers/searchController');
const { optionalAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');

const router = express.Router();

router.get(
  '/',
  optionalAuth,
  [
    query('q')
      .optional()
      .isString()
      .isLength({ max: MAX_QUERY_LENGTH })
      .withMessage(`Search query cannot exceed ${MAX_QUERY_LENGTH} characters.`),
    query('type')
      .optional()
      .isIn(['communities', 'users', 'posts', 'all'])
      .withMessage('type must be communities, users, posts, or all.'),
    query('community')
      .optional()
      .isString()
      .isLength({ max: 24 })
      .withMessage('community filter cannot exceed 24 characters.'),
  ],
  validate,
  search
);

module.exports = router;
