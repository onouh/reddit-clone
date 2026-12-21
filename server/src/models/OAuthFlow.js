const mongoose = require('mongoose');

// Shared across serverless instances. The callback consumes a flow exactly once.
const schema = new mongoose.Schema({
  state: { type: String, required: true, unique: true },
  binding: { type: String, required: true },
  provider: { type: String, required: true },
  nonce: { type: String, required: true },
  verifier: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false });

module.exports = mongoose.models.OAuthFlow || mongoose.model('OAuthFlow', schema);
