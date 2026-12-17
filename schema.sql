-- doom-ed v2 D1 schema

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT,
  google_sub TEXT UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS email_otps (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otps_email ON email_otps(email);

CREATE TABLE IF NOT EXISTS user_subjects (
  user_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('SL', 'HL')),
  focus_topics_json TEXT NOT NULL DEFAULT '[]',
  daily_goal INTEGER NOT NULL DEFAULT 8,
  include_legacy_eras INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, subject_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS question_states (
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  topic_code TEXT NOT NULL,
  difficulty TEXT NOT NULL DEFAULT 'core',
  status TEXT NOT NULL CHECK (status IN ('learning', 'review', 'mastered')),
  last_classification TEXT NOT NULL CHECK (
    last_classification IN ('got_it', 'careless', 'concept_gap', 'command_term', 'no_clue')
  ),
  stability_days REAL NOT NULL DEFAULT 1.0,
  streak INTEGER NOT NULL DEFAULT 0,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  miss_count INTEGER NOT NULL DEFAULT 0,
  next_due_at INTEGER NOT NULL,
  last_attempted_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, question_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_qstate_due ON question_states(user_id, next_due_at);
CREATE INDEX IF NOT EXISTS idx_qstate_topic ON question_states(user_id, subject_id, topic_code);

CREATE TABLE IF NOT EXISTS topic_clarity (
  user_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  topic_code TEXT NOT NULL,
  clarity_score REAL NOT NULL DEFAULT 50.0,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  concept_gaps INTEGER NOT NULL DEFAULT 0,
  careless_count INTEGER NOT NULL DEFAULT 0,
  command_term_misses INTEGER NOT NULL DEFAULT 0,
  last_practiced_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, subject_id, topic_code),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  topic_code TEXT NOT NULL,
  classification TEXT NOT NULL,
  self_score REAL,
  time_spent_sec INTEGER,
  is_variant INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_attempts_user_time ON attempts(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cs_game_plays (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('daily', 'practice')),
  topic_code TEXT NOT NULL,
  solved INTEGER NOT NULL,
  guesses_used INTEGER NOT NULL,
  guesses_json TEXT NOT NULL,
  played_date TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cs_game_user ON cs_game_plays(user_id, played_date DESC);

CREATE TABLE IF NOT EXISTS ai_variants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source_question_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  topic_code TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('shuffle', 'new_ib')),
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ai_mistake_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  question_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  topic_code TEXT NOT NULL,
  student_answer TEXT NOT NULL,
  ai_review_json TEXT NOT NULL,
  user_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'resolved')),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ai_reports_created ON ai_mistake_reports(created_at DESC);

CREATE TABLE IF NOT EXISTS feature_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  title TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('drills', 'terminle', 'topics', 'ai', 'other')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'planned', 'shipped')),
  upvotes_count INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_feature_req_sort ON feature_requests(upvotes_count DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS feature_request_votes (
  request_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (request_id, user_id),
  FOREIGN KEY (request_id) REFERENCES feature_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
