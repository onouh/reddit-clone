# Database Schema & Indexing Specification

Anti Reddit Clone uses **MongoDB** (Atlas replica set in production, `docker-compose.yml` `rs0` locally, and `MongoMemoryReplSet` in automated tests) with **Mongoose 8** ODM and **GridFS** (`media` bucket) for durable binary image storage.

![Anti Reddit Clone Database Schema](./database-schema.svg)

*(Regenerate anytime via `npm.cmd run schema:svg` using [`scripts/render-schema.mjs`](../scripts/render-schema.mjs).)*

---

## Entity-Relationship Diagram (Mermaid)

```mermaid
erDiagram
  USER ||--o{ COMMUNITY : creates
  USER ||--o{ COMMUNITY_MEMBER : joins
  COMMUNITY ||--o{ COMMUNITY_MEMBER : has_members
  COMMUNITY ||--o{ POST : contains
  USER ||--o{ POST : authors
  POST ||--o{ COMMENT : has
  USER ||--o{ COMMENT : authors
  COMMENT ||--o{ COMMENT : parent_of
  USER ||--o{ VOTE : casts
  POST ||--o{ VOTE : receives
  COMMENT ||--o{ VOTE : receives
  COMMUNITY ||--o{ REPORT : receives
  USER ||--o{ REPORT : files
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ CONVERSATION : participates_in
  CONVERSATION ||--o{ MESSAGE : contains
  USER ||--o{ MESSAGE : sends
  USER o|--o| GRIDFS_MEDIA : avatarFileId
  COMMUNITY o|--o| GRIDFS_MEDIA : iconFileId_bannerFileId
  POST o|--o| GRIDFS_MEDIA : imageFileId

  USER {
    ObjectId _id PK
    string username "3-24 chars [a-zA-Z0-9_]"
    string usernameLower UK "lowercase unique"
    string email UK "lowercase unique"
    string passwordHash "bcrypt 10 rounds, select:false"
    number refreshTokenVersion "cookie rotation, select:false"
    string displayName "max 60"
    string bio "max 300"
    ObjectId avatarFileId "ref GridFS media.files"
    ObjectId[] savedPosts "ref Post[]"
    number postKarma "default 0"
    number commentKarma "default 0"
  }

  COMMUNITY {
    ObjectId _id PK
    string name "3-24 chars [a-zA-Z0-9_]"
    string nameLower UK "lowercase unique"
    string description "max 500"
    ObjectId iconFileId "ref GridFS"
    ObjectId bannerFileId "ref GridFS"
    ObjectId creator FK "ref User"
    ObjectId[] moderators "ref User[]"
    ObjectId[] bannedUsers "ref User[]"
    object[] rules "max 15 { title, description }"
    object[] flairs "max 20 { text, color }"
    number memberCount "default 1, txn-synced"
  }

  COMMUNITY_MEMBER {
    ObjectId _id PK
    ObjectId community FK "ref Community"
    ObjectId user FK "ref User"
    date joinedAt
  }

  POST {
    ObjectId _id PK
    ObjectId community FK "ref Community"
    ObjectId author FK "ref User"
    string title "1-300 chars"
    string type "enum: text | image | link"
    string body "Markdown, max 40000 chars"
    ObjectId imageFileId "ref GridFS | null"
    string linkUrl "http/https URL | null"
    object flair "{ text, color } | null"
    number score "default 0"
    number hotScore "Reddit log ranking"
    number commentCount "active comments count"
    string status "enum: active | removed"
    string aiSummary "cached summary | null"
    string aiSummaryHash "SHA-256 contentHash"
    string aiSummaryProvider "gemini | openai | local"
    string aiThreadSummary "cached thread digest"
    string aiThreadSummaryHash "SHA-256 thread hash"
    string aiThreadSummaryProvider "gemini | openai | local"
    date editedAt "invalidates AI caches"
  }

  COMMENT {
    ObjectId _id PK
    ObjectId post FK "ref Post"
    ObjectId author FK "ref User"
    ObjectId parentComment FK "ref Comment | null"
    number depth "0..12"
    string body "Markdown, max 10000 chars"
    number score "default 0"
    string status "enum: active | deleted | removed"
    ObjectId removedBy FK "ref User | null"
    date editedAt
  }

  VOTE {
    ObjectId _id PK
    ObjectId user FK "ref User"
    string targetType "enum: Post | Comment"
    ObjectId targetId "ref Post or Comment"
    number value "enum: 1 | -1"
  }

  REPORT {
    ObjectId _id PK
    ObjectId community FK "ref Community"
    ObjectId reporter FK "ref User"
    string targetType "enum: Post | Comment"
    ObjectId targetId "ref Post or Comment"
    string reason "3-500 chars"
    string status "enum: open | resolved | dismissed"
    ObjectId resolvedBy FK "ref User | null"
    string resolutionAction "max 200 | null"
    object aiAssistCache "advisory triage JSON"
  }

  NOTIFICATION {
    ObjectId _id PK
    ObjectId recipient FK "ref User"
    ObjectId actor FK "ref User | null"
    string type "comment_reply | post_comment | chat_message | mod_action"
    string title "max 160"
    string body "max 300"
    string link "safe relative path"
    boolean read "default false"
  }

  CONVERSATION {
    ObjectId _id PK
    ObjectId[] participants "2 for DM, 2..20 for Group"
    boolean isGroup "default false"
    string name "group title, max 80"
    ObjectId createdBy FK "ref User | null"
    string participantsKey UK "partial unique (isGroup: false)"
    string lastMessageText "max 2000"
    ObjectId lastMessageSender FK "ref User | null"
    date lastMessageAt
    Map unreadCounts "userId -> unread integer"
  }

  MESSAGE {
    ObjectId _id PK
    ObjectId conversation FK "ref Conversation"
    ObjectId sender FK "ref User"
    string body "1-2000 chars"
    ObjectId[] readBy "ref User[]"
  }
```

---

## Collection Specifications & Indexes

| Collection | Key Indexes | Purpose / Invariant |
| :--- | :--- | :--- |
| `users` | `{ usernameLower: 1 }` unique, `{ email: 1 }` unique | `passwordHash` & `refreshTokenVersion` marked `select: false` and stripped in `toJSON`/`toObject`. |
| `communities` | `{ nameLower: 1 }` unique, `{ memberCount: -1, createdAt: -1 }` | Stores `rules[]` (≤15), `flairs[]` (≤20), `bannedUsers[]`, and txn-synced `memberCount`. |
| `communitymembers` | `{ community: 1, user: 1 }` unique, `{ user: 1, joinedAt: -1 }` | ACID transaction-wrapped with `memberCount` on join/leave. |
| `posts` | `{ status, hotScore: -1 }`, `{ status, score: -1, createdAt: -1 }`, `{ status, createdAt: -1 }`, `{ community, status, createdAt: -1 }`, `{ community, status, hotScore: -1 }`, `{ author, status, createdAt: -1 }` | Supports `text`, `image`, and validated `link` posts, `flair`, and SHA-256 cached post + thread AI summaries. |
| `comments` | `{ post: 1, createdAt: 1 }`, `{ parentComment: 1 }`, `{ author, status, createdAt: -1 }` | Built into nested trees in `O(N)` with 3-color cycle detection; soft-delete preserves child replies. |
| `votes` | `{ user: 1, targetType: 1, targetId: 1 }` unique, `{ targetType, targetId }` | Hard DB constraint: at most one vote per user per target. |
| `reports` | `{ community: 1, status: 1, createdAt: -1 }`, `{ targetType, targetId }` | Moderator queue with human-in-the-loop AI Mod-Assist cache. |
| `notifications` | `{ recipient: 1, read: 1, createdAt: -1 }`, `{ recipient: 1, createdAt: -1 }` | Real-time Socket.IO `notification:new` delivery + unread badge counter. |
| `conversations` | `{ participantsKey: 1 }` **partial unique** (`{ isGroup: false }`, sparse), `{ participants: 1, lastMessageAt: -1 }` | Allows arbitrary Group Chats while guaranteeing unique 1:1 DM rooms. |
| `messages` | `{ conversation: 1, createdAt: -1 }` | Reverse-chronological paginated thread history. |
| `media.files` / `media.chunks` | GridFS (`bucketName: 'media'`) | Durable 5 MB image uploads with magic-byte validation, `nosniff`, and sandbox CSP. |

---

## ACID Concurrency-Safe Voting & Membership Flow

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (Concurrent Clicks)
  participant API as POST /api/votes
  participant VS as voteService.castVote
  participant DB as MongoDB Replica Set

  C->>API: { targetType: "Post", targetId, value: 1 | -1 | 0 }
  API->>VS: castVote({ userId, targetType, targetId, value })
  loop Up to 8 retries on WriteConflict / 11000 / TransientTransactionError / UnknownTransactionCommitResult
    VS->>DB: startSession() + withTransaction(snapshot, majority)
    DB-->>VS: Target Post/Comment (verify active status inside txn)
    DB-->>VS: Existing Vote for (user, targetType, targetId)
    Note over VS: computeVoteTransition(prev, requested)<br/>delta = nextValue - prevValue (-2..+2)
    VS->>DB: Create / Update / Delete Vote document
    alt delta !== 0
      VS->>DB: $inc target.score by delta
      VS->>DB: Recompute & $set Post.hotScore (if Post)
      VS->>DB: $inc author.postKarma / commentKarma by delta
    end
    VS->>DB: Commit Transaction
  end
  VS-->>API: { targetType, targetId, score, userVote, delta, hotScore? }
  API-->>C: 200 OK
```

### Proven Invariants (Executed in `MongoMemoryReplSet`)
1. `Vote.countDocuments({ user, targetType, targetId }) <= 1`
2. `target.score === SUM(Vote.value for target)`
3. `author.postKarma === SUM(Post.score for author's posts)`
4. `author.commentKarma === SUM(Comment.score for author's comments)`
5. `community.memberCount === CommunityMember.countDocuments({ community })`
6. Group chats omit `participantsKey`, avoiding duplicate-key collisions while keeping 1:1 DMs strictly unique.
