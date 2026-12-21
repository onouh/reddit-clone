const { castVote } = require('../services/voteService');
const { asyncHandler } = require('../middleware/errorHandler');

const submitVote = asyncHandler(async (req, res) => {
  const { targetType, targetId, value } = req.body;
  const result = await castVote({
    userId: req.user.id,
    targetType,
    targetId,
    value,
  });

  const io = req.app.get('io');
  if (io && result.delta !== 0) {
    const room = `user:${req.user.id}`;
    const update = { targetType, targetId: result.targetId, score: result.score, voteVersion: result.voteVersion };
    // Only the voter's own sessions receive their selection.
    io.to(room).emit('vote:updated', { ...update, userVote: result.userVote });
    io.except(room).emit('vote:updated', update);
  }

  return res.status(200).json(result);
});

module.exports = {
  submitVote,
};
