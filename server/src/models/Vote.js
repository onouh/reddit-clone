const mongoose = require('mongoose');

const voteSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Older deployments have a second unique index keyed on userId.
    userId: { type: mongoose.Schema.Types.ObjectId, select: false },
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
    // connectDB selects the index compatible with this collection before serving traffic.
    autoIndex: false,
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

const voterKey = { user: 1, targetType: 1, targetId: 1 };
const targetKey = { targetType: 1, targetId: 1 };
voteSchema.index(voterKey, { unique: true });
voteSchema.index(targetKey);

voteSchema.statics.ensureStorageIndexes = async function () {
  // Legacy lowercase votes have only userId. A full index would treat all
  // missing user fields as the same voter and prevent the API from starting.
  const legacy = await this.collection.findOne(
    { user: { $exists: false }, userId: { $type: 'objectId' }, targetType: { $in: ['post', 'comment'] } },
    { projection: { _id: 1 } }
  );
  if (!legacy) return this.createIndexes();

  await this.collection.createIndex(voterKey, {
    name: 'unique_vote_with_user',
    unique: true,
    partialFilterExpression: { user: { $exists: true } },
  });
  await this.collection.createIndex(targetKey);
};

module.exports = mongoose.models.Vote || mongoose.model('Vote', voteSchema);
