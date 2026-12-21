const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const morgan = require('morgan');
const { env, getAllowedOrigins } = require('./config/env');
const { setupSwagger } = require('./config/swagger');
const apiRoutes = require('./routes');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

function createRateLimiter({ windowMs, max, message }) {
  const hits = new Map();
  let lastPrune = Date.now();

  return (req, res, next) => {
    const now = Date.now();
    // Periodically prune expired buckets to bound memory usage
    if (now - lastPrune > windowMs) {
      for (const [key, entry] of hits.entries()) {
        if (entry.resetAt <= now) {
          hits.delete(key);
        }
      }
      lastPrune = now;
    }

    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: {
          message,
          code: 'RATE_LIMITED',
        },
      });
    }
    return next();
  };
}

function buildWsOrigins(origins) {
  const wsOrigins = [];
  for (const origin of origins) {
    if (origin.startsWith('https://')) {
      wsOrigins.push(origin.replace(/^https:\/\//, 'wss://'));
    } else if (origin.startsWith('http://')) {
      wsOrigins.push(origin.replace(/^http:\/\//, 'ws://'));
    }
  }
  return wsOrigins;
}

function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const allowedOrigins = getAllowedOrigins();
  const allowedWsOrigins = buildWsOrigins(allowedOrigins);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', ...allowedOrigins],
          connectSrc: ["'self'", ...allowedOrigins, ...allowedWsOrigins],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"],
        },
      },
    })
  );

  const corsMiddleware = cors({
    origin: (origin, callback) => {
      // Allow same-origin, server-to-server, curl, and Postman requests without an Origin header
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
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  app.use((req, res, next) => {
    // Apple returns via an HTML form. Only this route accepts the cross-site POST.
    if (req.method === 'POST' && req.path === '/api/auth/oauth/apple/callback' &&
        req.get('origin') === 'https://appleid.apple.com') return next();
    return corsMiddleware(req, res, next);
  });

  if (!env.isTest) {
    app.use(morgan(env.isProduction ? 'combined' : 'dev', {
      skip: (req) => /^\/api\/auth\/oauth\//i.test(req.originalUrl),
    }));
  }

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Lightweight rate limiting on auth & Gemini AI summarization endpoints (skipped in unit tests)
  if (!env.isTest) {
    const authLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 60,
      message: 'Too many authentication attempts. Please try again shortly.',
    });
    const refreshLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 120,
      message: 'Too many token refresh attempts. Please try again shortly.',
    });
    const aiLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 30,
      message: 'Too many AI summary requests. Please try again shortly.',
    });
    app.use('/api/auth/oauth', authLimiter);
    app.use('/api/auth/login', authLimiter);
    app.use('/api/auth/register', authLimiter);
    app.use('/api/auth/refresh', refreshLimiter);
    app.post('/api/posts/:id/summarize', aiLimiter);
    app.post('/api/posts/:id/summarize-thread', aiLimiter);
    app.post('/api/communities/:name/mod/reports/:reportId/assist', aiLimiter);
  }

  // Relax CSP strictly for Swagger UI routes only
  app.use(
    '/api-docs',
    helmet.contentSecurityPolicy({
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
      },
    })
  );

  // OpenAPI / Swagger UI at /api-docs
  setupSwagger(app);

  // REST API routes
  app.use('/api', apiRoutes);

  // In production, serve built Vite client from client/dist with SPA fallback
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  if (env.isProduction && fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api') ||
        req.path.startsWith('/api-docs') ||
        req.path.startsWith('/socket.io')
      ) {
        return next();
      }
      return res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
