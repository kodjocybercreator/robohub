-- =============================================================================
-- ROBOHUB Attendance System — migration 0003: admission date on students
-- =============================================================================
--
-- The attendance model has no idea when a student was admitted: `students` is
-- the roster the app knows, nothing more. An import of the university's
-- published admission list needs that fact, because the same list carries
-- several intakes (for example 2025 and 2026) and they must stay separable.
--
-- The column is deliberately NOT part of `src/store/types.ts`:
--   * the browser store does not need it, so it is not in `server/store/schema.ts`
--     SPECS either — `hydrate()` selects the SPECS columns only and `persistChanges`
--     never writes a row that would touch it;
--   * it is written once by `scripts/import-admitted.ts` and read by reports
--     or SQL, so it can be added to the model later without a rewrite.
-- It is nullable: the eight seeded roster students have no admission record.
-- =============================================================================

ALTER TABLE students ADD COLUMN IF NOT EXISTS admitted_on date;

-- "Who came in this intake?" — the question this column exists to answer.
CREATE INDEX IF NOT EXISTS students_admitted_on_idx ON students (admitted_on);

-- Migration bookkeeping (same pattern as 0001 and 0002).
INSERT INTO schema_migrations (version, name)
VALUES (3, 'student_admitted_on')
ON CONFLICT (version) DO NOTHING;
