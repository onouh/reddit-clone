const http = require('http');
const { Server: SocketIOServer } = require('socket.io');
const { env, getAllowedOrigins } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');

const { initChatSocket } = require('./socket/chatSocket');

function createServer() {
  const app = createApp();
  // HTTP requests and socket handshakes can race on a cold function instance.
  let pending;
  function ensureConnected() {
    if (!env.mongodbUri && !env.isProduction) return Promise.resolve();
    pending ??= connectDB().finally(() => { pending = null; });
    return pending;
  }

  const server = http.createServer((req, res) => {
    ensureConnected().then(
      () => app(req, res),
      () => {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'DB_UNAVAILABLE', message: 'Database unavailable.' } }));
      }
    );
  });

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

  io.use((_socket, next) => {
    ensureConnected().then(() => next(), () => next(new Error('Database unavailable.')));
  });
  initChatSocket(io);
  return { app, server, io };
}

async function startServer() {
  const { app, server, io } = createServer();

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
} else {
  // Vercel owns the listening socket and expects the HTTP server itself.
  module.exports = createServer().server;
}
module.exports.startServer = startServer;
