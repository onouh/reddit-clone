const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 24,
      match: /^[a-zA-Z0-9_]+$/,
    },
    usernameLower: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      index: true,
    },
    oauthId: {
      type: String,
      select: false,
      unique: true,
      sparse: true,
    },
    passwordHash: {
      type: String,
      required() { return this.isNew && !this.oauthId; },
      select: false,
    },
    displayName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 60,
    },
    bio: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    avatarFileId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    postKarma: {
      type: Number,
      default: 0,
    },
    commentKarma: {
      type: Number,
      default: 0,
    },
    savedPosts: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Post',
      },
    ],
    refreshTokenVersion: {
      type: Number,
      default: 0,
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        delete ret.oauthId;
        delete ret.passwordHash;
        delete ret.refreshTokenVersion;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform: (doc, ret) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        delete ret.oauthId;
        delete ret.passwordHash;
        delete ret.refreshTokenVersion;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.pre('validate', function syncLowerFields(next) {
  if (this.username) {
    this.usernameLower = this.username.toLowerCase();
  }
  if (this.email) {
    this.email = this.email.toLowerCase().trim();
  }
  next();
});

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
