-- =============================================================================
-- ROBOHUB Attendance System — initial PostgreSQL schema
-- =============================================================================
--
-- Mirrors the frontend domain model:
--   apps/web/src/store/types.ts  (entity shapes)
--   apps/web/src/store/db.ts     (Database interface, STORAGE_VERSION 3)
--
-- One table per collection. The future Express API should treat this file as
-- the source of truth and move forward with numbered files in this directory
-- (0002_*.sql, 0003_*, ...), matching the STORAGE_VERSION migrations in
-- store/db.ts.
--
-- Conventions
--   * ids        text — the client already generates prefixed ids (uid());
--                text keeps the API able to write the same values.
--   * timestamps timestamptz — the local store holds ISO-8601 strings, which
--                Postgres parses directly. The API must write SERVER time.
--   * status/type unions from TypeScript are enforced with CHECK constraints
--     rather than native enums, so adding a value is a plain ALTER TABLE
--     instead of ALTER TYPE (the TS model is intentionally enum-free too).
--   * nested objects (schedule, consent, faceVerification, biometric policy)
--     are jsonb — they are read/written as a unit and never queried by field
--     in the current service layer.
--
-- Deletion policy (deliberate, read before changing)
--   * lifecycle children cascade  — sections→courses, enrolments→sections,
--     check-ins/face-attempts→sessions, records→session/section.
--   * attendance history is protected — attendance_records.student_id is
--     RESTRICT: a student who has attendance history cannot be hard-deleted;
--     the API must anonymise instead (Ghana DPA erasure, see docs/BIOMETRICS).
--   * audit_log has NO foreign keys — the trail must outlive the actor.
--   * biometric_templates is write-protected in the service layer; keep it out
--     of every UI query and encrypt payloads at rest before real data lands.
-- =============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     integer     PRIMARY KEY,
  name        text        NOT NULL,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- Identity & access
-- -----------------------------------------------------------------------------

CREATE TABLE users (
  id            text        PRIMARY KEY,
  email         text        NOT NULL,
  -- PBKDF2-SHA256 verifier today; argon2id + server pepper is the migration
  -- target (docs/BACKEND-DEFERRAL.md step 4).
  password_hash text        NOT NULL,
  password_salt text        NOT NULL,
  role          text        NOT NULL CHECK (role IN ('super_admin', 'admin', 'lecturer', 'student')),
  status        text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
  display_name  text        NOT NULL,
  created_at    timestamptz NOT NULL,
  last_login_at timestamptz
);

CREATE UNIQUE INDEX users_email_uniq ON users (lower(email));

CREATE TABLE students (
  id               text        PRIMARY KEY,
  user_id          text        REFERENCES users (id) ON DELETE SET NULL,
  university_id    text        NOT NULL,
  full_name        text        NOT NULL,
  university_email text        NOT NULL,
  programme        text        NOT NULL,
  department       text        NOT NULL,
  level            integer     NOT NULL CHECK (level > 0),
  pin_hash         text,               -- absent until the student sets a PIN
  pin_salt         text,
  pin_set          boolean     NOT NULL DEFAULT false,
  status           text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
  photo_url        text,               -- never biometric data (docs/BIOMETRICS.md)
  created_at       timestamptz NOT NULL
);

CREATE UNIQUE INDEX students_university_id_uniq ON students (upper(university_id));
CREATE INDEX students_status_idx ON students (status);

CREATE TABLE lecturers (
  id          text        PRIMARY KEY,
  user_id     text        REFERENCES users (id) ON DELETE SET NULL,
  staff_id    text        NOT NULL,
  full_name   text        NOT NULL,
  email       text        NOT NULL,
  department  text        NOT NULL,
  status      text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
  created_at  timestamptz NOT NULL
);

CREATE UNIQUE INDEX lecturers_staff_id_uniq ON lecturers (upper(staff_id));
CREATE UNIQUE INDEX lecturers_email_uniq ON lecturers (lower(email));

-- -----------------------------------------------------------------------------
-- Academic structure
-- -----------------------------------------------------------------------------

CREATE TABLE academic_years (
  id         text        PRIMARY KEY,
  name       text        NOT NULL,
  start_date date        NOT NULL,
  end_date   date        NOT NULL,
  is_current boolean     NOT NULL DEFAULT false,
  CONSTRAINT academic_years_range CHECK (end_date > start_date)
);

-- At most one current academic year.
CREATE UNIQUE INDEX academic_years_single_current ON academic_years ((true)) WHERE is_current;

CREATE TABLE semesters (
  id                text        PRIMARY KEY,
  academic_year_id  text        NOT NULL REFERENCES academic_years (id) ON DELETE CASCADE,
  name              text        NOT NULL CHECK (name IN ('First Semester', 'Second Semester')),
  start_date        date        NOT NULL,
  end_date          date        NOT NULL,
  is_current        boolean     NOT NULL DEFAULT false,
  CONSTRAINT semesters_range CHECK (end_date > start_date)
);

CREATE UNIQUE INDEX semesters_single_current ON semesters ((true)) WHERE is_current;
CREATE INDEX semesters_year_idx ON semesters (academic_year_id);

CREATE TABLE courses (
  id               text        PRIMARY KEY,
  code             text        NOT NULL,
  title            text        NOT NULL,
  -- RESTRICT on purpose: reassign the lead lecturer before deleting one.
  lead_lecturer_id text        NOT NULL REFERENCES lecturers (id) ON DELETE RESTRICT,
  credit_hours     integer     NOT NULL CHECK (credit_hours > 0),
  description      text,
  created_at       timestamptz NOT NULL
);

CREATE UNIQUE INDEX courses_code_uniq ON courses (upper(code));
CREATE INDEX courses_lead_lecturer_idx ON courses (lead_lecturer_id);

CREATE TABLE classrooms (
  id         text        PRIMARY KEY,
  code       text        NOT NULL,
  name       text        NOT NULL,
  building   text        NOT NULL,
  capacity   integer     NOT NULL CHECK (capacity > 0),
  created_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX classrooms_code_uniq ON classrooms (upper(code));

CREATE TABLE beacons (
  id                  text        PRIMARY KEY,
  device_id           text        NOT NULL,       -- permanent hardware identity
  name                text        NOT NULL,
  hardware            text        NOT NULL,
  status              text        NOT NULL DEFAULT 'registered'
                      CHECK (status IN ('registered', 'active', 'inactive', 'revoked')),
  battery_level       integer     CHECK (battery_level IS NULL OR battery_level BETWEEN 0 AND 100),
  ble_advertising     boolean     NOT NULL DEFAULT false,
  wifi_connected      boolean     NOT NULL DEFAULT false,
  last_seen_at        timestamptz,
  current_classroom_id text       REFERENCES classrooms (id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL
);

CREATE UNIQUE INDEX beacons_device_id_uniq ON beacons (device_id);

CREATE TABLE course_sections (
  id                text        PRIMARY KEY,
  course_id         text        NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  name              text        NOT NULL,          -- e.g. "Group A"
  lecturer_id       text        NOT NULL REFERENCES lecturers (id) ON DELETE RESTRICT,
  classroom_id      text        NOT NULL REFERENCES classrooms (id) ON DELETE RESTRICT,
  academic_year_id  text        NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  semester_id       text        NOT NULL REFERENCES semesters (id) ON DELETE RESTRICT,
  capacity          integer     NOT NULL CHECK (capacity > 0),
  -- ClassSchedule[]: [{ day 0-6, startTime, endTime }]
  schedule          jsonb       NOT NULL DEFAULT '[]'::jsonb,
  requires_approval boolean     NOT NULL DEFAULT false,
  is_archived       boolean     NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL
);

CREATE INDEX sections_course_idx ON course_sections (course_id);
CREATE INDEX sections_lecturer_idx ON course_sections (lecturer_id);
CREATE INDEX sections_classroom_idx ON course_sections (classroom_id);
CREATE INDEX sections_term_idx ON course_sections (academic_year_id, semester_id);

CREATE TABLE enrolments (
  id                text        PRIMARY KEY,
  course_section_id text        NOT NULL REFERENCES course_sections (id) ON DELETE CASCADE,
  student_id        text        NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  status            text        NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'enrolled', 'rejected', 'suspended', 'withdrawn')),
  source            text        NOT NULL CHECK (source IN ('invitation', 'admin', 'lecturer')),
  requested_at      timestamptz NOT NULL,
  decided_at        timestamptz,
  decided_by_id     text        REFERENCES users (id) ON DELETE SET NULL,
  note              text,
  -- One live enrolment row per student per section.
  CONSTRAINT enrolments_one_per_section UNIQUE (course_section_id, student_id)
);

CREATE INDEX enrolments_student_idx ON enrolments (student_id);
CREATE INDEX enrolments_status_idx ON enrolments (status);

CREATE TABLE invitations (
  id                 text        PRIMARY KEY,
  course_section_id  text        NOT NULL REFERENCES course_sections (id) ON DELETE CASCADE,
  lecturer_id        text        NOT NULL REFERENCES lecturers (id) ON DELETE CASCADE,
  academic_year_id   text        NOT NULL REFERENCES academic_years (id) ON DELETE CASCADE,
  semester_id        text        NOT NULL REFERENCES semesters (id) ON DELETE CASCADE,
  token              text        NOT NULL,          -- random, URL-safe, one per class
  enrolment_deadline timestamptz NOT NULL,
  is_active          boolean     NOT NULL DEFAULT true,
  revoked_at         timestamptz,
  created_at         timestamptz NOT NULL,
  expires_at         timestamptz NOT NULL,
  view_count         integer     NOT NULL DEFAULT 0 CHECK (view_count >= 0)
);

CREATE UNIQUE INDEX invitations_token_uniq ON invitations (token);
CREATE INDEX invitations_section_idx ON invitations (course_section_id);

-- -----------------------------------------------------------------------------
-- Attendance
-- -----------------------------------------------------------------------------

CREATE TABLE sessions (
  id                text        PRIMARY KEY,
  course_section_id text        NOT NULL REFERENCES course_sections (id) ON DELETE CASCADE,
  classroom_id      text        NOT NULL REFERENCES classrooms (id) ON DELETE RESTRICT,
  beacon_id         text        NOT NULL REFERENCES beacons (id) ON DELETE RESTRICT,
  lecturer_id       text        NOT NULL REFERENCES lecturers (id) ON DELETE RESTRICT,
  status            text        NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'paused', 'ended', 'expired')),
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  duration_minutes  integer     NOT NULL CHECK (duration_minutes > 0),
  qr_token          text        NOT NULL,
  qr_token_version  integer     NOT NULL DEFAULT 1 CHECK (qr_token_version > 0),
  qr_expires_at     timestamptz NOT NULL,
  created_at        timestamptz NOT NULL,
  ended_at          timestamptz,
  CONSTRAINT sessions_window CHECK (ends_at > starts_at)
);

CREATE UNIQUE INDEX sessions_qr_token_uniq ON sessions (qr_token);
CREATE INDEX sessions_section_idx ON sessions (course_section_id);
CREATE INDEX sessions_lecturer_idx ON sessions (lecturer_id);
CREATE INDEX sessions_status_idx ON sessions (status);

CREATE TABLE attendance_records (
  id                 text        PRIMARY KEY,
  session_id         text        NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  course_section_id  text        NOT NULL REFERENCES course_sections (id) ON DELETE CASCADE,
  -- RESTRICT on purpose: never destroy attendance history by deleting a
  -- student. The API must anonymise the row instead (Ghana DPA erasure).
  student_id         text        NOT NULL REFERENCES students (id) ON DELETE RESTRICT,
  status             text        NOT NULL CHECK (status IN ('present', 'failed', 'pending')),
  recorded_at        timestamptz NOT NULL,   -- SERVER time, never client time
  reference          text        NOT NULL,   -- printed on the receipt
  verification_method text       NOT NULL CHECK (verification_method IN ('ble-simulated', 'ble-native')),
  beacon_device_id   text        NOT NULL,
  rssi               integer,
  -- { verified, method, similarity, threshold, verifiedAt, attemptNo }
  face_verification  jsonb
);

CREATE UNIQUE INDEX attendance_records_reference_uniq ON attendance_records (reference);
CREATE INDEX attendance_records_session_idx ON attendance_records (session_id);
CREATE INDEX attendance_records_student_idx ON attendance_records (student_id, recorded_at);
CREATE INDEX attendance_records_section_idx ON attendance_records (course_section_id);

-- -----------------------------------------------------------------------------
-- Biometrics (see docs/BIOMETRICS.md)
-- -----------------------------------------------------------------------------

CREATE TABLE face_enrolments (
  id           text        PRIMARY KEY,
  student_id   text        NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  status       text        NOT NULL DEFAULT 'not_enrolled'
               CHECK (status IN ('not_enrolled', 'enrolled', 'revoked')),
  -- { granted, version, grantedAt, purpose, declinedAt }
  consent      jsonb       NOT NULL,
  enrolled_at  timestamptz,
  updated_at   timestamptz,
  sample_count integer     NOT NULL DEFAULT 0 CHECK (sample_count >= 0),
  quality_score numeric(5,2) NOT NULL DEFAULT 0 CHECK (quality_score BETWEEN 0 AND 100),
  -- Deliberately NOT a foreign key: the reference crosses into the protected
  -- template store, which no UI query may follow.
  template_id  text,
  CONSTRAINT face_enrolments_one_per_student UNIQUE (student_id)
);

-- Protected store — no UI query selects from this table; only the biometric
-- service reads it, and only to compare a live descriptor. Payload must become
-- AES-256-GCM encrypted before any real biometric data is collected.
CREATE TABLE biometric_templates (
  id               text        PRIMARY KEY,
  student_id       text        NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  face_enrolment_id text       NOT NULL REFERENCES face_enrolments (id) ON DELETE CASCADE,
  payload          text        NOT NULL,   -- 128-D descriptor; obfuscated today
  scheme           text        NOT NULL,   -- stands in for aes-256-gcm
  model_version    text        NOT NULL,   -- face-api model family
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  revoked_at       timestamptz
);

CREATE INDEX biometric_templates_student_idx ON biometric_templates (student_id);

CREATE TABLE face_attempts (
  id          text        PRIMARY KEY,
  session_id  text        NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  student_id  text        NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  outcome     text        NOT NULL CHECK (outcome IN ('pass', 'fail', 'rate_limited', 'manual_approved')),
  similarity  numeric(5,2) NOT NULL CHECK (similarity BETWEEN 0 AND 100),
  threshold   numeric(5,2) NOT NULL CHECK (threshold BETWEEN 0 AND 100),
  liveness    text        NOT NULL DEFAULT 'unknown' CHECK (liveness IN ('pass', 'fail', 'unknown')),
  reason      text        NOT NULL,
  attempt_no  integer     NOT NULL CHECK (attempt_no > 0),
  decided_by  text        NOT NULL,   -- 'service' or an actor id
  created_at  timestamptz NOT NULL    -- drives the retention purge
);

-- Rate limiting: attempts for one student inside one session.
CREATE INDEX face_attempts_session_student_idx ON face_attempts (session_id, student_id, created_at);
-- Retention purge (purgeExpiredAttempts / biometric retention policy).
CREATE INDEX face_attempts_created_at_idx ON face_attempts (created_at);
CREATE INDEX face_attempts_student_idx ON face_attempts (student_id);

CREATE TABLE check_ins (
  id                      text        PRIMARY KEY,
  session_id              text        NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  student_id              text        NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  stage                   text        NOT NULL DEFAULT 'waiting'
                          CHECK (stage IN ('waiting', 'qr', 'beacon', 'face_pending', 'identity', 'confirmed', 'failed')),
  attempt_count           integer     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  qr_verified_at          timestamptz,
  beacon_verified_at      timestamptz,
  face_verified_at        timestamptz,
  confirmed_at            timestamptz,
  failed_at               timestamptz,
  failure_reason          text,
  alternative_requested_at timestamptz,
  updated_at              timestamptz NOT NULL,
  -- One live progress row per student per session (the lecturer's live table).
  CONSTRAINT check_ins_one_per_session UNIQUE (session_id, student_id)
);

CREATE INDEX check_ins_session_stage_idx ON check_ins (session_id, stage);
CREATE INDEX check_ins_student_idx ON check_ins (student_id);

-- -----------------------------------------------------------------------------
-- Platform
-- -----------------------------------------------------------------------------

CREATE TABLE notifications (
  id         text        PRIMARY KEY,
  user_id    text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       text        NOT NULL CHECK (role IN ('super_admin', 'admin', 'lecturer', 'student')),
  type       text        NOT NULL CHECK (type IN (
               'session_started', 'session_ended', 'enrolment_requested',
               'enrolment_approved', 'enrolment_rejected', 'attendance_confirmed',
               'attendance_failed', 'beacon_offline', 'system')),
  title      text        NOT NULL,
  body       text        NOT NULL,
  read       boolean     NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  href       text
);

CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

-- Append-only audit trail. No foreign keys: the entry must outlive its actor.
CREATE TABLE audit_log (
  id          text        PRIMARY KEY,
  actor_id    text        NOT NULL,
  actor_role  text        NOT NULL CHECK (actor_role IN ('super_admin', 'admin', 'lecturer', 'student')),
  actor_name  text        NOT NULL,
  action      text        NOT NULL,
  entity      text        NOT NULL,
  entity_id   text        NOT NULL,
  detail      text        NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL
);

CREATE INDEX audit_log_created_at_idx ON audit_log (created_at DESC);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id);

-- Singleton row (id is fixed at 1) — replaces the local store's `settings`.
CREATE TABLE settings (
  id                            smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  institution_name              text        NOT NULL DEFAULT '',
  institution_tagline           text        NOT NULL DEFAULT '',
  logo_uploaded                 boolean     NOT NULL DEFAULT false,
  academic_year_id              text        REFERENCES academic_years (id) ON DELETE SET NULL,
  semester_id                   text        REFERENCES semesters (id) ON DELETE SET NULL,
  default_duration_minutes      integer     NOT NULL DEFAULT 90 CHECK (default_duration_minutes > 0),
  qr_expiry_minutes             integer     NOT NULL DEFAULT 5  CHECK (qr_expiry_minutes > 0),
  requires_enrolment_approval   boolean     NOT NULL DEFAULT true,
  attendance_window_size_minutes integer    NOT NULL DEFAULT 15 CHECK (attendance_window_size_minutes > 0),
  min_rssi                      integer     NOT NULL DEFAULT -70,
  setup_complete                boolean     NOT NULL DEFAULT false,
  -- BiometricSettings: { enabled, consentVersion, minSimilarity,
  --   maxAttemptsPerSession, livenessRequired, alternativeAllowed,
  --   alternativeNote, retentionDays }
  biometric                     jsonb       NOT NULL
);

INSERT INTO settings (id, biometric)
VALUES (1, jsonb_build_object(
  'enabled', true,
  'consentVersion', '2026-01',
  'minSimilarity', 50,
  'maxAttemptsPerSession', 3,
  'livenessRequired', true,
  'alternativeAllowed', true,
  'alternativeNote', 'If you cannot or do not want to enrol your face, contact your lecturer for a staff-assisted identity check before the session ends.',
  'retentionDays', 90
))
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Migration bookkeeping
-- -----------------------------------------------------------------------------

INSERT INTO schema_migrations (version, name)
VALUES (1, 'init')
ON CONFLICT (version) DO NOTHING;
