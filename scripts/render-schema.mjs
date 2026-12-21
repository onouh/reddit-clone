import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outPath = path.resolve(__dirname, '../docs/database-schema.svg');

const WIDTH = 1480;
const HEIGHT = 1040;

const tables = [
  {
    id: 'User',
    title: 'users',
    color: '#D93900',
    x: 40,
    y: 90,
    w: 290,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['UK', 'usernameLower', 'String (idx)'],
      ['UK', 'email', 'String (idx)'],
      ['', 'passwordHash', 'String (select:false)'],
      ['', 'refreshTokenVersion', 'Number (select:false)'],
      ['', 'displayName / bio', 'String'],
      ['FK', 'avatarFileId', 'ObjectId -> media'],
      ['FK', 'savedPosts[]', 'ObjectId -> Post'],
      ['', 'postKarma / commentKarma', 'Number (atomic)'],
    ],
  },
  {
    id: 'Community',
    title: 'communities',
    color: '#0045AC',
    x: 400,
    y: 90,
    w: 290,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['UK', 'nameLower', 'String (idx)'],
      ['', 'description', 'String'],
      ['FK', 'iconFileId / bannerFileId', 'ObjectId -> media'],
      ['FK', 'creator', 'ObjectId -> User'],
      ['FK', 'moderators[]', 'ObjectId -> User'],
      ['FK', 'bannedUsers[]', 'ObjectId -> User'],
      ['', 'rules[] / flairs[]', 'SubDoc arrays'],
      ['', 'memberCount', 'Number (txn-safe)'],
    ],
  },
  {
    id: 'CommunityMember',
    title: 'communitymembers',
    color: '#0284C7',
    x: 400,
    y: 380,
    w: 290,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['FK', 'community', 'ObjectId -> Community'],
      ['FK', 'user', 'ObjectId -> User'],
      ['', 'joinedAt', 'Date'],
      ['UK', '{ community, user }', 'Unique compound idx'],
    ],
  },
  {
    id: 'Post',
    title: 'posts',
    color: '#0A7A5A',
    x: 760,
    y: 90,
    w: 320,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['FK', 'community', 'ObjectId -> Community'],
      ['FK', 'author', 'ObjectId -> User'],
      ['', 'title / body', 'String (Markdown)'],
      ['', 'type', 'text | image | link'],
      ['FK', 'imageFileId / linkUrl', 'media | http(s) URL'],
      ['', 'flair', '{ text, color }'],
      ['', 'score / hotScore', 'Number (indexed)'],
      ['', 'commentCount / status', 'active | removed'],
      ['', 'aiSummary + Hash + Provider', 'Cached SHA-256'],
      ['', 'aiThreadSummary + Hash', 'Thread TL;DR cache'],
    ],
  },
  {
    id: 'Comment',
    title: 'comments',
    color: '#0F766E',
    x: 1140,
    y: 90,
    w: 300,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['FK', 'post', 'ObjectId -> Post'],
      ['FK', 'author', 'ObjectId -> User'],
      ['FK', 'parentComment', 'ObjectId -> Comment | null'],
      ['', 'depth', 'Number (0..12)'],
      ['', 'body', 'String (Markdown)'],
      ['', 'score / status', 'active|deleted|removed'],
      ['FK', 'removedBy', 'ObjectId -> User | null'],
    ],
  },
  {
    id: 'Vote',
    title: 'votes',
    color: '#B45309',
    x: 1140,
    y: 380,
    w: 300,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['FK', 'user', 'ObjectId -> User'],
      ['', 'targetType', 'Post | Comment'],
      ['FK', 'targetId', 'ObjectId (poly FK)'],
      ['', 'value', '1 | -1'],
      ['UK', '{user, targetType, targetId}', 'Unique ACID idx'],
    ],
  },
  {
    id: 'Report',
    title: 'reports',
    color: '#BE123C',
    x: 760,
    y: 445,
    w: 320,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['FK', 'community', 'ObjectId -> Community'],
      ['FK', 'reporter / resolvedBy', 'ObjectId -> User'],
      ['', 'targetType / targetId', 'Post | Comment'],
      ['', 'reason', 'String (3..500)'],
      ['', 'status', 'open|resolved|dismissed'],
      ['', 'resolutionAction', 'String | null'],
      ['', 'aiAssistCache', 'Advisory JSON'],
    ],
  },
  {
    id: 'Conversation',
    title: 'conversations',
    color: '#6D28D9',
    x: 40,
    y: 455,
    w: 290,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['FK', 'participants[]', 'ObjectId[] -> User'],
      ['', 'isGroup / name', 'Boolean / String (<=80)'],
      ['FK', 'createdBy', 'ObjectId -> User | null'],
      ['UK', 'participantsKey', 'Partial unique (DM)'],
      ['', 'lastMessageText / At', 'String / Date'],
      ['', 'unreadCounts', 'Map<userId, Number>'],
    ],
  },
  {
    id: 'Message',
    title: 'messages',
    color: '#7C3AED',
    x: 40,
    y: 740,
    w: 290,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['FK', 'conversation', 'ObjectId -> Conversation'],
      ['FK', 'sender', 'ObjectId -> User'],
      ['', 'body', 'String (1..2000)'],
      ['FK', 'readBy[]', 'ObjectId[] -> User'],
      ['', 'createdAt', 'Indexed (-1)'],
    ],
  },
  {
    id: 'Notification',
    title: 'notifications',
    color: '#4F46E5',
    x: 400,
    y: 710,
    w: 290,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['FK', 'recipient / actor', 'ObjectId -> User'],
      ['', 'type', 'reply|comment|chat|mod'],
      ['', 'title / body / link', 'String (safe path)'],
      ['FK', 'post / comment / conv', 'Optional refs'],
      ['', 'read', 'Boolean (indexed)'],
    ],
  },
  {
    id: 'GridFS',
    title: 'media.files / media.chunks (GridFS)',
    color: '#334155',
    x: 760,
    y: 745,
    w: 360,
    fields: [
      ['PK', '_id', 'ObjectId'],
      ['', 'filename / length', 'max 5 MB'],
      ['', 'contentType', 'PNG | JPEG | WEBP | GIF'],
      ['', 'metadata', '{ kind, owner, seedKey }'],
      ['', 'Security', 'Magic-byte + nosniff + sandbox'],
    ],
  },
];

const edges = [
  ['M 330 165 L 400 165', 'creates / mods'],
  ['M 330 220 C 365 220 365 445 400 445', 'joins'],
  ['M 545 335 L 545 380', 'has'],
  ['M 690 165 L 760 165', 'contains'],
  ['M 1080 165 L 1140 165', 'has'],
  ['M 1080 245 C 1110 245 1110 475 1140 475', 'votes'],
  ['M 1290 330 L 1290 380', 'votes'],
  ['M 920 390 L 920 445', 'reported'],
  ['M 185 350 L 185 455', 'participates'],
  ['M 185 670 L 185 740', 'contains'],
  ['M 330 580 C 365 580 365 790 400 790', 'emits'],
  ['M 920 695 L 920 745', 'streams'],
];

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderTable(t) {
  const rowH = 26;
  const headerH = 34;
  const h = headerH + t.fields.length * rowH + 10;
  const rows = t.fields
    .map(([badge, name, type], idx) => {
      const ry = t.y + headerH + 18 + idx * rowH;
      const badgeColor =
        badge === 'PK'
          ? '#D93900'
          : badge === 'UK'
            ? '#B45309'
            : badge === 'FK'
              ? '#0284C7'
              : '#64748B';
      return `
    <g>
      ${badge ? `<rect x="${t.x + 10}" y="${ry - 12}" width="24" height="16" rx="4" fill="${badgeColor}" opacity="0.16"/><text x="${t.x + 22}" y="${ry}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${badgeColor}">${escapeXml(badge)}</text>` : ''}
      <text x="${t.x + 42}" y="${ry}" font-size="11.5" font-weight="600" fill="#111827">${escapeXml(name)}</text>
      <text x="${t.x + t.w - 10}" y="${ry}" text-anchor="end" font-size="10.5" fill="#475569">${escapeXml(type)}</text>
    </g>`;
    })
    .join('\n');

  return `
  <g filter="url(#cardShadow)">
    <rect x="${t.x}" y="${t.y}" width="${t.w}" height="${h}" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.2"/>
    <path d="M ${t.x} ${t.y + 12} Q ${t.x} ${t.y} ${t.x + 12} ${t.y} L ${t.x + t.w - 12} ${t.y} Q ${t.x + t.w} ${t.y} ${t.x + t.w} ${t.y + 12} L ${t.x + t.w} ${t.y + headerH} L ${t.x} ${t.y + headerH} Z" fill="${t.color}"/>
    <text x="${t.x + 14}" y="${t.y + 22}" font-size="13" font-weight="700" fill="#FFFFFF">${escapeXml(t.title)}</text>
    ${rows}
  </g>`;
}

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif">
  <defs>
    <filter id="cardShadow" x="-8%" y="-8%" width="116%" height="118%">
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#0F172A" flood-opacity="0.08"/>
    </filter>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B"/>
    </marker>
  </defs>

  <rect width="${WIDTH}" height="${HEIGHT}" fill="#F8FAFC"/>
  <rect x="40" y="20" width="1400" height="52" rx="12" fill="#0F172A"/>
  <text x="64" y="52" font-size="20" font-weight="800" fill="#FFFFFF">Anti Reddit Clone — MongoDB / Mongoose Schema (10 Collections + GridFS)</text>
  <text x="1416" y="51" text-anchor="end" font-size="12" fill="#94A3B8">ACID Snapshot Voting • HttpOnly Refresh Rotation • Group Chat • Reports &amp; Notifications</text>

  <g stroke="#64748B" stroke-width="1.6" fill="none" stroke-dasharray="5 3" marker-end="url(#arrow)">
    ${edges.map(([d]) => `<path d="${d}"/>`).join('\n    ')}
  </g>

  ${tables.map(renderTable).join('\n')}

  <g>
    <rect x="1140" y="745" width="300" height="175" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.2" filter="url(#cardShadow)"/>
    <rect x="1140" y="745" width="300" height="32" rx="12" fill="#1E293B"/>
    <text x="1156" y="766" font-size="12.5" font-weight="700" fill="#FFFFFF">Legend &amp; ACID Invariants</text>
    <text x="1156" y="798" font-size="11" fill="#334155"><tspan font-weight="700" fill="#D93900">PK</tspan> Primary Key   <tspan font-weight="700" fill="#B45309">UK</tspan> Unique Index   <tspan font-weight="700" fill="#0284C7">FK</tspan> Reference</text>
    <text x="1156" y="824" font-size="11" fill="#334155">1. Vote count per (user, target) &lt;= 1</text>
    <text x="1156" y="846" font-size="11" fill="#334155">2. target.score === SUM(Vote.value)</text>
    <text x="1156" y="868" font-size="11" fill="#334155">3. memberCount === count(Memberships)</text>
    <text x="1156" y="890" font-size="11" fill="#334155">4. Group chats omit participantsKey</text>
  </g>

  <text x="740" y="1014" text-anchor="middle" font-size="11" fill="#64748B">Generated automatically via npm run schema:svg (scripts/render-schema.mjs)</text>
</svg>
`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, svg, 'utf8');
console.log(`[schema:svg] Wrote ${outPath} (${Buffer.byteLength(svg, 'utf8')} bytes)`);
