const express = require('express');
const { body, param } = require('express-validator');
const {
  createReport,
  listCommunityReports,
  resolveReport,
  assistReport,
} = require('../controllers/reportController');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');

const router = express.Router();

const communityNameParam = param('name')
  .isString()
  .trim()
  .isLength({ min: 3, max: 24 })
  .withMessage('Community name must be between 3 and 24 characters.')
  .matches(/^[a-zA-Z0-9_]+$/)
  .withMessage('Community name may only contain letters, numbers, and underscores.');

const reportIdParam = param('reportId').isMongoId().withMessage('Invalid report ID.');

router.post(
  '/reports',
  requireAuth,
  [
    body('targetType')
      .isIn(['Post', 'Comment'])
      .withMessage('targetType must be "Post" or "Comment".'),
    body('targetId').isMongoId().withMessage('targetId must be a valid MongoDB ObjectId.'),
    body('reason')
      .isString()
      .trim()
      .isLength({ min: 3, max: 500 })
      .withMessage('Report reason must be between 3 and 500 characters.'),
  ],
  validate,
  createReport
);

router.get(
  '/communities/:name/mod/reports',
  requireAuth,
  communityNameParam,
  validate,
  listCommunityReports
);

router.patch(
  '/communities/:name/mod/reports/:reportId',
  requireAuth,
  communityNameParam,
  reportIdParam,
  [
    body('status')
      .isIn(['resolved', 'dismissed'])
      .withMessage('status must be "resolved" or "dismissed".'),
    body('resolutionAction')
      .optional()
      .isString()
      .trim()
      .isLength({ max: 200 })
      .withMessage('resolutionAction cannot exceed 200 characters.'),
  ],
  validate,
  resolveReport
);

router.post(
  '/communities/:name/mod/reports/:reportId/assist',
  requireAuth,
  communityNameParam,
  reportIdParam,
  validate,
  assistReport
);

module.exports = router;
