const { validationResult } = require('express-validator');

function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) {
    return next();
  }

  const details = result.array({ onlyFirstError: true }).map((err) => ({
    field: err.path || err.param || 'unknown',
    message: err.msg,
  }));

  return res.status(400).json({
    error: {
      message: details[0]?.message || 'Validation failed.',
      code: 'VALIDATION_ERROR',
      details,
    },
  });
}

module.exports = validate;
