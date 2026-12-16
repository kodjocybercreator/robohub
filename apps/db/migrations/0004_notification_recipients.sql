-- =============================================================================
-- ROBOHUB Attendance System — migration 0004: a notification names any identity
-- =============================================================================
--
-- `notifications.user_id` referenced `users (id)`, but the application model
-- addresses a recipient by whichever id that role signs in with
-- (`AppNotification.userId`):
--
--   * a lecturer notification uses `course_sections.lecturer_id` — a `lecturers`
--     row, which is not a `users` row;
--   * a student without an activated account has no `users` row at all, so the
--     id is the `students` row.
--
-- The reference therefore rejected exactly the notifications the app needs to
-- write (found when a class invitation was accepted by a student who had not
-- activated an account: `notifications_user_id_fkey` violation).
--
-- The foreign key is dropped, not redirected: there is no single table to point
-- at. `notify()` in `src/services/core.ts` no longer writes a student
-- notification when that student has no account to read it in, and the audit
-- trail already carries the same fact with no foreign key for the same reason.
-- The `(user_id, created_at DESC)` index is unchanged.
-- =============================================================================

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_user_id_fkey;

-- Migration bookkeeping (same pattern as 0001–0003).
INSERT INTO schema_migrations (version, name)
VALUES (4, 'notification_recipients')
ON CONFLICT (version) DO NOTHING;
