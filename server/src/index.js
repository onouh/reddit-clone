const fs = require('fs');
const path = require('path');
const http = require('http');
const { Server: SocketIOServer } = require('socket.io');
const { env, getAllowedOrigins } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');

async function startServer() {
  const app = createApp();
  const server = http.createServer(app);

  const allowedOrigins = getAllowedOrigins();
  const io = new SocketIOServer(server, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) {
          return callback(null, true);
        }
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(new Error('CORS origin not allowed'));
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  app.set('io', io);

  // Safely hook Socket.IO chat handler once Wave 2 creates it
  const chatSocketPath = path.join(__dirname, 'socket', 'chatSocket.js');
  if (fs.existsSync(chatSocketPath)) {
    const chatSocketModule = require(chatSocketPath);
    const initChatSocket =
      typeof chatSocketModule === 'function'
        ? chatSocketModule
        : chatSocketModule.initChatSocket || chatSocketModule.registerChatSocket;
    if (typeof initChatSocket === 'function') {
      initChatSocket(io);
    }
  }

  if (env.mongodbUri) {
    try {
      await connectDB();
      console.log('[db] Connected to MongoDB.');
    } catch (err) {
      console.error('[db] Initial MongoDB connection failed:', err.message);
      if (env.isProduction) {
        process.exit(1);
      }
    }
  } else {
    console.warn('[db] MONGODB_URI is not set. Server started without a database connection.');
  }

  server.listen(env.port, () => {
    console.log(`[server] Running in ${env.nodeEnv} mode on http://localhost:${env.port}`);
    console.log(`[server] Swagger docs available at http://localhost:${env.port}/api-docs`);
  });

  const gracefulShutdown = async (signal) => {
    console.log(`[server] Received ${signal}. Shutting down gracefully...`);
    io.close();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return { app, server, io };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  });
}

module.exports = { startServer };
