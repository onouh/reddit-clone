# REA Runtime UI Audit — Authenticated Reddit ("Shreddit") Alignment

Methodology adapted from [`morluto/rea`](https://github.com/morluto/rea) (`reverse-engineer-anything` runtime-observation workflow): every UI alignment below is separated into **observed runtime evidence** from live authenticated `https://www.reddit.com` (`1440×900` & `1024×900`, Light `html.theme-beta.theme-light` & Dark `html.theme-beta.theme-dark`), **prior-build gaps**, and **applied changes**.

> No private account data, credentials, or cookies are recorded in this document. External stylesheet variables referenced by runtime classes were distinguished from inline computed layout properties (`--flex-nav-*`) and screenshot-observed colors.

## 1. Observed Authenticated Reddit Surfaces & Exact Measurements

| Surface | Observed Runtime Evidence |
|---|---|
| **Global Shell** | Sticky `57px` header; `flex-left-nav-container` `--flex-nav-expanded-size: 272px`, `--flex-nav-closed-size: 32px`, `300ms`/`250ms` cubic-bezier transitions; `<1200px` hides left sidebar behind hamburger drawer; `1034px` community width (`694px` feed + `24px` gap + `316px` right rail). |
| **Top Header** | `560×42px` pill search bar with `32px` inline removable context chip (`r/name ×`); logged-in right cluster: `Chat` (`40×40`) → `+ Create` (`40px` pill) → `Notifications` (`40×40`) → `User Avatar` (`40×40` w/ green online dot); `256px` profile menu (`64px` header row, `48px` menu rows, toggle switch for Dark Mode). |
| **Left Navigation** | Primary items (`Home`, `Popular`, `+ Start a community`), collapsible `RECENT`, `COMMUNITIES` (+ create), `RESOURCES`; `221×40px` rounded rows; floating `32×32px` collapse circle at `top: 20px; right: -16px`. |
| **Home / Popular Feed** | `Card` / `Compact` view switcher (`32px` pill); `694px` post stream with `1px` bottom hairline dividers, `max-height: 540px` image box with blurred ambient backdrop, `124px` body preview clamp, `32px` action pills (`gap: 12px`), black/white `Join` pill; `RECENT POSTS` card in right rail on Home. |
| **Community Page** | Full-width `1034px` header spanning BOTH feed + right rail; `128px–144px` rounded banner; overlapping circular icon lifted `-36px` with `4px` cutout ring; `32px` bold `r/name`; `+ Create Post` outline pill (`38px`) + `Join` pill (`40px`). |
| **Submit Composer** | Single-flow composer: community dropdown pill, `48px` `Title*` input, flair selector beneath title, unified bordered body box with `48px` formatting toolbar + Markdown preview toggle. |
| **Post Detail & Comments** | `32px` back circle; collapsed `42px` `"Join the conversation"` pill expanding into rounded editor w/ `Aa` formatting toggle, `Cancel` pill, and blue `Comment` pill (`--comment-cta`); `Sort by` + `Search Comments` pill; `32px` per-depth indentation w/ vertical `.threadline` + curved `.threadline-elbow` connectors. |
| **User Profile** | `64×64px` avatar (edit badge on own profile), `24px` bold display name, `40px` pill tabs (`Overview`, `Posts`, `Comments`, `Saved`); right profile card with gradient top banner strip + `Share` pill. |
| **Floating Chat Drawer** | Desktop 2-pane overlay (`~620×506px`): left inbox pane with filter pills (`All`, `Direct`, `Group`, `Unread`), right active thread / `"Welcome to chat!"` empty state with `Start new chat` pill, pop-out `/chat` button, minimize, close. |
| **Search Results** | `40px` pill tabs (`Communities`, `People`, `Posts`); `Posts` tab right rail displays `COMMUNITIES` & `PROFILES` preview cards with `"See more"` tab links. |
| **Theme Tokens** | Light: `#FFFFFF` page, `#F6F8F9` rail card, `#E5EBEE` pill, `#0F1A1C` strong text, `#576F76` weak text. Dark: `#0E1113` page, `#04090A` rail card, `#2A3236` pill, `#1A282D` hairline borders, `#F2F4F5` strong text, `#8BA2AD` weak text. |

## 2. Gaps Closed in `client/src/`

| Area | File(s) Updated | Alignment Applied |
|---|---|---|
| Tokens & Elevation | `styles/tokens.css`, `styles/index.css` | Exact Light/Dark Shreddit palette (`--bg-rail-card`, `--bg-pill`, `--border-weak`, `--comment-cta`), `32px` `.threadline`, `12px`-radius `.threadline-elbow`. |
| Shell & Header | `layout/AppShell.jsx`, `layout/Header.jsx`, `layout/SearchBar.jsx` | `1034px` (`694 + 24 + 316`) geometry, full-width `topHeader` slot, `42px` search pill + `32px` chip, live logged-in button order, avatar online dot, `256px` menu w/ `64px`/`48px` rows & Dark Mode toggle switch. |
| Left Nav & History | `layout/LeftSidebar.jsx`, `common/recentHistory.js`, `post/RecentPostsCard.jsx` | `+ Start a community`, collapsible `RECENT` & `RESOURCES`, `300ms` cubic-bezier collapse, `RECENT POSTS` Home right-rail card (public display metadata only). |
| Feed & Post Cards | `post/SortBar.jsx`, `post/PostCard.jsx`, `pages/FeedPage.jsx` | `Card` / `Compact` view switcher persisted across reloads, blurred ambient image backdrop (`max-h-[540px]`), `124px` preview clamp, black/white `Join` pill, `gap-3` action bar. |
| Community Page | `pages/CommunityPage.jsx` | Full-width `1034px` banner spanning feed + `CommunityInfoCard` right rail, `recordRecentCommunity`, `viewMode` support. |
| Submit Composer | `pages/SubmitPostPage.jsx` | Flair selector moved beneath `Title*`, unified bordered body box with `48px` Markdown toolbar & safe `Preview` tab (`<Markdown />`). |
| Post Detail & Tree | `comment/CommentComposer.jsx`, `comment/CommentNode.jsx`, `pages/PostDetailPage.jsx` | `Aa` formatting toolbar toggle, blue `--comment-cta` button, live `Search Comments` tree filter preserving ancestors, curved `.threadline-elbow` connectors, `recordRecentPost`. |
| Chat, Profile & Search | `chat/ChatDrawer.jsx`, `user/ProfileSidebarCard.jsx`, `pages/UserProfilePage.jsx`, `pages/SearchResultsPage.jsx` | Desktop 2-pane `620×506px` drawer w/ inbox filters & welcome pane, profile card gradient banner + `Share` pill + own-avatar edit badge, search right-rail `COMMUNITIES` & `PROFILES` previews. |

## 3. Preserved Security & Contract Invariants

- Zero `localStorage` JWT storage (`15m` in-memory access token + `HttpOnly` refresh cookie rotation untouched).
- Zero raw `dangerouslySetInnerHTML` outside `DOMPurify`-sanitized `Markdown.jsx`.
- Strict `http:`/`https:` link validation, hex flair validation, and `isSafeInternalLink` guards preserved.
- `Old/` untouched.
