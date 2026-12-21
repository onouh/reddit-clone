const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');

// Load server/.env first, then root .env (without overriding already-set env vars)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';
const isTest = NODE_ENV === 'test';

const rawPort = Number.parseInt(process.env.PORT || '5000', 10);
const PORT = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 5000;

let jwtSecret = process.env.JWT_SECRET ? process.env.JWT_SECRET.trim() : '';
if (!jwtSecret) {
  if (isProduction) {
    throw new Error('FATAL: JWT_SECRET environment variable must be set in production.');
  }
  jwtSecret = crypto.createHash('sha256').update(`dev-anti-reddit-access-${process.cwd()}`).digest('hex');
  if (!isTest) {
    console.warn(
      '[env] JWT_SECRET is not set. Using deterministic development fallback; set JWT_SECRET in .env.'
    );
  }
} else if (isProduction && jwtSecret.length < 32) {
  throw new Error('FATAL: JWT_SECRET must be at least 32 characters long in production.');
}

let jwtRefreshSecret = process.env.JWT_REFRESH_SECRET ? process.env.JWT_REFRESH_SECRET.trim() : '';
if (!jwtRefreshSecret) {
  if (isProduction) {
    throw new Error('FATAL: JWT_REFRESH_SECRET environment variable must be set in production.');
  }
  jwtRefreshSecret = crypto
    .createHash('sha256')
    .update(`dev-anti-reddit-refresh-${process.cwd()}`)
    .digest('hex');
  if (!isTest) {
    console.warn(
      '[env] JWT_REFRESH_SECRET is not set. Using deterministic development fallback; set JWT_REFRESH_SECRET in .env.'
    );
  }
} else if (isProduction && jwtRefreshSecret.length < 32) {
  throw new Error('FATAL: JWT_REFRESH_SECRET must be at least 32 characters long in production.');
}

if (isProduction && jwtRefreshSecret === jwtSecret) {
  throw new Error('FATAL: JWT_REFRESH_SECRET must be different from JWT_SECRET in production.');
}

const jwtAccessExpiresIn = process.env.JWT_ACCESS_EXPIRES_IN
  ? process.env.JWT_ACCESS_EXPIRES_IN.trim()
  : process.env.JWT_EXPIRES_IN
    ? process.env.JWT_EXPIRES_IN.trim()
    : '15m';

const jwtRefreshExpiresIn = process.env.JWT_REFRESH_EXPIRES_IN
  ? process.env.JWT_REFRESH_EXPIRES_IN.trim()
  : '7d';

const crossSiteCookies = String(process.env.CROSS_SITE_COOKIES || 'false').toLowerCase() === 'true';

const rawAiProvider = String(process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
const aiProvider = rawAiProvider === 'openai' ? 'openai' : 'gemini';

const env = {
  nodeEnv: NODE_ENV,
  isProduction,
  isTest,
  port: PORT,
  mongodbUri: (process.env.MONGODB_URI || process.env.MONGO_URI || '').trim(),
  jwtSecret,
  jwtRefreshSecret,
  jwtAccessExpiresIn,
  jwtRefreshExpiresIn,
  jwtExpiresIn: jwtAccessExpiresIn, // backwards-compatible alias
  crossSiteCookies,
  aiProvider,
  geminiApiKey: process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim() : '',
  geminiModel: process.env.GEMINI_MODEL ? process.env.GEMINI_MODEL.trim() : 'gemini-2.5-flash',
  openaiApiKey: process.env.OPENAI_API_KEY ? process.env.OPENAI_API_KEY.trim() : '',
  openaiModel: process.env.OPENAI_MODEL ? process.env.OPENAI_MODEL.trim() : 'gpt-4o-mini',
  clientUrl: process.env.CLIENT_URL
    ? process.env.CLIENT_URL.trim()
    : isProduction
      ? ''
      : 'http://localhost:5173',
};

function getAllowedOrigins() {
  const origins = env.clientUrl
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (process.env.VERCEL) {
    for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
      if (host) origins.push(`https://${host}`);
    }
  }

  if (!env.isProduction) {
    const devDefaults = ['http://localhost:5173', 'http://127.0.0.1:5173'];
    for (const devOrigin of devDefaults) {
      if (!origins.includes(devOrigin)) {
        origins.push(devOrigin);
      }
    }
  }

  return origins;
}

module.exports = { env, getAllowedOrigins };
