# Oral Discussion Q&A Cheat Sheet

Concise, evidence-based talking points covering the architecture, ACID guarantees, security model, AI fallback, and real-time design of Anti Reddit Clone (for the 30% oral discussion).

---

## 1. Security: In-Memory Access Token + HttpOnly Refresh Rotation
**Q: Why avoid storing JWTs in `localStorage`?**
- Any XSS payload could read `localStorage.getItem('token')` and exfiltrate a 7-day credential.
- Our architecture keeps the **15-minute HS256 access token strictly in JS memory** (`client/src/api/client.js`) and stores the **7-day refresh token in an `HttpOnly` cookie** (`path: '/api/auth'`, `sameSite: 'lax'` or `'none'` + `secure` when `CROSS_SITE_COOKIES=true`).
- On page load, `AuthContext` calls `POST /api/auth/refresh` silently. On `401`, Axios runs a **single-flight refresh** queuing concurrent failed requests so only one rotation hits the server.
- Every user has a `refreshTokenVersion` (`select: false`). Logging out increments it, immediately revoking all previously issued refresh cookies server-side.
- Both `JWT_SECRET` and `JWT_REFRESH_SECRET` must be **>= 32 characters in production** or startup throws fatally.

---

## 2. Concurrency-Safe ACID Voting & Membership
**Q: How do you prove double-votes and race conditions cannot corrupt counts or karma?**
1. **Unique compound indexes**: `{ user, targetType, targetId }` on `Vote`, and `{ community, user }` on `CommunityMember`.
2. **MongoDB ACID Transactions**: Both `voteService.castVote()` and `communityController.joinCommunity()`/`leaveCommunity()` run inside `session.withTransaction()` with `readConcern: 'snapshot'` and `writeConcern: 'majority'`.
3. **Reads inside the snapshot**: `voteService` reads the target post/comment **inside** the transaction, blocks voting on removed/deleted content, computes `delta = nextValue - prevValue` (`-2..+2`), updates `Vote`, atomically `$inc`s `score`, recalculates `Post.hotScore`, and `$inc`s author `postKarma`/`commentKarma`.
4. **Bounded Retry Loop**: Up to 8 linear+jitter retries covering `TransientTransactionError`, `UnknownTransactionCommitResult`, `WriteConflict` (`112`), and duplicate-key race (`11000`).
5. **Self-Contained Proof**: `server/tests/voting.concurrency.test.js` spins up `MongoMemoryReplSet` (zero external DB needed, **0 skips**!) and fires:
   - **25 concurrent conflicting votes** (`+1`/`-1`/`0`) from 1 user
   - **50-user concurrent vote storm**
   - **Concurrent join/leave membership storm**
   - Asserts `Vote.count <= 1`, `post.score === SUM(Vote.value)`, exact author karma, and exact `memberCount`.

---

## 3. Multi-Provider AI + Local Extractive Fallback & Caching
**Q: What happens during a live demo if `GEMINI_API_KEY` is missing or rate-limited?**
- `server/src/services/aiService.js` supports **Gemini (`@google/genai`)**, **OpenAI**, and a deterministic **local extractive fallback** that ranks key sentences/bullets using term frequency & position — demos **never** crash with `503`!
- Three AI capabilities:
  1. **Post Summary** (`POST /api/posts/:id/summarize`)
  2. **Thread Digest** (`POST /api/posts/:id/summarize-thread`) summarizing the post + discussion consensus
  3. **Human-in-the-Loop Mod-Assist** (`POST /api/communities/:name/mod/reports/:reportId/assist`) providing advisory triage without auto-banning or auto-deleting
- **SHA-256 `contentHash` caching**: Every summary stores its input hash, timestamp, and provider (`gemini` / `openai` / `local`). Unchanged content returns immediately with `cached: true`; editing a post or adding comments changes the hash and triggers a fresh generation. Conditional writes (`findOneAndUpdate`) prevent TOCTOU overwrites if content changes mid-flight.

---

## 4. Safe Markdown, GridFS Uploads & Defense in Depth
- **Markdown XSS Protection**: `client/src/components/common/Markdown.jsx` parses GFM via `marked` and sanitizes via `DOMPurify` — forbidding `<script>`, `<style>`, `<iframe>`, `<svg>`, `<form>`, `<object>`, allowing only `http:`/`https:`/`mailto:`/relative URLs, and forcing `target="_blank" rel="noopener noreferrer"`. It is the sole approved HTML renderer in the entire frontend.
- **GridFS Uploads**: 5 MB cap + **magic-byte inspection** (`detectImageMime` checking JPEG/PNG/GIF/WEBP headers, blocking SVG/HTML XSS payloads). Served via `/api/media/:fileId` with `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, and immutable caching.
- **Strict Global CSP**: `helmet` applies `script-src 'self'` globally, relaxing `'unsafe-inline'` solely for `/api-docs` Swagger UI. CORS defaults to `[]` in production (never trusts localhost unless configured).
- **NoSQL / ReDoS / Mass Assignment**: `.isString()` input guards, strict `typeof === 'number' && Number.isInteger` vote validation, escaped regex with `MAX_QUERY_LENGTH=100`, `page <= 100000`, `limit` caps, `1mb` JSON limit (`413 PAYLOAD_TOO_LARGE`), and explicit field whitelisting.

---

## 5. Nested Comment Trees & Moderation Workflow
- Single indexed query (`{ post: 1, createdAt: 1 }`) -> `commentTreeService.buildCommentTree()` runs in **O(N)** with **3-color cycle detection** (breaks self-ref or `A <-> B` cycles by promoting to root rather than dropping nodes).
- Soft-deleted (`[deleted]`) and mod-removed (`[removed by moderator]`) comments keep child replies attached while stripping author metadata.
- Communities support `rules[]`, `flairs[]`, `bannedUsers[]`, and a full `/r/:name/mod` queue for open/resolved/dismissed reports with atomic comment/post removal and karma rollback on author delete.

---

## 6. Real-Time 1:1 Chat, Group Chat & Live Notifications
- **Single Shared Socket.IO Connection**: `ChatContext` authenticates via JWT in `socket.handshake.auth.token` (never `?token=` query strings), exposes `subscribeSocketEvent()` so `NotificationContext` shares the exact same socket.
- **1:1 DMs vs Group Chats**: `Conversation.participantsKey` has a **partial unique index** (`{ isGroup: false }`, sparse), guaranteeing unique DM rooms while omitting `participantsKey` (`undefined`) on Group Chats (2–20 participants).
- **Multi-Tab Presence & Throttling**: `onlineUserSockets` tracks `userId -> Set<socketId>`. `chat:typing` validates ObjectId format and enforces a **500ms per-socket cooldown** to prevent DB amplification.
- **Live Notifications**: Replies, post comments, chat messages, and mod actions persist to `Notification` and emit `notification:new` directly to `user:<recipientId>`.
