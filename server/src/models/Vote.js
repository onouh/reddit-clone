const mongoose = require('mongoose');

const voteSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    targetType: {
      type: String,
      enum: ['Post', 'Comment'],
      required: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    value: {
      type: Number,
      enum: [1, -1],
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Guarantees at most one active vote per user per target even under concurrent races
// Keep the existing generated name so this also applies to deployed databases.
voteSchema.index(
  { user: 1, targetType: 1, targetId: 1 },
  { unique: true, name: 'user_1_targetType_1_targetId_1' }
);
voteSchema.index({ targetType: 1, targetId: 1 });

module.exports = mongoose.models.Vote || mongoose.model('Vote', voteSchema);
