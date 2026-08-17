-- =====================================================================
-- 0006 — Social Feed (posts/likes/comments/shares/stories/friends)
-- อ้างอิง: docs/features/SPEC-social.md §3 ; ใช้ content_reports จาก 0004
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- posts — โพสต์ social
-- ---------------------------------------------------------------------
CREATE TABLE posts (
  id                TEXT PRIMARY KEY,           -- uid('post_')
  author_user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pet_id            TEXT REFERENCES pets(id) ON DELETE SET NULL,
  body              TEXT,                       -- <=5000 (ว่างได้ถ้ามี media/เป็น repost)
  visibility        TEXT NOT NULL DEFAULT 'public'
                    CHECK (visibility IN ('public','friends','private')),
  repost_of         TEXT REFERENCES posts(id) ON DELETE SET NULL,
  like_count        INTEGER NOT NULL DEFAULT 0,
  comment_count     INTEGER NOT NULL DEFAULT 0,
  share_count       INTEGER NOT NULL DEFAULT 0,
  moderation_status TEXT NOT NULL DEFAULT 'visible'
                    CHECK (moderation_status IN ('visible','pending','hidden','removed')),
  report_count      INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_posts_author ON posts(author_user_id, created_at DESC);
CREATE INDEX idx_posts_feed   ON posts(visibility, moderation_status, created_at DESC, id DESC);
CREATE INDEX idx_posts_repost ON posts(repost_of) WHERE repost_of IS NOT NULL;

-- ---------------------------------------------------------------------
-- post_media — รูป/วิดีโอโพสต์ (เก็บ R2 key)
-- ---------------------------------------------------------------------
CREATE TABLE post_media (
  id         TEXT PRIMARY KEY,                  -- uid('pmed_')
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  r2_key     TEXT NOT NULL,                     -- posts/{postId}/{uid('img_')}
  media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image','video')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_pmed_post ON post_media(post_id, sort_order);

-- ---------------------------------------------------------------------
-- post_likes — กดไลก์ (unique ต่อ user)
-- ---------------------------------------------------------------------
CREATE TABLE post_likes (
  id         TEXT PRIMARY KEY,                  -- uid('like_')
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX uq_like     ON post_likes(post_id, user_id);
CREATE INDEX        idx_like_post ON post_likes(post_id);

-- ---------------------------------------------------------------------
-- post_comments — คอมเมนต์ (ตอบกลับ 1 ระดับใน MVP)
-- ---------------------------------------------------------------------
CREATE TABLE post_comments (
  id                TEXT PRIMARY KEY,           -- uid('cmt_')
  post_id           TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_comment_id TEXT REFERENCES post_comments(id) ON DELETE CASCADE,
  body              TEXT NOT NULL,              -- <=2000
  like_count        INTEGER NOT NULL DEFAULT 0, -- เตรียมไว้ (ยังไม่มี endpoint)
  moderation_status TEXT NOT NULL DEFAULT 'visible'
                    CHECK (moderation_status IN ('visible','pending','hidden','removed')),
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_cmt_post ON post_comments(post_id, created_at);

-- ---------------------------------------------------------------------
-- post_shares — เหตุการณ์แชร์ (แยกจาก repost post เพื่อ analytics)
-- ---------------------------------------------------------------------
CREATE TABLE post_shares (
  id         TEXT PRIMARY KEY,                  -- uid('share_')
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE, -- ต้นทางที่ถูกแชร์
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  repost_id  TEXT REFERENCES posts(id) ON DELETE SET NULL,         -- โพสต์ใหม่ที่เกิดจากการแชร์
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_share_post ON post_shares(post_id);

-- ---------------------------------------------------------------------
-- stories — สตอรี่หมดอายุ 24 ชม.
-- ---------------------------------------------------------------------
CREATE TABLE stories (
  id                TEXT PRIMARY KEY,           -- uid('story_')
  author_user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pet_id            TEXT REFERENCES pets(id) ON DELETE SET NULL,
  r2_key            TEXT NOT NULL,              -- stories/{storyId}/{uid('img_')}
  media_type        TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image','video')),
  caption           TEXT,                       -- <=500
  visibility        TEXT NOT NULL DEFAULT 'friends'
                    CHECK (visibility IN ('public','friends','private')),
  view_count        INTEGER NOT NULL DEFAULT 0,
  moderation_status TEXT NOT NULL DEFAULT 'visible'
                    CHECK (moderation_status IN ('visible','pending','hidden','removed')),
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at        TEXT NOT NULL               -- = datetime('now','+24 hour') ตอน insert
);
CREATE INDEX idx_stories_active ON stories(author_user_id, expires_at);
CREATE INDEX idx_stories_expiry ON stories(expires_at);

-- ---------------------------------------------------------------------
-- story_views — ผู้ชมสตอรี่ (นับไม่ซ้ำ)
-- ---------------------------------------------------------------------
CREATE TABLE story_views (
  id             TEXT PRIMARY KEY,              -- uid('sview_')
  story_id       TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  viewer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX uq_sview ON story_views(story_id, viewer_user_id);

-- ---------------------------------------------------------------------
-- friendships — social graph สองทาง (สำหรับ visibility=friends + feed)
-- ---------------------------------------------------------------------
CREATE TABLE friendships (
  id           TEXT PRIMARY KEY,                -- uid('frnd_')
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending','accepted','blocked')),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX uq_friendship      ON friendships(requester_id, addressee_id);
CREATE INDEX        idx_friend_addressee ON friendships(addressee_id, status);
CREATE INDEX        idx_friend_requester ON friendships(requester_id, status);
