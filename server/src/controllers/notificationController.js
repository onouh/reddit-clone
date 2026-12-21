const notificationService = require('../services/notificationService');
const { asyncHandler } = require('../middleware/errorHandler');

const listNotifications = asyncHandler(async (req, res) => {
  const result = await notificationService.listNotificationsForUser(req.user.id, req.query);
  return res.status(200).json(result);
});

const markRead = asyncHandler(async (req, res) => {
  const result = await notificationService.markNotificationRead(req.params.id, req.user.id);
  return res.status(200).json(result);
});

const markAllRead = asyncHandler(async (req, res) => {
  const result = await notificationService.markAllNotificationsRead(req.user.id);
  return res.status(200).json(result);
});

module.exports = {
  listNotifications,
  markRead,
  markAllRead,
};
