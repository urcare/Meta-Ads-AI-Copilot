/**
 * Database schema. Every statement is idempotent so it can run on every boot.
 * Requires PostgreSQL 15+ with the pgvector extension (PGlite bundles it locally).
 */
export const EMBEDDING_DIMENSIONS = 384;

export const SCHEMA_SQL = /* sql */ `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS departments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE,
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL UNIQUE,
  name           text NOT NULL,
  password_hash  text NOT NULL,
  role           text NOT NULL DEFAULT 'employee' CHECK (role IN ('admin', 'employee')),
  job_title      text NOT NULL DEFAULT '',
  department_id  uuid REFERENCES departments(id) ON DELETE SET NULL,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id          text PRIMARY KEY,               -- SHA-256 of the cookie token
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions(user_id);

CREATE TABLE IF NOT EXISTS experts (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                       text NOT NULL UNIQUE,
  department_id              uuid NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  name                       text NOT NULL,
  specialization             text NOT NULL,
  professional_role          text NOT NULL,
  system_prompt              text NOT NULL,
  response_instructions      text NOT NULL DEFAULT '',
  recommendation_guidelines  text NOT NULL DEFAULT '',
  enabled                    boolean NOT NULL DEFAULT true,
  updated_by                 uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS knowledge_sources (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expert_id          uuid NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind IN ('file', 'text', 'video')),
  category           text NOT NULL DEFAULT 'document',
  title              text NOT NULL,
  original_filename  text,
  url                text,
  body               text,             -- original text of manually entered knowledge
  status             text NOT NULL DEFAULT 'processing'
                     CHECK (status IN ('processing', 'ready', 'failed', 'transcript_unavailable')),
  status_message     text,
  char_count         integer NOT NULL DEFAULT 0,
  chunk_count        integer NOT NULL DEFAULT 0,
  created_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS knowledge_sources_expert_idx ON knowledge_sources(expert_id);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id           bigserial PRIMARY KEY,
  source_id    uuid NOT NULL REFERENCES knowledge_sources(id) ON DELETE CASCADE,
  expert_id    uuid NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  chunk_index  integer NOT NULL,
  content      text NOT NULL,
  embedding    vector(${EMBEDDING_DIMENSIONS}) NOT NULL
);
CREATE INDEX IF NOT EXISTS knowledge_chunks_expert_idx ON knowledge_chunks(expert_id);
CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx
  ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS copilot_sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expert_id         uuid NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  mode              text NOT NULL CHECK (mode IN ('screen', 'mentor')),
  goal              text NOT NULL DEFAULT '',
  started_at        timestamptz NOT NULL DEFAULT now(),
  ended_at          timestamptz,
  last_activity_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS copilot_sessions_user_idx ON copilot_sessions(user_id, started_at DESC);

-- Text-only understanding of the shared screen. Screenshots are never stored.
CREATE TABLE IF NOT EXISTS copilot_observations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       uuid NOT NULL REFERENCES copilot_sessions(id) ON DELETE CASCADE,
  application      text NOT NULL DEFAULT '',
  section          text NOT NULL DEFAULT '',
  activity         text NOT NULL DEFAULT '',
  summary          text NOT NULL DEFAULT '',
  observed_facts   jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS copilot_observations_session_idx ON copilot_observations(session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS copilot_suggestions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id         uuid NOT NULL REFERENCES copilot_sessions(id) ON DELETE CASCADE,
  observation_id     uuid REFERENCES copilot_observations(id) ON DELETE SET NULL,
  priority           text NOT NULL DEFAULT 'suggestion',
  title              text NOT NULL,
  message            text NOT NULL,
  steps              jsonb NOT NULL DEFAULT '[]'::jsonb,
  ui_elements        jsonb NOT NULL DEFAULT '[]'::jsonb,
  rationale          text NOT NULL DEFAULT '',
  suggested_message  text,
  knowledge_used     jsonb NOT NULL DEFAULT '[]'::jsonb,
  follow_up_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  embedding          vector(${EMBEDDING_DIMENSIONS}),
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS copilot_suggestions_session_idx ON copilot_suggestions(session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   uuid NOT NULL REFERENCES copilot_sessions(id) ON DELETE CASCADE,
  role         text NOT NULL CHECK (role IN ('user', 'assistant')),
  content      text NOT NULL,
  used_screen  boolean NOT NULL DEFAULT false,
  sources      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_session_idx ON chat_messages(session_id, created_at);

CREATE TABLE IF NOT EXISTS attendance_records (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_date      date NOT NULL,
  check_in_at    timestamptz NOT NULL DEFAULT now(),
  check_out_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attendance_user_idx ON attendance_records(user_id, check_in_at DESC);
-- At most one open (not checked-out) record per employee.
CREATE UNIQUE INDEX IF NOT EXISTS attendance_one_open_idx
  ON attendance_records(user_id) WHERE check_out_at IS NULL;

-- Brand dataset: knowledge with no expert is shared by every expert.
ALTER TABLE knowledge_sources ALTER COLUMN expert_id DROP NOT NULL;
ALTER TABLE knowledge_chunks ALTER COLUMN expert_id DROP NOT NULL;

-- Files an employee attaches to one conversation (text only; the file itself is not kept).
CREATE TABLE IF NOT EXISTS chat_attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES copilot_sessions(id) ON DELETE CASCADE,
  filename    text NOT NULL,
  content     text NOT NULL,
  char_count  integer NOT NULL,
  truncated   boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_attachments_session_idx ON chat_attachments(session_id, created_at);
`;
