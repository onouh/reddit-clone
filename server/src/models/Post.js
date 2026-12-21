const mongoose = require('mongoose');

const postFlairSubSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      trim: true,
      maxlength: 32,
    },
    color: {
      type: String,
      trim: true,
      default: '#0045AC',
      match: /^#[0-9a-fA-F]{6}$/,
    },
  },
  { _id: false }
);

const postSchema = new mongoose.Schema(
  {
    community: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Community',
      required: true,
      index: true,
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 300,
    },
    type: {
      type: String,
      enum: ['text', 'image', 'link'],
      default: 'text',
      required: true,
    },
    body: {
      type: String,
      default: '',
      maxlength: 40000,
    },
    imageFileId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    linkUrl: {
      type: String,
      default: null,
      trim: true,
      maxlength: 2048,
    },
    flair: {
      type: postFlairSubSchema,
      default: null,
    },
    voteVersion: { type: Number, default: 0 },
    score: {
      type: Number,
      default: 0,
      index: true,
    },
    hotScore: {
      type: Number,
      default: 0,
      index: true,
    },
    commentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['active', 'removed'],
      default: 'active',
      index: true,
    },
    removedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    aiSummary: {
      type: String,
      default: null,
    },
    aiSummaryHash: {
      type: String,
      default: null,
    },
    aiSummaryGeneratedAt: {
      type: Date,
      default: null,
    },
    aiSummaryProvider: {
      type: String,
      default: null,
    },
    aiThreadSummary: {
      type: String,
      default: null,
    },
    aiThreadSummaryHash: {
      type: String,
      default: null,
    },
    aiThreadSummaryGeneratedAt: {
      type: Date,
      default: null,
    },
    aiThreadSummaryProvider: {
      type: String,
      default: null,
    },
    editedAt: {
      type: Date,
      default: null,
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
    toObject: {
      transform: (doc, ret) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        delete ret.__v;
        return ret;
      },
    },
  }
);

postSchema.index({ status: 1, hotScore: -1 });
postSchema.index({ status: 1, score: -1, createdAt: -1 });
postSchema.index({ status: 1, createdAt: -1 });
postSchema.index({ community: 1, status: 1, createdAt: -1 });
postSchema.index({ community: 1, status: 1, hotScore: -1 });
postSchema.index({ author: 1, status: 1, createdAt: -1 });

module.exports = mongoose.models.Post || mongoose.model('Post', postSchema);
