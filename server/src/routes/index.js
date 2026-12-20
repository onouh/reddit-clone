const fs = require('fs');
const path = require('path');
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

// Safely mount Wave 2 routes when their files exist
function mountOptionalRoute(prefix, relativeFile) {
  const fullPath = path.join(__dirname, relativeFile);
  if (fs.existsSync(fullPath)) {
    const subRouter = require(fullPath);
    router.use(prefix, subRouter);
  }
}

// Note: communityRoutes, postRoutes, commentRoutes, and reportRoutes are mounted at '/'
// so nested resource paths like /communities/:name/posts, /posts/:postId/comments,
// and /communities/:name/mod/reports stay cleanly self-contained inside their owning router files.
mountOptionalRoute('/', './communityRoutes.js');
mountOptionalRoute('/', './postRoutes.js');
mountOptionalRoute('/', './commentRoutes.js');
mountOptionalRoute('/', './reportRoutes.js');
mountOptionalRoute('/votes', './voteRoutes.js');
mountOptionalRoute('/search', './searchRoutes.js');
mountOptionalRoute('/chat', './chatRoutes.js');
mountOptionalRoute('/notifications', './notificationRoutes.js');

module.exports = router;
