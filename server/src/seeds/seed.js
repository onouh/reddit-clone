const zlib = require('zlib');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { env } = require('../config/env');
const { connectDB, disconnectDB, getGridFSBucket } = require('../config/db');
const { uploadBuffer } = require('../services/gridfsService');
const User = require('../models/User');
const Community = require('../models/Community');
const CommunityMember = require('../models/CommunityMember');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Vote = require('../models/Vote');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const Report = require('../models/Report');
const Notification = require('../models/Notification');

const DEMO_PASSWORD = 'Password123!';
const BCRYPT_SALT_ROUNDS = 10;

// ---------------------------------------------------------------------------
// Pure-JS PNG generator (zlib.deflateSync + CRC32, zero external dependencies)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function createStyledPngBuffer({ width, height, colorA, colorB, accent, pattern = 'gradient' }) {
  const bytesPerPixel = 4; // RGBA
  const rowSize = 1 + width * bytesPerPixel;
  const raw = Buffer.alloc(rowSize * height);

  const cx = width / 2;
  const cy = height / 2;
  const maxDist = Math.sqrt(cx * cx + cy * cy) || 1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * rowSize;
    raw[rowOffset] = 0; // Filter type: None
    const ty = y / Math.max(1, height - 1);

    for (let x = 0; x < width; x += 1) {
      const tx = x / Math.max(1, width - 1);
      const t = (tx * 0.65 + ty * 0.35);

      let r = lerp(colorA[0], colorB[0], t);
      let g = lerp(colorA[1], colorB[1], t);
      let b = lerp(colorA[2], colorB[2], t);

      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const normDist = dist / maxDist;

      if (pattern === 'avatar') {
        // Soft circular badge + stylized head/shoulders silhouette
        const rInner = Math.min(width, height) * 0.38;
        if (dist < rInner) {
          r = lerp(r, accent[0], 0.28);
          g = lerp(g, accent[1], 0.28);
          b = lerp(b, accent[2], 0.28);
        }
        const headDist = Math.sqrt(dx * dx + (y - height * 0.39) ** 2);
        const bodyDist = Math.sqrt((dx * 0.85) ** 2 + (y - height * 0.82) ** 2);
        if (headDist < width * 0.17 || bodyDist < width * 0.31) {
          r = lerp(r, 255, 0.88);
          g = lerp(g, 255, 0.88);
          b = lerp(b, 255, 0.88);
        }
      } else if (pattern === 'icon') {
        // Crisp geometric emblem rings
        const ring = Math.min(width, height) * 0.32;
        if (Math.abs(dist - ring) < Math.min(width, height) * 0.065) {
          r = accent[0];
          g = accent[1];
          b = accent[2];
        } else if (dist < ring * 0.45) {
          r = 255;
          g = 255;
          b = 255;
        }
      } else if (pattern === 'banner') {
        // Diagonal subtle stripes + soft glow
        const wave = Math.sin((x / width) * Math.PI * 5 + (y / height) * Math.PI * 2);
        if (wave > 0.35) {
          r = lerp(r, accent[0], 0.18);
          g = lerp(g, accent[1], 0.18);
          b = lerp(b, accent[2], 0.18);
        }
        const glow = Math.max(0, 1 - normDist * 1.35);
        r = lerp(r, 255, glow * 0.12);
        g = lerp(g, 255, glow * 0.12);
        b = lerp(b, 255, glow * 0.12);
      } else if (pattern === 'card-grid') {
        // Blueprint / tech grid card for dev posts
        const gridX = x % 28 < 2;
        const gridY = y % 28 < 2;
        if (gridX || gridY) {
          r = lerp(r, 255, 0.12);
          g = lerp(g, 255, 0.12);
          b = lerp(b, 255, 0.12);
        }
        if (dist < Math.min(width, height) * 0.28) {
          r = lerp(r, accent[0], 0.55);
          g = lerp(g, accent[1], 0.55);
          b = lerp(b, accent[2], 0.55);
        }
        // Horizontal UI bar motif
        if (x > width * 0.14 && x < width * 0.86 && y > height * 0.68 && y < height * 0.82) {
          const barBlend = x < width * 0.58 ? 0.82 : 0.28;
          r = lerp(r, 255, barBlend * 0.25);
          g = lerp(g, 255, barBlend * 0.25);
          b = lerp(b, 255, barBlend * 0.25);
        }
      } else if (pattern === 'chart') {
        // Rising benchmark bars graphic
        const barCount = 5;
        const barRegionX = (x - width * 0.16) / (width * 0.68);
        if (barRegionX >= 0 && barRegionX <= 1) {
          const idx = Math.floor(barRegionX * barCount);
          const localX = (barRegionX * barCount) % 1;
          const barHeights = [0.28, 0.42, 0.56, 0.72, 0.86];
          const barTop = height * (0.86 - barHeights[idx] * 0.65);
          if (localX > 0.14 && localX < 0.86 && y >= barTop && y <= height * 0.86) {
            r = lerp(accent[0], 255, idx * 0.1);
            g = lerp(accent[1], 255, idx * 0.08);
            b = lerp(accent[2], 255, idx * 0.05);
          }
        }
      } else if (pattern === 'circles') {
        // Layered design circles
        const d1 = Math.sqrt((x - width * 0.36) ** 2 + (y - height * 0.45) ** 2);
        const d2 = Math.sqrt((x - width * 0.62) ** 2 + (y - height * 0.52) ** 2);
        if (d1 < height * 0.3) {
          r = lerp(r, accent[0], 0.65);
          g = lerp(g, accent[1], 0.65);
          b = lerp(b, accent[2], 0.65);
        }
        if (d2 < height * 0.26) {
          r = lerp(r, 255, 0.45);
          g = lerp(g, 255, 0.45);
          b = lerp(b, 255, 0.45);
        }
      }

      const px = rowOffset + 1 + x * bytesPerPixel;
      raw[px] = clampByte(r);
      raw[px + 1] = clampByte(g);
      raw[px + 2] = clampByte(b);
      raw[px + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function ensureSeedImage(seedKey, filename, spec) {
  const bucket = getGridFSBucket();
  const existing = await bucket.find({ 'metadata.seedKey': seedKey }).limit(1).toArray();
  if (existing.length > 0) {
    return existing[0]._id;
  }

  const pngBuffer = createStyledPngBuffer(spec);
  return uploadBuffer(pngBuffer, {
    filename,
    contentType: 'image/png',
    metadata: { seedKey, source: 'seed' },
  });
}

function computeHotScore(score, createdAt) {
  const epochSeconds = Math.floor(new Date(createdAt).getTime() / 1000);
  const order = Math.log10(Math.max(Math.abs(score), 1));
  const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
  return Number((sign * order + epochSeconds / 45000).toFixed(7));
}

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 3600 * 1000);
}

// ---------------------------------------------------------------------------
// Seed Data
// ---------------------------------------------------------------------------
const SEED_USERS = [
  {
    username: 'alex_dev',
    email: 'alex@antireddit.dev',
    displayName: 'Alex Rivera',
    bio: 'Full-stack engineer building distributed web apps, MongoDB schemas, and fast React UIs.',
    palette: { colorA: [255, 69, 0], colorB: [255, 135, 23], accent: [255, 224, 178] },
  },
  {
    username: 'sarah_ui',
    email: 'sarah@antireddit.dev',
    displayName: 'Sarah Chen',
    bio: 'Product designer obsessed with clean typography, spacing tokens, and accessible dark modes.',
    palette: { colorA: [124, 58, 237], colorB: [236, 72, 153], accent: [243, 232, 255] },
  },
  {
    username: 'marcus_ops',
    email: 'marcus@antireddit.dev',
    displayName: 'Marcus Vance',
    bio: 'SRE & backend systems nerd. Writes about replica sets, CI/CD, and zero-downtime deploys.',
    palette: { colorA: [15, 118, 110], colorB: [14, 165, 233], accent: [204, 251, 241] },
  },
  {
    username: 'priya_ai',
    email: 'priya@antireddit.dev',
    displayName: 'Priya Nair',
    bio: 'Applied AI engineer exploring LLM caching, evaluation harnesses, and developer tooling.',
    palette: { colorA: [37, 99, 235], colorB: [79, 70, 229], accent: [219, 234, 254] },
  },
  {
    username: 'demo_user',
    email: 'demo@antireddit.dev',
    displayName: 'Demo Explorer',
    bio: 'Default demo account for testing feeds, voting, nested comments, AI summaries, and live chat.',
    palette: { colorA: [234, 88, 12], colorB: [250, 204, 21], accent: [254, 249, 195] },
  },
];

const SEED_COMMUNITIES = [
  {
    name: 'webdev',
    description: 'A community dedicated to full-stack web development, performance, and modern frameworks.',
    creator: 'alex_dev',
    moderators: ['alex_dev', 'marcus_ops'],
    icon: { colorA: [0, 121, 211], colorB: [37, 99, 235], accent: [191, 219, 254] },
    banner: { colorA: [15, 23, 42], colorB: [0, 121, 211], accent: [56, 189, 248] },
  },
  {
    name: 'javascript',
    description: 'News, deep dives, ES2025 tips, Node.js patterns, and honest discussions about JavaScript.',
    creator: 'alex_dev',
    moderators: ['alex_dev'],
    icon: { colorA: [234, 179, 8], colorB: [245, 158, 11], accent: [30, 41, 59] },
    banner: { colorA: [30, 27, 14], colorB: [202, 138, 4], accent: [254, 240, 138] },
  },
  {
    name: 'design',
    description: 'UI/UX critiques, design systems, typography craft, and visual breakdowns.',
    creator: 'sarah_ui',
    moderators: ['sarah_ui'],
    icon: { colorA: [219, 39, 119], colorB: [147, 51, 234], accent: [253, 242, 248] },
    banner: { colorA: [59, 7, 100], colorB: [219, 39, 119], accent: [249, 168, 212] },
  },
  {
    name: 'programming',
    description: 'Computer science, databases, ACID transactions, algorithms, and software craftsmanship.',
    creator: 'marcus_ops',
    moderators: ['marcus_ops', 'alex_dev'],
    icon: { colorA: [5, 150, 105], colorB: [13, 148, 136], accent: [209, 250, 229] },
    banner: { colorA: [6, 78, 59], colorB: [15, 118, 110], accent: [94, 234, 212] },
  },
  {
    name: 'memes',
    description: 'Relatable developer humor, deployment Friday panic, and dark mode supremacy.',
    creator: 'demo_user',
    moderators: ['demo_user', 'sarah_ui'],
    icon: { colorA: [255, 69, 0], colorB: [220, 38, 38], accent: [254, 226, 226] },
    banner: { colorA: [127, 29, 29], colorB: [255, 69, 0], accent: [253, 186, 116] },
  },
  {
    name: 'ai_news',
    description: 'Practical LLM engineering, inference benchmarks, RAG pipelines, and AI product launches.',
    creator: 'priya_ai',
    moderators: ['priya_ai'],
    icon: { colorA: [79, 70, 229], colorB: [6, 182, 212], accent: [224, 231, 255] },
    banner: { colorA: [17, 24, 39], colorB: [79, 70, 229], accent: [34, 211, 238] },
  },
];

const SEED_POSTS = [
  // r/webdev (3)
  {
    community: 'webdev',
    author: 'alex_dev',
    title: 'How we designed a single-service MERN architecture for Render + MongoDB Atlas',
    type: 'text',
    body: 'Instead of paying for separate frontend and backend dynos and fighting cross-origin cookie headaches, Express serves the Vite production build (`client/dist`) whenever `NODE_ENV=production`.\n\nREST routes live under `/api/*`, Swagger UI sits at `/api-docs`, GridFS streams images from `/api/media/:fileId`, and Socket.IO rides on the exact same HTTP server. One build command, one port, zero CORS surprises in production.',
    hoursAgo: 2,
    aiSummary:
      '• Express serves both REST/Socket.IO APIs and the compiled Vite SPA from a single Render Web Service.\n• GridFS streams uploaded images directly via `/api/media/:fileId` with immutable caching.\n• This eliminates production CORS friction and simplifies deployment to one build command and port.',
    votes: { alex_dev: 1, sarah_ui: 1, marcus_ops: 1, priya_ai: 1, demo_user: 1 },
  },
  {
    community: 'webdev',
    author: 'sarah_ui',
    title: 'Visual breakdown: Shreddit 3-column layout grid & spacing tokens',
    type: 'image',
    body: 'Clean visual rhythm comes from keeping a fixed 272px left rail, a readable ~740px center feed, and a 316px right rail with consistent 12px/16px radii and neutral borders.',
    imageSpec: {
      width: 640,
      height: 360,
      colorA: [15, 23, 42],
      colorB: [0, 121, 211],
      accent: [255, 69, 0],
      pattern: 'card-grid',
    },
    hoursAgo: 6,
    votes: { sarah_ui: 1, alex_dev: 1, priya_ai: 1, demo_user: 1 },
  },
  {
    community: 'webdev',
    author: 'marcus_ops',
    title: 'Why magic-byte image validation matters more than trusting Content-Type',
    type: 'text',
    body: 'An attacker can rename an SVG containing `<script>` tags to `avatar.png` and spoof the MIME header. Inspecting the actual file signature bytes (JPEG `FF D8 FF`, PNG `89 50 4E 47`, GIF87a/89a, WEBP RIFF) before storing in GridFS stops stored XSS cold.\n\nPair that with `X-Content-Type-Options: nosniff` on download and you have defense in depth.',
    hoursAgo: 18,
    votes: { marcus_ops: 1, alex_dev: 1, sarah_ui: 1 },
  },

  // r/javascript (3)
  {
    community: 'javascript',
    author: 'alex_dev',
    title: 'Building an O(N) nested comment tree in plain JavaScript without recursion traps',
    type: 'text',
    body: 'Use a `Map<id, node>` in two clean linear passes: first index every comment node and initialize `children: []`, then link each node into its parent (or push to `roots` if `parentComment` is null).\n\nThat guarantees O(N) runtime even for threads with thousands of replies and avoids repeated `.filter()` scans.',
    hoursAgo: 4,
    votes: { alex_dev: 1, marcus_ops: 1, priya_ai: 1, demo_user: 1 },
  },
  {
    community: 'javascript',
    author: 'demo_user',
    title: 'Promise.all stress tests caught a race condition our manual QA completely missed',
    type: 'image',
    body: 'Firing 25 simultaneous conflicting vote requests via `Promise.all` immediately exposes missing unique indexes or non-atomic read-modify-write loops.',
    imageSpec: {
      width: 640,
      height: 360,
      colorA: [30, 41, 59],
      colorB: [217, 119, 6],
      accent: [250, 204, 21],
      pattern: 'chart',
    },
    hoursAgo: 11,
    votes: { demo_user: 1, alex_dev: 1, marcus_ops: 1 },
  },
  {
    community: 'javascript',
    author: 'priya_ai',
    title: 'Escaping user input before building MongoDB RegExp queries',
    type: 'text',
    body: 'Never pass `req.query.q` straight into `new RegExp(q, "i")`. Malicious patterns like `(a+)+$` cause catastrophic backtracking (ReDoS). Always cap query length (e.g., 100 chars) and escape regex metacharacters first.',
    hoursAgo: 29,
    votes: { priya_ai: 1, alex_dev: 1 },
  },

  // r/design (3)
  {
    community: 'design',
    author: 'sarah_ui',
    title: 'Light vs Dark mode palettes: why pure #000000 hurts readability',
    type: 'image',
    body: 'Using `#0E1113` canvas with `#1A1A1B` elevated surfaces and `#343536` subtle borders produces way less halation than stark `#000` black.',
    imageSpec: {
      width: 640,
      height: 360,
      colorA: [59, 7, 100],
      colorB: [219, 39, 119],
      accent: [244, 114, 182],
      pattern: 'circles',
    },
    hoursAgo: 3,
    votes: { sarah_ui: 1, alex_dev: 1, priya_ai: 1, marcus_ops: 1, demo_user: 1 },
  },
  {
    community: 'design',
    author: 'sarah_ui',
    title: 'Pill buttons and compact action rows: designing high-signal feed cards',
    type: 'text',
    body: 'Modern Reddit ditched the heavy left vote column for compact pill-shaped action chips underneath each post (`^ 42 v`, comment count, share, AI summary). It unlocks much wider reading width on laptops and keeps scanning effortless.',
    hoursAgo: 14,
    votes: { sarah_ui: 1, demo_user: 1, alex_dev: 1 },
  },
  {
    community: 'design',
    author: 'demo_user',
    title: 'Unpopular opinion: subtle 1px hairline thread guides beat rainbow nesting colors',
    type: 'text',
    body: 'Neutral vertical lines that highlight orange/blue on hover keep deeply nested comment discussions calm and readable without looking like a highlighter explosion.',
    hoursAgo: 36,
    votes: { demo_user: 1, sarah_ui: 1, marcus_ops: -1 },
  },

  // r/programming (3)
  {
    community: 'programming',
    author: 'marcus_ops',
    title: 'ACID voting in MongoDB: snapshot isolation, WriteConflict retries, and delta math',
    type: 'text',
    body: 'Think about what happens when one user double-clicks upvote 10 times in 50ms:\n\n1. Unique compound index `{ user: 1, targetType: 1, targetId: 1 }` blocks duplicate Vote documents.\n2. `session.withTransaction()` with `readConcern: snapshot` and `writeConcern: majority` updates Vote, Post/Comment `score`, `hotScore`, and author karma atomically.\n3. Bounded retries handle `TransientTransactionError`, `WriteConflict`, and duplicate-key `11000` races cleanly.\n\nResult: `post.score === sum(Vote.value)` is an invariant you can prove.',
    hoursAgo: 1,
    aiSummary:
      '• A unique compound index guarantees at most one active vote per user and target.\n• Multi-document transactions atomically update Vote, target score, hotScore, and author karma.\n• Bounded retry loops gracefully recover from WriteConflict and duplicate-key races.',
    votes: { marcus_ops: 1, alex_dev: 1, sarah_ui: 1, priya_ai: 1, demo_user: 1 },
  },
  {
    community: 'programming',
    author: 'marcus_ops',
    title: 'Latency comparison: unindexed collection scan vs compound index for feeds',
    type: 'image',
    body: 'Adding `{ status: 1, hotScore: -1 }` and `{ community: 1, status: 1, createdAt: -1 }` dropped our P95 feed query from 140ms to under 3ms.',
    imageSpec: {
      width: 640,
      height: 360,
      colorA: [6, 78, 59],
      colorB: [14, 165, 233],
      accent: [52, 211, 153],
      pattern: 'chart',
    },
    hoursAgo: 9,
    votes: { marcus_ops: 1, alex_dev: 1, priya_ai: 1 },
  },
  {
    community: 'programming',
    author: 'alex_dev',
    title: 'Why soft-deleting comments preserves conversation context',
    type: 'text',
    body: 'When a user deletes a comment that has 4 replies underneath it, hard-deleting it breaks the tree or orphans useful answers. Marking `status: "deleted"`, replacing the body with `"[deleted]"`, and stripping author metadata keeps the thread intact while respecting the user.',
    hoursAgo: 22,
    votes: { alex_dev: 1, marcus_ops: 1, sarah_ui: 1 },
  },

  // r/memes (3)
  {
    community: 'memes',
    author: 'demo_user',
    title: 'Me pushing directly to main at 4:58 PM on Friday because "it is just a CSS tweak"',
    type: 'image',
    body: 'Narrator: It was, in fact, not just a CSS tweak. The entire navbar migrated 400 pixels to the left.',
    imageSpec: {
      width: 640,
      height: 360,
      colorA: [153, 27, 27],
      colorB: [255, 69, 0],
      accent: [254, 215, 170],
      pattern: 'circles',
    },
    hoursAgo: 5,
    votes: { demo_user: 1, alex_dev: 1, sarah_ui: 1, marcus_ops: 1, priya_ai: 1 },
  },
  {
    community: 'memes',
    author: 'alex_dev',
    title: 'Senior dev: "Just add a quick index." Junior dev: accidentally drops production DB.',
    type: 'text',
    body: 'Remember kids: always double-check which MongoDB connection string is pasted into your terminal before running cleanup scripts.',
    hoursAgo: 15,
    votes: { alex_dev: 1, marcus_ops: 1, demo_user: 1 },
  },
  {
    community: 'memes',
    author: 'sarah_ui',
    title: 'When the backend returns 200 OK with `{ error: "something failed" }`',
    type: 'text',
    body: 'Please use proper HTTP status codes (`400`, `401`, `403`, `404`, `409`, `503`). My frontend toast notifications are begging you.',
    hoursAgo: 42,
    votes: { sarah_ui: 1, alex_dev: 1, priya_ai: 1, marcus_ops: 1 },
  },

  // r/ai_news (3)
  {
    community: 'ai_news',
    author: 'priya_ai',
    title: 'Caching Gemini 2.5 Flash summaries on MongoDB documents saves 90%+ API calls',
    type: 'text',
    body: 'Post content rarely changes after publishing. Storing `aiSummary` and `aiSummaryGeneratedAt` directly on the `Post` document lets us return instant cached bullets on every repeat click.\n\nThe moment an author edits their post, we update `editedAt` and clear the cache so the next request generates a fresh summary.',
    hoursAgo: 2.5,
    aiSummary:
      '• Storing `aiSummary` and `aiSummaryGeneratedAt` on `Post` avoids redundant LLM requests.\n• Editing a post invalidates the cached summary automatically.\n• Missing API keys fail cleanly with HTTP 503 rather than crashing the feed.',
    votes: { priya_ai: 1, alex_dev: 1, marcus_ops: 1, demo_user: 1 },
  },
  {
    community: 'ai_news',
    author: 'priya_ai',
    title: 'Evaluation snapshot: concise bullet summaries vs wall-of-text recaps',
    type: 'image',
    body: 'Readers scanned 2–4 bullet summaries 3x faster than paragraph abstracts in our internal usability check.',
    imageSpec: {
      width: 640,
      height: 360,
      colorA: [17, 24, 39],
      colorB: [79, 70, 229],
      accent: [34, 211, 238],
      pattern: 'card-grid',
    },
    hoursAgo: 8,
    votes: { priya_ai: 1, sarah_ui: 1, alex_dev: 1 },
  },
  {
    community: 'ai_news',
    author: 'marcus_ops',
    title: 'Always isolate AI provider calls behind a service abstraction',
    type: 'text',
    body: 'Never import `@google/genai` directly inside an Express controller. Wrapping it in `aiService.js` lets you mock responses cleanly in `node --test`, enforce timeouts, return standardized `503` errors when keys are missing, and swap models later without touching route code.',
    hoursAgo: 26,
    votes: { marcus_ops: 1, priya_ai: 1, alex_dev: 1, sarah_ui: 1 },
  },
];

// Nested comment threads attached to selected posts (referenced by post title substring)
const SEED_THREADS = [
  {
    postTitleMatch: 'ACID voting in MongoDB',
    comments: [
      {
        author: 'alex_dev',
        body: 'The retry loop on `WriteConflict` and `11000` is the part most tutorials skip. Did you also guard against `UnknownTransactionCommitResult`?',
        votes: { alex_dev: 1, marcus_ops: 1, priya_ai: 1 },
        replies: [
          {
            author: 'marcus_ops',
            body: 'Yes! Up to 8 retries checking error labels (`TransientTransactionError`, `UnknownTransactionCommitResult`) plus code `112` (WriteConflict) and `11000`.',
            votes: { marcus_ops: 1, alex_dev: 1, demo_user: 1 },
            replies: [
              {
                author: 'priya_ai',
                body: 'That guarantees toggling +1 -> -1 always yields delta -2 instead of corrupting karma?',
                votes: { priya_ai: 1, marcus_ops: 1 },
                replies: [
                  {
                    author: 'marcus_ops',
                    body: '100%. `delta = nextValue - prevValue` handles create (+1/-1), remove (0), and flip (+2/-2) uniformly inside one atomic transaction.',
                    votes: { marcus_ops: 1, alex_dev: 1, sarah_ui: 1, priya_ai: 1 },
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        author: 'demo_user',
        body: 'Bookmarking this thread for our oral discussion review!',
        votes: { demo_user: 1, sarah_ui: 1 },
      },
    ],
  },
  {
    postTitleMatch: 'single-service MERN architecture',
    comments: [
      {
        author: 'sarah_ui',
        body: 'Love that `/api-docs` is exposed on the same origin too—makes sharing the Swagger link with teammates effortless.',
        votes: { sarah_ui: 1, alex_dev: 1 },
        replies: [
          {
            author: 'alex_dev',
            body: 'And in dev mode Vite proxies `/api` and `/socket.io` straight to `localhost:5000`, so local dev feels identical to Render.',
            votes: { alex_dev: 1, marcus_ops: 1 },
            replies: [
              {
                author: 'demo_user',
                body: 'Wait, do you need to configure `trust proxy` on Express for Render?',
                votes: { demo_user: 1 },
                replies: [
                  {
                    author: 'marcus_ops',
                    body: 'Yep, `app.set("trust proxy", 1)` is already enabled in `app.js`!',
                    votes: { marcus_ops: 1, alex_dev: 1 },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    postTitleMatch: 'Shreddit 3-column layout',
    comments: [
      {
        author: 'priya_ai',
        body: 'The floating AI summary card above the post body fits right into that visual hierarchy.',
        votes: { priya_ai: 1, sarah_ui: 1 },
        replies: [
          {
            author: 'sarah_ui',
            body: 'Agreed! Keeping it tucked cleanly behind a subtle pill button prevents visual clutter for users who just want to skim.',
            votes: { sarah_ui: 1, demo_user: 1, alex_dev: 1 },
            replies: [
              {
                author: 'alex_dev',
                body: 'Plus it respects Dark Mode tokens automatically.',
                votes: { alex_dev: 1, sarah_ui: 1 },
              },
            ],
          },
        ],
      },
    ],
  },
  {
    postTitleMatch: 'Caching Gemini 2.5 Flash',
    comments: [
      {
        author: 'marcus_ops',
        body: 'Quick sanity check: what happens if someone requests a summary when `GEMINI_API_KEY` is blank?',
        votes: { marcus_ops: 1, priya_ai: 1 },
        replies: [
          {
            author: 'priya_ai',
            body: 'Returns a clean `503 Service Unavailable` JSON error instead of crashing the server—and if a cached summary already exists on the post, it still serves that instantly!',
            votes: { priya_ai: 1, alex_dev: 1, marcus_ops: 1 },
          },
        ],
      },
    ],
  },
  {
    postTitleMatch: 'pushing directly to main at 4:58 PM',
    comments: [
      {
        author: 'marcus_ops',
        body: 'My pager felt a disturbance in the force just reading that title.',
        votes: { marcus_ops: 1, sarah_ui: 1, alex_dev: 1, demo_user: 1 },
        replies: [
          {
            author: 'demo_user',
            body: 'To be fair, it passed "looks fine on my monitor".',
            votes: { demo_user: 1, sarah_ui: 1 },
            replies: [
              {
                author: 'sarah_ui',
                body: 'Famous last words right before someone opens it on a 13" laptop.',
                votes: { sarah_ui: 1, alex_dev: 1, marcus_ops: 1 },
              },
            ],
          },
        ],
      },
    ],
  },
];

const SEED_CONVERSATIONS = [
  {
    participants: ['demo_user', 'alex_dev'],
    messages: [
      { sender: 'alex_dev', body: 'Hey! Welcome to Anti Reddit. Feel free to test voting and nested threads in r/programming.', minsAgo: 45 },
      { sender: 'demo_user', body: 'Thanks Alex! The dark mode styling and real-time chat drawer look super clean.', minsAgo: 40 },
      { sender: 'alex_dev', body: 'Awesome—try sending a message here from a second browser tab to see Socket.IO sync live.', minsAgo: 32 },
    ],
    unreadFor: 'demo_user',
    unreadCount: 1,
  },
  {
    participants: ['demo_user', 'sarah_ui'],
    messages: [
      { sender: 'sarah_ui', body: 'Let me know what you think of the r/design banner and color tokens!', minsAgo: 120 },
      { sender: 'demo_user', body: 'The hairline borders and pill buttons look spot on.', minsAgo: 112 },
    ],
    unreadFor: null,
    unreadCount: 0,
  },
  {
    participants: ['alex_dev', 'marcus_ops'],
    messages: [
      { sender: 'marcus_ops', body: 'Concurrency test passed with 25 parallel conflicting votes and exact karma.', minsAgo: 18 },
      { sender: 'alex_dev', body: 'Huge win. Ship it!', minsAgo: 15 },
    ],
    unreadFor: 'alex_dev',
    unreadCount: 0,
  },
];

async function seedDatabase() {
  if (!env.mongodbUri) {
    console.error('[seed] MONGODB_URI is not set. Please configure .env before running seed.');
    process.exit(1);
  }

  console.log('[seed] Connecting to MongoDB...');
  await connectDB();

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, BCRYPT_SALT_ROUNDS);

  // 1. Seed Users (idempotent)
  const usersByName = new Map();
  for (const spec of SEED_USERS) {
    const avatarFileId = await ensureSeedImage(
      `avatar:${spec.username}`,
      `avatar-${spec.username}.png`,
      {
        width: 128,
        height: 128,
        colorA: spec.palette.colorA,
        colorB: spec.palette.colorB,
        accent: spec.palette.accent,
        pattern: 'avatar',
      }
    );

    const user = await User.findOneAndUpdate(
      { usernameLower: spec.username.toLowerCase() },
      {
        $setOnInsert: {
          username: spec.username,
          usernameLower: spec.username.toLowerCase(),
          email: spec.email.toLowerCase(),
          passwordHash,
          displayName: spec.displayName,
          bio: spec.bio,
          avatarFileId,
          postKarma: 0,
          commentKarma: 0,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    if (!user.avatarFileId) {
      user.avatarFileId = avatarFileId;
      await user.save();
    }
    usersByName.set(spec.username, user);
  }
  console.log(`[seed] Ensured ${usersByName.size} demo users (password: ${DEMO_PASSWORD}).`);

  // 2. Seed Communities + Memberships (idempotent)
  const communitiesByName = new Map();
  for (const spec of SEED_COMMUNITIES) {
    const [iconFileId, bannerFileId] = await Promise.all([
      ensureSeedImage(`icon:${spec.name}`, `community-icon-${spec.name}.png`, {
        width: 128,
        height: 128,
        colorA: spec.icon.colorA,
        colorB: spec.icon.colorB,
        accent: spec.icon.accent,
        pattern: 'icon',
      }),
      ensureSeedImage(`banner:${spec.name}`, `community-banner-${spec.name}.png`, {
        width: 720,
        height: 160,
        colorA: spec.banner.colorA,
        colorB: spec.banner.colorB,
        accent: spec.banner.accent,
        pattern: 'banner',
      }),
    ]);

    const creator = usersByName.get(spec.creator);
    const moderatorIds = spec.moderators.map((name) => usersByName.get(name)._id);

    const community = await Community.findOneAndUpdate(
      { nameLower: spec.name.toLowerCase() },
      {
        $setOnInsert: {
          name: spec.name,
          nameLower: spec.name.toLowerCase(),
          description: spec.description,
          iconFileId,
          bannerFileId,
          creator: creator._id,
          moderators: moderatorIds,
          memberCount: 0,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    if (!community.iconFileId || !community.bannerFileId) {
      community.iconFileId = community.iconFileId || iconFileId;
      community.bannerFileId = community.bannerFileId || bannerFileId;
      await community.save();
    }

    // Ensure all 5 demo users join core communities (and moderators join theirs)
    const joinAll = ['webdev', 'programming', 'ai_news'].includes(spec.name);
    const membersToEnsure = joinAll
      ? SEED_USERS.map((u) => u.username)
      : Array.from(new Set([...spec.moderators, 'demo_user', 'alex_dev']));

    for (const memberUsername of membersToEnsure) {
      const memberUser = usersByName.get(memberUsername);
      await CommunityMember.updateOne(
        { community: community._id, user: memberUser._id },
        { $setOnInsert: { community: community._id, user: memberUser._id, joinedAt: new Date() } },
        { upsert: true }
      );
    }

    const actualMemberCount = await CommunityMember.countDocuments({ community: community._id });
    await Community.updateOne({ _id: community._id }, { $set: { memberCount: actualMemberCount } });
    communitiesByName.set(spec.name, community);
  }
  console.log(`[seed] Ensured ${communitiesByName.size} communities and memberships.`);

  // 3. Seed Posts + Votes (idempotent by community + title)
  const postsList = [];
  for (let i = 0; i < SEED_POSTS.length; i += 1) {
    const spec = SEED_POSTS[i];
    const community = communitiesByName.get(spec.community);
    const author = usersByName.get(spec.author);
    const createdAt = hoursAgo(spec.hoursAgo);

    let imageFileId = null;
    if (spec.type === 'image' && spec.imageSpec) {
      imageFileId = await ensureSeedImage(
        `post:${spec.community}:${i}`,
        `post-${spec.community}-${i}.png`,
        spec.imageSpec
      );
    }

    let post = await Post.findOne({ community: community._id, title: spec.title });
    if (!post) {
      post = new Post({
        community: community._id,
        author: author._id,
        title: spec.title,
        type: spec.type,
        body: spec.body,
        imageFileId,
        score: 0,
        hotScore: 0,
        commentCount: 0,
        status: 'active',
        aiSummary: spec.aiSummary || null,
        aiSummaryGeneratedAt: spec.aiSummary ? createdAt : null,
        createdAt,
        updatedAt: createdAt,
      });
      await post.save();
    }

    // Ensure votes
    if (spec.votes) {
      for (const [voterName, value] of Object.entries(spec.votes)) {
        const voter = usersByName.get(voterName);
        if (!voter) continue;
        await Vote.updateOne(
          { user: voter._id, targetType: 'Post', targetId: post._id },
          { $setOnInsert: { user: voter._id, userId: voter._id, targetType: 'Post', targetId: post._id, value } },
          { upsert: true }
        );
      }
    }

    postsList.push(post);
  }
  console.log(`[seed] Ensured ${postsList.length} posts.`);

  // 4. Seed nested comments (idempotent per post: skip thread creation if post already has comments)
  async function insertCommentTree(post, nodes, parentId = null, depth = 0) {
    let createdCount = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const author = usersByName.get(node.author);
      if (!author) continue;

      const comment = await Comment.create({
        post: post._id,
        author: author._id,
        parentComment: parentId,
        depth,
        body: node.body,
        score: 0,
        status: 'active',
      });
      createdCount += 1;

      if (node.votes) {
        for (const [voterName, value] of Object.entries(node.votes)) {
          const voter = usersByName.get(voterName);
          if (!voter) continue;
          await Vote.updateOne(
            { user: voter._id, targetType: 'Comment', targetId: comment._id },
            {
              $setOnInsert: {
                user: voter._id,
                userId: voter._id,
                targetType: 'Comment',
                targetId: comment._id,
                value,
              },
            },
            { upsert: true }
          );
        }
      }

      if (Array.isArray(node.replies) && node.replies.length > 0) {
        createdCount += await insertCommentTree(post, node.replies, comment._id, depth + 1);
      }
    }
    return createdCount;
  }

  let totalNewComments = 0;
  for (const thread of SEED_THREADS) {
    const post = postsList.find((p) => p.title.includes(thread.postTitleMatch));
    if (!post) continue;

    const existingCount = await Comment.countDocuments({ post: post._id });
    if (existingCount === 0) {
      totalNewComments += await insertCommentTree(post, thread.comments, null, 0);
    }
  }
  console.log(`[seed] Created ${totalNewComments} new nested comments (existing threads preserved).`);

  // 5. Recompute exact denormalized scores, hotScore, commentCount, and author karma
  const postScoreAgg = await Vote.aggregate([
    { $match: { targetType: 'Post' } },
    { $group: { _id: '$targetId', score: { $sum: '$value' } } },
  ]);
  const postScoreMap = new Map(postScoreAgg.map((row) => [row._id.toString(), row.score]));

  const commentScoreAgg = await Vote.aggregate([
    { $match: { targetType: 'Comment' } },
    { $group: { _id: '$targetId', score: { $sum: '$value' } } },
  ]);
  const commentScoreMap = new Map(commentScoreAgg.map((row) => [row._id.toString(), row.score]));

  const commentCountAgg = await Comment.aggregate([
    { $match: { status: 'active' } },
    { $group: { _id: '$post', count: { $sum: 1 } } },
  ]);
  const commentCountMap = new Map(commentCountAgg.map((row) => [row._id.toString(), row.count]));

  const allPosts = await Post.find().select('_id author createdAt').lean();
  const postKarmaByUser = new Map();
  const postOps = [];
  for (const post of allPosts) {
    const idStr = post._id.toString();
    const score = postScoreMap.get(idStr) || 0;
    const commentCount = commentCountMap.get(idStr) || 0;
    const hotScore = computeHotScore(score, post.createdAt);
    postOps.push({
      updateOne: {
        filter: { _id: post._id },
        update: { $set: { score, commentCount, hotScore } },
      },
    });

    const authorStr = post.author.toString();
    postKarmaByUser.set(authorStr, (postKarmaByUser.get(authorStr) || 0) + score);
  }
  if (postOps.length > 0) {
    await Post.bulkWrite(postOps);
  }

  const allComments = await Comment.find().select('_id author').lean();
  const commentKarmaByUser = new Map();
  const commentOps = [];
  for (const comment of allComments) {
    const idStr = comment._id.toString();
    const score = commentScoreMap.get(idStr) || 0;
    commentOps.push({
      updateOne: {
        filter: { _id: comment._id },
        update: { $set: { score } },
      },
    });

    const authorStr = comment.author.toString();
    commentKarmaByUser.set(authorStr, (commentKarmaByUser.get(authorStr) || 0) + score);
  }
  if (commentOps.length > 0) {
    await Comment.bulkWrite(commentOps);
  }

  const userOps = [];
  for (const user of usersByName.values()) {
    const uStr = user._id.toString();
    userOps.push({
      updateOne: {
        filter: { _id: user._id },
        update: {
          $set: {
            postKarma: postKarmaByUser.get(uStr) || 0,
            commentKarma: commentKarmaByUser.get(uStr) || 0,
          },
        },
      },
    });
  }
  if (userOps.length > 0) {
    await User.bulkWrite(userOps);
  }
  console.log('[seed] Reconciled post/comment scores, hotScore, commentCount, and user karma.');

  // 6. Seed Chat Conversations + Messages (idempotent)
  for (const convSpec of SEED_CONVERSATIONS) {
    const [uA, uB] = convSpec.participants.map((name) => usersByName.get(name));
    const sortedIds = [uA._id.toString(), uB._id.toString()].sort();
    const participantsKey = sortedIds.join(':');

    let conversation = await Conversation.findOne({ participantsKey });
    if (!conversation) {
      conversation = await Conversation.create({
        participants: sortedIds.map((id) => new mongoose.Types.ObjectId(id)),
        participantsKey,
        lastMessageText: '',
        lastMessageSender: null,
        lastMessageAt: null,
        unreadCounts: { [sortedIds[0]]: 0, [sortedIds[1]]: 0 },
      });
    }

    const existingMsgCount = await Message.countDocuments({ conversation: conversation._id });
    if (existingMsgCount === 0 && convSpec.messages.length > 0) {
      let lastMessage = null;
      for (const msgSpec of convSpec.messages) {
        const sender = usersByName.get(msgSpec.sender);
        const createdAt = new Date(Date.now() - msgSpec.minsAgo * 60 * 1000);
        const readBy =
          convSpec.unreadFor && sender._id.toString() !== usersByName.get(convSpec.unreadFor)._id.toString() && msgSpec === convSpec.messages[convSpec.messages.length - 1]
            ? [sender._id]
            : [uA._id, uB._id];

        lastMessage = await Message.create({
          conversation: conversation._id,
          sender: sender._id,
          body: msgSpec.body,
          readBy,
          createdAt,
          updatedAt: createdAt,
        });
      }

      const unreadCounts = { [sortedIds[0]]: 0, [sortedIds[1]]: 0 };
      if (convSpec.unreadFor && convSpec.unreadCount > 0) {
        unreadCounts[usersByName.get(convSpec.unreadFor)._id.toString()] = convSpec.unreadCount;
      }

      await Conversation.updateOne(
        { _id: conversation._id },
        {
          $set: {
            lastMessageText: lastMessage.body,
            lastMessageSender: lastMessage.sender,
            lastMessageAt: lastMessage.createdAt,
            unreadCounts,
          },
        }
      );
    }
  }
  console.log(`[seed] Ensured ${SEED_CONVERSATIONS.length} chat conversations.`);

  // 7. Seed Community Rules & Flairs (idempotent: only populates when empty)
  const COMMUNITY_EXTRAS = {
    webdev: {
      rules: [
        { title: 'Share actionable context', description: 'Include stack versions, benchmarks, or minimal reproductions when asking for help.' },
        { title: 'No spam or self-promo', description: 'Explain what you built and welcome honest critique rather than dropping bare links.' },
        { title: 'Be constructive', description: 'Critique code and architecture decisions, never the person.' },
      ],
      flairs: [
        { text: 'Architecture', color: '#0045AC' },
        { text: 'Security', color: '#D93900' },
        { text: 'Showcase', color: '#0A7A5A' },
        { text: 'Discussion', color: '#6D28D9' },
      ],
    },
    javascript: {
      rules: [
        { title: 'Keep it JavaScript/Node.js', description: 'Posts should relate to JS, TypeScript, runtimes, or ecosystem tooling.' },
        { title: 'Provide reproducible snippets', description: 'Show the actual input/output when debugging async behavior.' },
      ],
      flairs: [
        { text: 'Node.js', color: '#0A7A5A' },
        { text: 'Performance', color: '#D93900' },
        { text: 'Patterns', color: '#0045AC' },
      ],
    },
    design: {
      rules: [
        { title: 'Explain the goal', description: 'Share target audience and constraints when asking for UI feedback.' },
        { title: 'Respect accessibility', description: 'Keep contrast ratios and keyboard focus states front of mind.' },
      ],
      flairs: [
        { text: 'Design System', color: '#BE185D' },
        { text: 'Dark Mode', color: '#4F46E5' },
        { text: 'Critique', color: '#0045AC' },
      ],
    },
    programming: {
      rules: [
        { title: 'Depth over memes', description: 'Favor technical deep dives, database internals, and engineering trade-offs.' },
        { title: 'Cite benchmarks honestly', description: 'Always note hardware, dataset size, and concurrency conditions.' },
      ],
      flairs: [
        { text: 'Databases', color: '#0F766E' },
        { text: 'Concurrency', color: '#D93900' },
        { text: 'Deep Dive', color: '#0045AC' },
      ],
    },
    memes: {
      rules: [
        { title: 'Keep it relatable', description: 'Dev humor, deploy-day stress, and code review laughs only.' },
        { title: 'No harassment', description: 'Punch at bugs and legacy APIs, not individuals.' },
      ],
      flairs: [
        { text: 'Production Fire', color: '#DC2626' },
        { text: 'API Humor', color: '#EA580C' },
      ],
    },
    ai_news: {
      rules: [
        { title: 'Ground claims in evidence', description: 'Link benchmarks, model cards, or reproducible prompts.' },
        { title: 'No hype threads', description: 'Discuss practical engineering trade-offs and failure modes.' },
      ],
      flairs: [
        { text: 'LLM Ops', color: '#4F46E5' },
        { text: 'Caching', color: '#0284C7' },
        { text: 'Research', color: '#0A7A5A' },
      ],
    },
  };

  for (const [name, extras] of Object.entries(COMMUNITY_EXTRAS)) {
    const comm = communitiesByName.get(name);
    if (!comm) continue;
    const updates = {};
    if (!comm.rules || comm.rules.length === 0) updates.rules = extras.rules;
    if (!comm.flairs || comm.flairs.length === 0) updates.flairs = extras.flairs;
    if (Object.keys(updates).length > 0) {
      await Community.updateOne({ _id: comm._id }, { $set: updates });
    }
  }

  // 8. Seed Link Posts + Post Flairs (idempotent)
  const SEED_LINK_POSTS = [
    {
      community: 'programming',
      author: 'marcus_ops',
      title: 'MongoDB Transactions Documentation: Snapshot Isolation & Write Conflicts',
      type: 'link',
      linkUrl: 'https://www.mongodb.com/docs/manual/core/transactions/',
      body: 'Official reference covering snapshot reads, majority write concerns, and `TransientTransactionError` retry guidance.',
      flair: { text: 'Databases', color: '#0F766E' },
      hoursAgo: 7,
    },
    {
      community: 'webdev',
      author: 'alex_dev',
      title: 'MDN Web Docs: Content Security Policy (CSP) Practical Guide',
      type: 'link',
      linkUrl: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP',
      body: 'Great checklist for locking down `script-src`, `connect-src`, and `frame-ancestors` in production apps.',
      flair: { text: 'Security', color: '#D93900' },
      hoursAgo: 12,
    },
    {
      community: 'ai_news',
      author: 'priya_ai',
      title: 'Google Gemini API Docs: Fast Summarization with gemini-2.5-flash',
      type: 'link',
      linkUrl: 'https://ai.google.dev/gemini-api/docs',
      body: 'Reference guide for prompt structure, token budgets, and structured responses.',
      flair: { text: 'LLM Ops', color: '#4F46E5' },
      hoursAgo: 16,
    },
  ];

  for (const spec of SEED_LINK_POSTS) {
    const community = communitiesByName.get(spec.community);
    const author = usersByName.get(spec.author);
    if (!community || !author) continue;
    const exists = await Post.findOne({ community: community._id, title: spec.title }).select('_id');
    if (!exists) {
      const createdAt = hoursAgo(spec.hoursAgo);
      const linkPost = await Post.create({
        community: community._id,
        author: author._id,
        title: spec.title,
        type: 'link',
        linkUrl: spec.linkUrl,
        body: spec.body,
        flair: spec.flair,
        score: 0,
        hotScore: computeHotScore(0, createdAt),
        commentCount: 0,
        status: 'active',
        createdAt,
        updatedAt: createdAt,
      });
      postsList.push(linkPost);
    }
  }

  // Assign tasteful flairs to seeded posts missing one
  const FLAIR_ASSIGNMENTS = [
    ['single-service MERN', { text: 'Architecture', color: '#0045AC' }],
    ['magic-byte image validation', { text: 'Security', color: '#D93900' }],
    ['ACID voting in MongoDB', { text: 'Concurrency', color: '#D93900' }],
    ['nested comment tree', { text: 'Patterns', color: '#0045AC' }],
    ['Light vs Dark mode', { text: 'Dark Mode', color: '#4F46E5' }],
    ['Caching Gemini 2.5 Flash', { text: 'Caching', color: '#0284C7' }],
    ['pushing directly to main', { text: 'Production Fire', color: '#DC2626' }],
  ];
  for (const [snippet, flair] of FLAIR_ASSIGNMENTS) {
    await Post.updateMany(
      { title: { $regex: snippet, $options: 'i' }, flair: null },
      { $set: { flair } }
    );
  }

  // 9. Seed savedPosts for demo_user (idempotent)
  const demoUser = usersByName.get('demo_user');
  const acidPost = postsList.find((p) => p.title.includes('ACID voting'));
  const mernPost = postsList.find((p) => p.title.includes('single-service MERN'));
  if (demoUser && (acidPost || mernPost)) {
    const saveIds = [acidPost?._id, mernPost?._id].filter(Boolean);
    await User.updateOne(
      { _id: demoUser._id },
      { $addToSet: { savedPosts: { $each: saveIds } } }
    );
  }

  // 10. Seed Group Chat Conversation (idempotent)
  const groupName = 'Core Builders';
  let groupConv = await Conversation.findOne({ isGroup: true, name: groupName });
  if (!groupConv) {
    const members = ['demo_user', 'alex_dev', 'sarah_ui', 'marcus_ops']
      .map((n) => usersByName.get(n))
      .filter(Boolean);
    const memberIds = members.map((u) => u._id);
    const unreadMap = {};
    for (const u of members) {
      unreadMap[u._id.toString()] = u.username === 'demo_user' ? 1 : 0;
    }

    groupConv = await Conversation.create({
      participants: memberIds,
      isGroup: true,
      name: groupName,
      createdBy: usersByName.get('alex_dev')._id,
      participantsKey: undefined,
      lastMessageText: '',
      lastMessageSender: null,
      lastMessageAt: null,
      unreadCounts: unreadMap,
    });

    const gMessages = [
      { sender: 'alex_dev', body: 'Welcome to the Core Builders group chat! Try opening /chat for the full workspace.', minsAgo: 25 },
      { sender: 'sarah_ui', body: 'Rules accordions, flairs, and link previews look super crisp in Dark Mode.', minsAgo: 18 },
      { sender: 'marcus_ops', body: 'Just ran the 50-user MongoMemoryReplSet vote storm — 0 drift, 0 skips!', minsAgo: 10 },
    ];
    let lastMsg = null;
    for (const m of gMessages) {
      const sender = usersByName.get(m.sender);
      const createdAt = new Date(Date.now() - m.minsAgo * 60 * 1000);
      lastMsg = await Message.create({
        conversation: groupConv._id,
        sender: sender._id,
        body: m.body,
        readBy: m === gMessages[gMessages.length - 1] ? [sender._id] : memberIds,
        createdAt,
        updatedAt: createdAt,
      });
    }
    if (lastMsg) {
      await Conversation.updateOne(
        { _id: groupConv._id },
        {
          $set: {
            lastMessageText: lastMsg.body,
            lastMessageSender: lastMsg.sender,
            lastMessageAt: lastMsg.createdAt,
          },
        }
      );
    }
  }

  // 11. Seed Sample Reports for ModTools queue (idempotent)
  const memesComm = communitiesByName.get('memes');
  const memePost = postsList.find((p) => p.title.includes('pushing directly to main'));
  if (memesComm && memePost && demoUser) {
    const existingReport = await Report.findOne({ community: memesComm._id, targetId: memePost._id });
    if (!existingReport) {
      await Report.create({
        community: memesComm._id,
        reporter: usersByName.get('marcus_ops')._id,
        targetType: 'Post',
        targetId: memePost._id,
        reason: 'Low effort deploy meme — please verify it stays on topic.',
        status: 'open',
      });
    }
  }
  const progComm = communitiesByName.get('programming');
  if (progComm && acidPost) {
    const existingResolved = await Report.findOne({ community: progComm._id, targetId: acidPost._id });
    if (!existingResolved) {
      await Report.create({
        community: progComm._id,
        reporter: usersByName.get('demo_user')._id,
        targetType: 'Post',
        targetId: acidPost._id,
        reason: 'Double-checking whether this belongs in r/programming or r/webdev.',
        status: 'dismissed',
        resolvedBy: usersByName.get('marcus_ops')._id,
        resolutionAction: 'On-topic database internals post.',
      });
    }
  }

  // 12. Seed Sample Notifications for demo_user (idempotent)
  if (demoUser) {
    const existingNotifCount = await Notification.countDocuments({ recipient: demoUser._id });
    if (existingNotifCount === 0) {
      await Notification.insertMany([
        {
          recipient: demoUser._id,
          actor: usersByName.get('alex_dev')._id,
          type: 'chat_message',
          title: 'New message from u/alex_dev',
          body: 'Awesome—try sending a message here from a second browser tab to see Socket.IO sync live.',
          link: '/chat',
          read: false,
        },
        {
          recipient: demoUser._id,
          actor: usersByName.get('marcus_ops')._id,
          type: 'post_comment',
          title: 'u/marcus_ops commented on your post',
          body: 'My pager felt a disturbance in the force just reading that title.',
          link: memesComm && memePost ? `/r/${memesComm.name}/posts/${memePost._id}` : '/',
          post: memePost?._id || null,
          read: false,
        },
        {
          recipient: demoUser._id,
          actor: usersByName.get('sarah_ui')._id,
          type: 'comment_reply',
          title: 'u/sarah_ui replied to your comment',
          body: 'Famous last words right before someone opens it on a 13" laptop.',
          link: memesComm && memePost ? `/r/${memesComm.name}/posts/${memePost._id}` : '/',
          post: memePost?._id || null,
          read: true,
        },
      ]);
    }
  }

  console.log('[seed] Ensured community rules, flairs, link posts, savedPosts, group chat, reports, and notifications.');
  console.log('[seed] Done! Login with demo_user / Password123! (or alex_dev, sarah_ui, marcus_ops, priya_ai).');
}

function isTransientNetworkError(err) {
  return (
    err?.name === 'MongoNetworkError' ||
    err?.code === 'ECONNRESET' ||
    err?.cause?.code === 'ECONNRESET'
  );
}

async function runSeedWithRetry(maxAttempts = 3, delayMs = 2000) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await seedDatabase();
      return;
    } catch (err) {
      await disconnectDB().catch(() => {});
      if (!isTransientNetworkError(err) || attempt === maxAttempts) {
        throw err;
      }
      console.warn(
        `[seed] Transient network error (${err.code || err.cause?.code || err.name}) on attempt ${attempt}/${maxAttempts}; retrying in ${delayMs}ms...`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

runSeedWithRetry()
  .catch((err) => {
    console.error('[seed] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB();
  });
