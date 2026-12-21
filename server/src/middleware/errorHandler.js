const { env } = require('../config/env');

class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

function asyncHandler(fn) {
  return function wrappedAsyncHandler(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function notFoundHandler(req, res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let statusCode = err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.isOperational ? err.message : 'An unexpected server error occurred.';
  let details = err.details;

  // Mongoose invalid ObjectId cast
  if (err.name === 'CastError') {
    statusCode = 400;
    code = 'INVALID_ID';
    message = `Invalid identifier provided for field "${err.path}".`;
    details = undefined;
  }
  // Mongoose schema validation error
  else if (err.name === 'ValidationError') {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Validation failed.';
    details = Object.values(err.errors || {}).map((e) => ({
      field: e.path,
      message: e.message,
    }));
  }
  // MongoDB duplicate key error
  else if (err.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_KEY';
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    message = fields.length
      ? `A record with that ${fields.join(', ')} already exists.`
      : 'A record with duplicate unique fields already exists.';
    details = undefined;
  }
  // JWT errors
  else if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    code = 'INVALID_TOKEN';
    message = 'Invalid authentication token.';
    details = undefined;
  } else if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    code = 'TOKEN_EXPIRED';
    message = 'Authentication token has expired.';
    details = undefined;
  }
  // Multer upload errors
  else if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      statusCode = 413;
      code = 'FILE_TOO_LARGE';
      message = 'Uploaded file exceeds the maximum allowed size of 5 MB.';
    } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      statusCode = 400;
      code = 'UNEXPECTED_FILE';
      message = 'Unexpected file upload field.';
    } else {
      statusCode = 400;
      code = 'UPLOAD_ERROR';
      message = err.message || 'File upload failed.';
    }
    details = undefined;
  }
  // Body-parser payload too large (>1MB JSON/urlencoded)
  else if (err.type === 'entity.too.large' || (!err.isOperational && err.status === 413)) {
    statusCode = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request payload exceeds the maximum allowed size.';
    details = undefined;
  }
  // Malformed JSON body
  else if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Malformed JSON payload.';
    details = undefined;
  }
  // CORS blocked origin
  else if (err.message === 'CORS origin not allowed') {
    statusCode = 403;
    code = 'CORS_FORBIDDEN';
    message = 'Origin is not allowed by CORS policy.';
    details = undefined;
  }

  if (!env.isProduction && !env.isTest && statusCode >= 500) {
    console.error('[errorHandler]', err);
  }

  const payload = {
    error: {
      message,
      code,
    },
  };

  if (details !== undefined) {
    payload.error.details = details;
  }

  if (!env.isProduction && err.stack && !err.isOperational && statusCode >= 500) {
    payload.error.stack = err.stack;
  }

  return res.status(statusCode).json(payload);
}

module.exports = {
  AppError,
  asyncHandler,
  notFoundHandler,
  errorHandler,
};
