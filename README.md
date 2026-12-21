# Anti Reddit Clone

A full-stack **MERN** Reddit Clone pairing modern Shreddit Light/Dark UI fidelity with **MongoDB ACID transactions**, **in-memory JWT + HttpOnly refresh cookie rotation**, **GridFS image storage**, **multi-provider AI with offline extractive fallback**, **1:1 & Group Socket.IO Chat**, **live notifications**, **community moderation tools**, and **self-contained `MongoMemoryReplSet` tests**.

![Database Schema](./docs/database-schema.svg)

---

## Feature Highlights
- **Hardened Auth**: 15-minute in-memory HS256 access token + 7-day `HttpOnly` refresh cookie rotation with `refreshTokenVersion` revocation (**zero JWT in `localStorage`**).
- **Rich Posts & Safe Markdown**: Text, GridFS Image, and validated `http:`/`https:` Link posts, community **flairs**, **Save/Saved** bookmarks, `marked` + `DOMPurify` sanitized Markdown rendering.
- **Concurrency-Safe ACID Transactions**: Snapshot isolation + majority write concern + bounded retries for both **voting** (unique `{ user, targetType, targetId }`, atomic `score`/`hotScore`/karma) and **community join/leave** (`memberCount` sync).
- **Nested Comments**: `O(N)` cycle-safe tree builder (`.replies`, depth ≤12), `best`/`top`/`new` sorting, `OP`/`MOD` badges, soft-delete `[deleted]` / `[removed by moderator]` stub preservation.
- **Multi-Provider AI + Offline Fallback**: Gemini (`@google/genai`) + OpenAI + deterministic **local extractive fallback**, SHA-256 `contentHash` caching across **Post Summary**, **Thread Digest**, and **human-in-the-loop Mod-Assist**.
- **Communities & Moderation Tools (`/r/:name/mod`)**: Rules accordion, flairs manager, ban/unban enforcement, reports queue with AI Mod-Assist advisory cards.
- **Real-Time 1:1 & Group Chat (`/chat` + floating drawer)**: JWT-authenticated Socket.IO, multi-tab online presence, multi-user typing indicators, read receipts, unread badges, and partial unique index allowing arbitrary group chats.
- **Live Notifications Bell**: Header popover with unread badge synced over the shared Socket.IO connection (`notification:new`).
- **GridFS Media Security**: 5 MB cap + magic-byte signature validation (blocking SVG/HTML XSS), `nosniff`, `CSP: default-src 'none'; sandbox`, immutable caching.

---

## Quick Start

### 1. Configure Environment
```powershell
Copy-Item .env.example .env
```
Key variables (see [`.env.example`](./.env.example)): `MONGODB_URI`, `JWT_SECRET` (≥32 chars in prod), `JWT_REFRESH_SECRET` (≥32 chars in prod), `CLIENT_URL`, optional `AI_PROVIDER` (`gemini`|`openai`), `GEMINI_API_KEY`, `OPENAI_API_KEY`, `CROSS_SITE_COOKIES`.

See [OAuth setup](docs/oauth.md) to enable Google, Apple, or GitHub on the login and signup forms.

### 2. Optional Local MongoDB Replica Set
```powershell
docker compose up -d
```

### 3. Install, Seed & Run
```powershell
npm.cmd --prefix server install
npm.cmd --prefix client install
npm.cmd run seed
npm.cmd run dev
```
- Frontend: `http://localhost:5173`
- Backend Health: `http://localhost:5000/api/health`
- Swagger UI: `http://localhost:5000/api-docs`

---

## Demo Credentials (Password: `Password123!`)
| Username | Email | Highlights |
| :--- | :--- | :--- |
| `demo_user` | `demo@antireddit.dev` | Mod of `r/memes`, saved posts, unread DM & **Core Builders** group chat, bell notifications |
| `alex_dev` | `alex@antireddit.dev` | Mod of `r/webdev`, `r/javascript`, `r/programming` |
| `sarah_ui` | `sarah@antireddit.dev` | Mod of `r/design`, `r/memes` |
| `marcus_ops` | `marcus@antireddit.dev` | Mod of `r/programming`, `r/webdev` |
| `priya_ai` | `priya@antireddit.dev` | Mod of `r/ai_news` |

---

## Verification & Quality Scripts
| Command | Action |
| :--- | :--- |
| `npm.cmd run lint` | Run ESLint v9 flat config across `server` and `client` |
| `npm.cmd run build` | Build production React SPA (`client/dist`) |
| `npm.cmd test` | Run self-contained unit, integration, Socket.IO & `MongoMemoryReplSet` stress tests (**0 skips!**) |
| `npm.cmd run test:concurrency` | Run ACID voting & join/leave concurrency storms in `MongoMemoryReplSet` |
| `npm.cmd run test:e2e` | Run Playwright end-to-end flows (`e2e/reddit-clone.spec.js`) |
| `npm.cmd run schema:svg` | Regenerate [`docs/database-schema.svg`](./docs/database-schema.svg) |
| `npm.cmd run seed` | Run idempotent database + pure-JS PNG GridFS seed |

---

## Deliverables & Documentation
- **OpenAPI 3.0.3 / Swagger**: [`server/docs/openapi.yaml`](./server/docs/openapi.yaml) (live at `/api-docs`)
- **Postman Collection (v2.1)**: [`docs/reddit-clone.postman_collection.json`](./docs/reddit-clone.postman_collection.json)
- **Database Schema (SVG + Mermaid)**: [`docs/database-schema.svg`](./docs/database-schema.svg) & [`docs/database-schema.md`](./docs/database-schema.md)
- **Deployment Guide**: [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) (`render.yaml`, `docker-compose.yml`, `client/vercel.json`)
- **Oral Discussion Cheat Sheet**: [`docs/DISCUSSION_GUIDE.md`](./docs/DISCUSSION_GUIDE.md)
- **Team Contributions Matrix**: [`docs/CONTRIBUTIONS.md`](./docs/CONTRIBUTIONS.md)
