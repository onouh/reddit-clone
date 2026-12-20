# Deployment Guide (Render + Atlas + Docker + Vercel)

Anti Reddit Clone runs cleanly as a **single Render Web Service** (`render.yaml`), locally with a **MongoDB 7 replica set** (`docker-compose.yml`), or with a **split frontend on Vercel** (`client/vercel.json`).

---

## Option 1: Single Render Web Service (`render.yaml`) — Recommended
In production (`NODE_ENV=production`), Express serves REST `/api/*`, Swagger `/api-docs`, GridFS `/api/media/:fileId`, Socket.IO `/socket.io/*`, and the compiled Vite SPA from `client/dist`.

1. **Create a MongoDB Atlas M0 cluster** (all Atlas clusters run as replica sets, enabling ACID transactions). Copy your SRV connection string.
2. *(Optional)* Seed demo data once:
   ```powershell
   $env:MONGODB_URI="mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/reddit_clone?retryWrites=true&w=majority"
   npm.cmd run seed
   ```
3. Push to GitHub (`.env` is gitignored). In Render, choose **New -> Blueprint** and select this repo.
4. `render.yaml` automatically configures:
   - **Build Command**: `npm run build`
   - **Start Command**: `npm start` (binds to Render's injected `PORT` dynamically — no hardcoded `PORT`!)
   - **Health Check Path**: `/api/health`
   - Auto-generated `JWT_SECRET` and `JWT_REFRESH_SECRET` (both >= 32 chars; production server fails fast if weaker).
5. Fill in the `sync: false` environment variables:
   - `MONGODB_URI`: MongoDB Atlas SRV string
   - `CLIENT_URL`: Your Render URL, e.g. `https://anti-reddit-clone.onrender.com` (no trailing slash)
   - `AI_PROVIDER`: `gemini` or `openai` (if key is omitted, AI automatically degrades to the **local extractive fallback**!)
   - `GEMINI_API_KEY` / `OPENAI_API_KEY`: Optional provider keys
   - `CROSS_SITE_COOKIES`: `false` (same-origin Render setup)

---

## Option 2: Split Frontend on Vercel (`client/vercel.json`)
If deploying `client/` separately to Vercel:
1. Set Vercel **Root Directory** to `client` (SPA rewrites configured via [`client/vercel.json`](../client/vercel.json)).
2. Configure `VITE_API_URL` if needed, and on the Render backend set:
   - `CLIENT_URL=https://<your-vercel-app>.vercel.app`
   - `CROSS_SITE_COOKIES=true` (enables `SameSite=None; Secure` for HttpOnly refresh cookie rotation across origins).

---

## Option 3: Local MongoDB 7 Replica Set (`docker-compose.yml`)
Start a local MongoDB replica set (`rs0`) with automatic initialization for local development and ACID transaction testing:
```powershell
docker compose up -d
```
Then set in `.env`:
```env
MONGODB_URI=mongodb://localhost:27017/reddit_clone?replicaSet=rs0
JWT_SECRET=replace-with-a-random-string-at-least-32-chars-long
JWT_REFRESH_SECRET=replace-with-a-different-random-string-32-chars-long
```
Run `npm.cmd run seed` and `npm.cmd run dev`.

---

## Post-Deployment Verification Checklist
- `GET /api/health` -> `200` with `"dbState": "connected"`
- `GET /api-docs` -> Interactive OpenAPI 3.0.3 Swagger UI
- Login as `demo_user` / `Password123!` sets an `HttpOnly` `refreshToken` cookie (no JWT in `localStorage`!)
- AI Post Summary, Thread Digest, and Mod-Assist work online (Gemini/OpenAI) and offline (Local Extractive Fallback)
- GridFS images load from `/api/media/:fileId` with `nosniff` + sandbox CSP
- Live 1:1 Chat, Group Chat (`/chat`), and Bell Notifications sync over WebSocket (`wss://`)
- Deep link refresh on `/r/programming`, `/r/memes/mod`, `/chat`, and `/u/demo_user` serves the SPA (no 404)
