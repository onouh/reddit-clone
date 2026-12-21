const { Readable } = require('stream');
const mongoose = require('mongoose');
const { getGridFSBucket } = require('../config/db');

function toObjectId(fileId) {
  if (!fileId) {
    return null;
  }
  if (fileId instanceof mongoose.Types.ObjectId) {
    return fileId;
  }
  if (typeof fileId === 'string' && mongoose.isValidObjectId(fileId)) {
    return new mongoose.Types.ObjectId(fileId);
  }
  return null;
}

async function uploadBuffer(buffer, { filename = 'upload', contentType = 'application/octet-stream', metadata = {} } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Cannot upload an empty buffer to GridFS.');
  }

  const bucket = getGridFSBucket();
  const safeFilename = String(filename)
    .replace(/[^\w.\-]/g, '_')
    .slice(0, 120) || 'upload';

  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(safeFilename, {
      contentType,
      metadata: {
        ...metadata,
        contentType,
        uploadedAt: new Date(),
      },
    });

    uploadStream.on('error', reject);
    uploadStream.on('finish', () => {
      resolve(uploadStream.id);
    });

    Readable.from(buffer).pipe(uploadStream);
  });
}

async function getFileInfoById(fileId) {
  const objectId = toObjectId(fileId);
  if (!objectId) {
    return null;
  }

  const bucket = getGridFSBucket();
  const files = await bucket.find({ _id: objectId }).limit(1).toArray();
  return files[0] || null;
}

async function streamFileById(fileId) {
  const file = await getFileInfoById(fileId);
  if (!file) {
    return null;
  }

  const bucket = getGridFSBucket();
  const stream = bucket.openDownloadStream(file._id);
  return { file, stream };
}

async function deleteFileById(fileId) {
  const objectId = toObjectId(fileId);
  if (!objectId) {
    return false;
  }

  try {
    const bucket = getGridFSBucket();
    await bucket.delete(objectId);
    return true;
  } catch (err) {
    // Ignore missing file errors during cleanup
    if (err && /File not found/i.test(err.message || '')) {
      return false;
    }
    throw err;
  }
}

module.exports = {
  uploadBuffer,
  getFileInfoById,
  streamFileById,
  deleteFileById,
};
