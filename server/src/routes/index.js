const express = require('express');
const { getDbStateLabel } = require('../config/db');

const authRoutes = require('./authRoutes');
const userRoutes = require('./userRoutes');
const mediaRoutes = require('./mediaRoutes');

const router = express.Router();

router.get('/health', (req, res) => {
  return res.status(200).json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    dbState: getDbStateLabel(),
  });
});

// Wave 1 core routes
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/media', mediaRoutes);

router.use('/', require('./communityRoutes'));
router.use('/', require('./postRoutes'));
router.use('/', require('./commentRoutes'));
router.use('/', require('./reportRoutes'));
router.use('/votes', require('./voteRoutes'));
router.use('/search', require('./searchRoutes'));
router.use('/chat', require('./chatRoutes'));
router.use('/notifications', require('./notificationRoutes'));

module.exports = router;
