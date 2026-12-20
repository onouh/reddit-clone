const mongoose = require('mongoose');

const conversationSchema = new mongoose.Schema(
  {
    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
    ],
    isGroup: {
      type: Boolean,
      default: false,
      index: true,
    },
    name: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // Only set for 1:1 DM conversations (omitted/undefined on group chats so the partial unique index ignores groups)
    participantsKey: {
      type: String,
      required: function requireKeyForDm() {
        return !this.isGroup;
      },
    },
    lastMessageText: {
      type: String,
      default: '',
      maxlength: 2000,
    },
    lastMessageSender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    lastMessageAt: {
      type: Date,
      default: null,
      index: true,
    },
    unreadCounts: {
      type: Map,
      of: Number,
      default: () => new Map(),
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        if (ret.unreadCounts instanceof Map) {
          ret.unreadCounts = Object.fromEntries(ret.unreadCounts.entries());
        }
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform: (doc, ret) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        if (ret.unreadCounts instanceof Map) {
          ret.unreadCounts = Object.fromEntries(ret.unreadCounts.entries());
        }
        delete ret.__v;
        return ret;
      },
    },
  }
);

conversationSchema.pre('validate', function omitParticipantsKeyForGroup(next) {
  if (this.isGroup && this.participantsKey == null) {
    this.participantsKey = undefined;
  }
  next();
});

// Partial unique index guarantees at most one 1:1 DM thread per pair while allowing arbitrary group chats
conversationSchema.index(
  { participantsKey: 1 },
  {
    unique: true,
    partialFilterExpression: { isGroup: false },
  }
);
conversationSchema.index({ participants: 1, lastMessageAt: -1 });

module.exports = mongoose.models.Conversation || mongoose.model('Conversation', conversationSchema);
