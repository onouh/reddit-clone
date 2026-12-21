const mongoose = require('mongoose');
const { streamFileById } = require('../services/gridfsService');
const { ALLOWED_IMAGE_MIME_TYPES } = require('../middleware/upload');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const getMedia = asyncHandler(async (req, res) => {
  const { fileId } = req.params;
  if (!mongoose.isValidObjectId(fileId)) {
    throw new AppError('Invalid media file identifier.', 400, 'INVALID_ID');
  }

  const result = await streamFileById(fileId);
  if (!result) {
    throw new AppError('Media file not found.', 404, 'MEDIA_NOT_FOUND');
  }

  const { file, stream } = result;
  const rawContentType = file.contentType || file.metadata?.contentType || '';
  const safeContentType = ALLOWED_IMAGE_MIME_TYPES.has(rawContentType)
    ? rawContentType
    : 'application/octet-stream';

  res.setHeader('Content-Type', safeContentType);
  if (typeof file.length === 'number' && file.length >= 0) {
    res.setHeader('Content-Length', String(file.length));
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  if (safeContentType === 'application/octet-stream') {
    res.setHeader('Content-Disposition', 'attachment');
  }

  stream.on('error', (err) => {
    if (!res.headersSent) {
      res.status(404).json({
        error: { message: 'Failed to read media file.', code: 'MEDIA_STREAM_ERROR' },
      });
    } else {
      res.destroy(err);
    }
  });

  stream.pipe(res);
});

module.exports = { getMedia };
