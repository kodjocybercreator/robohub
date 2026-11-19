-- =============================================================================
-- ROBOHUB Attendance System — migration 0002: server-side auth sessions
-- =============================================================================
--
-- Stage B (authentication) gives the Express API a place to remember a signed-in
-- browser. The cookie the client holds is an opaque 256-bit token; this table
-- stores only its SHA-256 hash, so a leaked database dump cannot be replayed as
-- a cookie.
--
-- Why this is NOT part of the application state (deliberately absent from
-- apps/web/server/store/schema.ts SPECS):
--   * `hydrate()` loads the whole `Database` for every read and every write, and
--     `toClientState()` ships that object to the browser. Sessions are not
--     domain state and are never client-visible, so hydrating them on every
--     request would be pure overhead.
--   * A session write must never take the state advisory lock (`lockState`), and
--     a session must never be rolled back with a state transaction.
--   * Row count is high-churn (one row per sign-in) while the state tables are
--     low-churn. Different lifecycle, different table.
--
-- Why `user_id` has NO foreign key:
--   * A student may sign in before any `users` row exists for them — the client
--     (`src/store/AuthProvider.tsx`, `signInStudent`) resolves the identity as
--     `student.userId ?? student.id`. Storing that resolved value verbatim keeps
--     one identity column for both kinds of sign-in instead of two nullable ones.
--   * Sessions must also outlive an identity change without the database refusing
--     the row: the routes re-read the profile on every request and revoke a
--     session whose identity no longer resolves.
--   student_id / lecturer_id DO keep foreign keys (ON DELETE CASCADE): they point
--   at rows that must still exist for the session to mean anything, and deleting
--   the student/lecturer should end the session immediately.
--
-- Retention: an expired row is deleted the moment its token is presented, and
-- `purgeExpiredSessions()` in api/auth/session.ts sweeps the rest; the
-- `expires_at` index makes both cheap. Rows are never kept past expiry on purpose.
-- =============================================================================

CREATE TABLE IF NOT EXISTS auth_sessions (
  id           text        PRIMARY KEY,
  -- Resolved identity: users.id for staff, `students.user_id ?? students.id` for
  -- students. No FK — see the header note.
  user_id      text        NOT NULL,
  -- Mirrors the Role union in src/store/types.ts (CHECK, not an enum — same
  -- convention as 0001: adding a role is a constraint swap, not an ALTER TYPE).
  role         text        NOT NULL CHECK (role IN ('super_admin', 'admin', 'lecturer', 'student')),
  student_id   text        REFERENCES students (id) ON DELETE CASCADE,
  lecturer_id  text        REFERENCES lecturers (id) ON DELETE CASCADE,
  -- sha256(<cookie token>) as lower-case hex. The token itself is never stored.
  token_hash   text        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  -- Bumped on the sliding renewal (at most every 5 minutes), not on every read.
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  -- Audit context for "where is this account signed in?" — nullable, capped by
  -- the API before insert.
  ip           text,
  user_agent   text
);

-- One row per token; also the lookup index used on every authenticated request.
CREATE UNIQUE INDEX IF NOT EXISTS auth_sessions_token_hash_uniq ON auth_sessions (token_hash);
-- Reaper / purge path (and the "delete everything expired" lazily run on sign-in).
CREATE INDEX IF NOT EXISTS auth_sessions_expires_at_idx ON auth_sessions (expires_at);
-- "Sign this account out everywhere" (password change, admin lock-out).
CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions (user_id);

-- -----------------------------------------------------------------------------
-- Student sign-in lookup
-- -----------------------------------------------------------------------------
--
-- Index numbers are compared punctuation-tolerantly (`normaliseIndexNumber` in
-- src/data/roster.ts: upper-case, every non-alphanumeric removed), so
-- `FCM.41.031.023.25` and `fcm 41 031 023 25` resolve to the same student.
-- `upper()` and `regexp_replace()` are both IMMUTABLE, so the expression that
-- the route queries on can carry its own index:
--
--   WHERE upper(regexp_replace(university_id, '[^A-Za-z0-9]', '', 'g')) = $1
--
-- 0001's `students_university_id_uniq` still guards `upper(university_id)`; this
-- one is the sign-in lookup, and it is intentionally NOT unique — the route
-- refuses an ambiguous match instead of picking one of two students.
CREATE INDEX IF NOT EXISTS students_university_id_normalised_idx
  ON students (upper(regexp_replace(university_id, '[^A-Za-z0-9]', '', 'g')));

-- -----------------------------------------------------------------------------
-- Migration bookkeeping (same pattern as 0001)
-- -----------------------------------------------------------------------------

INSERT INTO schema_migrations (version, name)
VALUES (2, 'auth_sessions')
ON CONFLICT (version) DO NOTHING;
