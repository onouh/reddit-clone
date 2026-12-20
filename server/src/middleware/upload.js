const multer = require('multer');
const { AppError } = require('./errorHandler');

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // GIF: GIF87a or GIF89a
  const gifSig = buffer.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return 'image/gif';
  }

  // WEBP: RIFF....WEBP
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return 'image/webp';
  }

  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 5,
  },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
      return cb(
        new AppError(
          'Only JPEG, PNG, WEBP, and GIF image files are allowed.',
          400,
          'INVALID_IMAGE_TYPE'
        )
      );
    }
    return cb(null, true);
  },
});

function collectUploadedFiles(req) {
  const files = [];
  if (req.file) {
    files.push(req.file);
  }
  if (Array.isArray(req.files)) {
    files.push(...req.files);
  } else if (req.files && typeof req.files === 'object') {
    for (const value of Object.values(req.files)) {
      if (Array.isArray(value)) {
        files.push(...value);
      }
    }
  }
  return files;
}

function validateUploadedImages(req, res, next) {
  const files = collectUploadedFiles(req);
  for (const file of files) {
    const detected = detectImageMime(file.buffer);
    if (!detected || !ALLOWED_IMAGE_MIME_TYPES.has(detected)) {
      return next(
        new AppError(
          'Uploaded file content does not match a supported image format (JPEG, PNG, WEBP, GIF).',
          400,
          'INVALID_IMAGE_SIGNATURE'
        )
      );
    }
    // Use magic-byte detected MIME type rather than trusting client Content-Type
    file.detectedMimeType = detected;
  }
  return next();
}

module.exports = {
  upload,
  validateUploadedImages,
  detectImageMime,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_FILE_SIZE_BYTES,
};
