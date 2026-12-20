const mongoose = require('mongoose');
const { castVote } = require('../services/voteService');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const VALID_TARGET_TYPES = new Set(['Post', 'Comment']);
const VALID_VOTE_VALUES = new Set([-1, 0, 1]);

const submitVote = asyncHandler(async (req, res) => {
  const { targetType, targetId, value } = req.body;

  if (!VALID_TARGET_TYPES.has(targetType)) {
    throw new AppError('targetType must be "Post" or "Comment".', 400, 'INVALID_TARGET_TYPE');
  }

  if (!targetId || !mongoose.isValidObjectId(targetId)) {
    throw new AppError('targetId must be a valid MongoDB ObjectId.', 400, 'INVALID_ID');
  }

  if (typeof value !== 'number' || !Number.isInteger(value) || !VALID_VOTE_VALUES.has(value)) {
    throw new AppError('value must be the integer -1, 0, or 1.', 400, 'INVALID_VOTE_VALUE');
  }

  const result = await castVote({
    userId: req.user.id,
    targetType,
    targetId,
    value,
  });

  return res.status(200).json(result);
});

module.exports = {
  submitVote,
};
