const express = require('express');
const { getMedia } = require('../controllers/mediaController');

const router = express.Router();

router.get('/:fileId', getMedia);

module.exports = router;
