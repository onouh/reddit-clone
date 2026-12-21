const mongoose = require('mongoose');
const Vote = require('../models/Vote');
const { env } = require('./env');

const GRIDFS_BUCKET_NAME = 'media';

let gridFSBucket = null;
let bucketDbRef = null;
const voteIndexBuilds = new WeakMap();

function ensureVoteIndexes() {
  const db = mongoose.connection.db;
  if (!voteIndexBuilds.has(db)) {
    // Idempotent migration. Never drop indexes or silently discard duplicate data.
    const ready = Vote.ensureStorageIndexes().catch((err) => {
      voteIndexBuilds.delete(db);
      throw err;
    });
    voteIndexBuilds.set(db, ready);
  }
  return voteIndexBuilds.get(db);
}

async function connectDB(uri) {
  const targetUri = uri || env.mongodbUri;
  if (!targetUri) {
    throw new Error('MONGODB_URI is not configured. Please set MONGODB_URI in your .env file.');
  }

  if (mongoose.connection.readyState === 1) {
    await ensureVoteIndexes();
    return mongoose.connection;
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(targetUri, {
    autoIndex: true,
    family: 4,
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 20000,
    socketTimeoutMS: 45000,
    retryWrites: true,
    retryReads: true,
  });

  gridFSBucket = null;
  bucketDbRef = null;
  await ensureVoteIndexes();
  return mongoose.connection;
}

async function disconnectDB() {
  gridFSBucket = null;
  bucketDbRef = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

function getGridFSBucket() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error('Database connection is not ready. Cannot initialize GridFSBucket.');
  }

  if (!gridFSBucket || bucketDbRef !== mongoose.connection.db) {
    bucketDbRef = mongoose.connection.db;
    gridFSBucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
      bucketName: GRIDFS_BUCKET_NAME,
    });
  }

  return gridFSBucket;
}

function getDbStateLabel() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] || 'unknown';
}

module.exports = {
  GRIDFS_BUCKET_NAME,
  connectDB,
  disconnectDB,
  getGridFSBucket,
  getDbStateLabel,
};
