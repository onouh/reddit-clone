# Team Contributions & Code Walkthrough Notes

## 1. Roster & ownership matrix

| Slot | Student name | Student ID | GitHub | Modules owned |
| --- | --- | --- | --- | --- |
| 1 · Tech lead, auth & deployment | Omar Ahmed Galal Nouh | 24P0271 | [@onouh](https://github.com/onouh) | Auth, profiles, GridFS media, root/server setup, **deployment** (Render, Docker Compose, Vercel) |
| 2 · App shell & communities | Ahmed Mohamed Mosaad Mohamed Ali Hussein Shata | 24P0272 | [@shata-pepper](https://github.com/shata-pepper) | App shell, themes, client configs, communities, join/leave, reports & Mod Tools |
| 3 · Posts & feeds | Amira Botros Enaam Shehata Henin | 24P0284 | [@Amirabotros](https://github.com/Amirabotros) | Posts, Home/Popular feeds, sorting, pagination, Markdown, submit post |
| 4 · Voting, tests & chat | Youssef Samir Elsoukkary | 24P0335 | [@YouSokary](https://github.com/YouSokary) | **Concurrency-safe vote engine**, unit/integration/E2E tests, **real-time chat** |
| 5 · Comments & notifications | Mennatallah Emad Salah Aly Elnaiad | 24P0249 | [@mennaelnaiad](https://github.com/mennaelnaiad) | Nested comment threads, comment UI, notifications |
| 6 · AI, search & docs | Habiba Ahmed Kotb Metwally | 24P0196 | [@habibaQotb](https://github.com/habibaQotb) | AI summary & thread TL;DR, mod-assist, global search, Swagger/OpenAPI, Postman, DB schema, seed script |

## 2. Code ownership by file

### Member 1 — Auth, profiles, media & deployment (Omar)
- Root: `.env.example`, `.gitignore`, `.prettierrc`, `package.json`, `README.md`
- Deployment: `render.yaml`, `docker-compose.yml`, `client/vercel.json`, `docs/DEPLOYMENT.md`
- `server/package.json`, `server/eslint.config.js`, `server/src/{index,app}.js`, `server/src/routes/index.js`
- `server/src/config/{env,db}.js`, `server/src/middleware/{auth,upload,validate,errorHandler}.js`
- `server/src/models/User.js`, `server/src/services/gridfsService.js`
- `server/src/controllers/{auth,user,media}Controller.js`, `server/src/routes/{auth,user,media}Routes.js`
- `client/src/api/{client,authApi,userApi}.js`, `client/src/context/AuthContext.jsx`
- `client/src/components/auth/AuthModal.jsx`, `client/src/components/common/{Avatar.jsx,formatUtils.js}`
- `client/src/components/user/{EditProfileModal,ProfileSidebarCard}.jsx`, `client/src/pages/UserProfilePage.jsx`

**Walkthrough prompts**
1. Why is the 15-minute access token kept in memory while the 7-day refresh token is an HttpOnly cookie? What changes when the client and API are on different domains?
2. Trace a 401 through the single-flight refresh in `client.js` to `POST /api/auth/refresh` and back.
3. How does `refreshTokenVersion` revoke every session on logout, and why is `passwordHash` `select: false`?
4. How does the magic-byte check in `upload.js` block an SVG renamed to `.png`, and why is media served with `nosniff`?
5. What does each deployment file (`render.yaml`, `docker-compose.yml`, `vercel.json`) configure?

### Member 2 — App shell, communities & moderation (Ahmed)
- Client configs: `client/package.json`, `client/eslint.config.js`, `client/index.html`, `client/postcss.config.js`, `client/tailwind.config.js`, `client/vite.config.js`
- `client/src/{main.jsx,App.jsx}`, `client/src/styles/{index,tokens}.css`, `client/src/context/ThemeContext.jsx`
- `client/src/components/common/{Modal,Toast}.jsx`, `client/src/components/layout/{AppShell,Header,LeftSidebar,RightRail}.jsx`
- `server/src/models/{Community,CommunityMember,Report}.js`, `server/src/controllers/{community,report}Controller.js`, `server/src/routes/{community,report}Routes.js`
- `client/src/api/{communityApi,reportApi}.js`
- `client/src/components/community/{CommunityInfoCard,CreateCommunityModal,PopularCommunitiesCard,ReportModal}.jsx`
- `client/src/pages/{CommunityPage,ExploreCommunitiesPage,ModToolsPage}.jsx`, `docs/REA_UI_AUDIT.md`

**Walkthrough prompts**
1. How do the CSS-variable tokens in `tokens.css` implement light/dark mode, and how is the theme remembered?
2. Walk through join/leave: how do the unique `{ community, user }` index and the transaction keep `memberCount` exact under concurrent clicks?
3. How does the creator become a moderator, and where are mod-only actions checked?
4. Trace a report from `ReportModal` to the Mod Tools queue to its resolution.
5. How does `AppShell` build the responsive 3-column layout?

### Member 3 — Posts, feeds, sorting & pagination (Amira)
- `server/src/models/Post.js`, `server/src/utils/{hotScore,pagination}.js`
- `server/src/controllers/postController.js`, `server/src/routes/postRoutes.js`
- `client/src/api/postApi.js`, `client/src/components/common/{Markdown.jsx,recentHistory.js}`
- `client/src/components/post/{PaginationBar,PostCard,RecentPostsCard,SortBar}.jsx`
- `client/src/pages/{FeedPage,SubmitPostPage}.jsx`

**Walkthrough prompts**
1. Explain the `hotScore` formula: why a logarithm of the score, and what the time term does.
2. What do Hot, New and Top each sort by, and which compound index serves each?
3. How do the Home and Popular feed queries differ?
4. How is Markdown rendered safely (sanitization, allowed URL schemes)?
5. Why is post delete an atomic `findOneAndDelete`, and how is the author's karma rolled back?

### Member 4 — Concurrency-safe voting, tests & real-time chat (Youssef)
- Voting: `server/src/models/Vote.js`, `server/src/services/voteService.js`, `server/src/controllers/voteController.js`, `server/src/routes/voteRoutes.js`, `client/src/api/voteApi.js`, `client/src/components/post/VotePill.jsx`
- Tests: `server/tests/{voting.concurrency,api.integration}.test.js`, `playwright.config.js`, `e2e/{helpers,reddit-clone.spec}.js`
- Chat: `server/src/models/{Conversation,Message}.js`, `server/src/services/chatService.js`, `server/src/controllers/chatController.js`, `server/src/routes/chatRoutes.js`, `server/src/socket/chatSocket.js`, `client/src/api/chatApi.js`, `client/src/context/ChatContext.jsx`, `client/src/components/chat/ChatDrawer.jsx`, `client/src/pages/ChatPage.jsx`

**Walkthrough prompts**
1. Build the vote delta table (`none → +1`, `+1 → -1`, `+1 → 0`). Why is a flip `±2`?
2. Why is a unique `{ user, targetType, targetId }` index not enough on its own, and what does the snapshot transaction add?
3. Which errors are retried (`WriteConflict`, `11000`, transient transaction errors), and why is retrying safe?
4. What do the 25-conflicting-votes and 50-user storm tests assert, and why does `MongoMemoryReplSet` matter?
5. How does the Socket.IO handshake authenticate, and how does `participantsKey` guarantee one DM room per pair?

### Member 5 — Comments, nested threads & notifications (Mennatallah)
- `server/src/models/{Comment,Notification}.js`
- `server/src/services/{commentTreeService,notificationService}.js`
- `server/src/controllers/{comment,notification}Controller.js`, `server/src/routes/{comment,notification}Routes.js`
- `client/src/api/{commentApi,notificationApi}.js`, `client/src/context/NotificationContext.jsx`
- `client/src/components/comment/{CommentComposer,CommentNode}.jsx`, `client/src/pages/PostDetailPage.jsx`

**Walkthrough prompts**
1. How do `parentComment` and `depth` let the whole thread load in one indexed query instead of N+1?
2. How does the `O(N)` tree builder work, and what does the 3-color cycle check protect against?
3. Why do `[deleted]` and `[removed by moderator]` stubs keep their child replies?
4. Why must `commentCount` be decremented atomically?
5. Trace a reply notification from creation to the `notification:new` event in the recipient's browser.

### Member 6 — AI summarization, search, API/DB docs & seed (Habiba)
- `server/src/services/aiService.js`, `client/src/components/post/AiSummaryBox.jsx`
- `server/src/controllers/searchController.js`, `server/src/routes/searchRoutes.js`, `client/src/api/searchApi.js`
- `client/src/components/layout/SearchBar.jsx`, `client/src/pages/SearchResultsPage.jsx`
- `server/src/config/swagger.js`, `server/docs/openapi.yaml`, `docs/reddit-clone.postman_collection.json`
- `docs/{database-schema.md,database-schema.svg}`, `scripts/render-schema.mjs`
- `server/src/seeds/seed.js`, `docs/{CONTRIBUTIONS.md,DISCUSSION_GUIDE.md}`

**Walkthrough prompts**
1. Walk through the SHA-256 cache check and what invalidates a summary when a post is edited.
2. What happens when `GEMINI_API_KEY` is missing or the provider times out? Show the fallback chain.
3. How is prompt injection from post content mitigated, and why is the AI output XSS-safe?
4. How is search protected from regex injection and ReDoS, and how does the community scope chip work?
5. What makes the seed script idempotent, and how does it reconcile scores and karma?

## 3. Shared responsibilities

| Area | Primary | Reviewer |
| --- | --- | --- |
| `.env.example` / secret hygiene | Member 1 | Member 6 |
| OpenAPI ↔ route parity | Member 6 | Member 3 |
| Seed demo data (`server/src/seeds/seed.js`) | Member 6 | Member 2 |
| Concurrency sign-off (voting & membership) | Member 4 | Member 2 |
| Cross-device UI audit (light/dark, mobile) | Member 2 | Member 5 |

## 4. Verification log

- [ ] `npm test` passes locally (paste the test output / CI link): `[link or date]`
- [ ] Concurrency tests executed: `[date · result]`
- [ ] Every Swagger endpoint exercised against the deployed API: `[date · notes]`
- [ ] Deployed URL tested on desktop + mobile, light + dark: `https://threadit-zeta.vercel.app/ · [browsers]`

## 5. Academic integrity note

The Week 15 discussion grades each student individually. Before the discussion, each member must be able to:

1. Open their owned files and explain the data flow without notes.
2. Explain one bug they fixed and how they found it.
3. Explain how their module interacts with at least two other modules.
4. Reproduce the concurrency argument for voting and the authorization rules for their endpoints.
