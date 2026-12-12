# Self-reported academic progress prototype

This feature stores student-entered program selection and course attempts separately from the canonical course catalog. It is explicitly unverified and is not a SIS integration or official academic record. Attempts are retained individually so failed grades and retakes remain visible.

## Data and ownership

- `student_academic_profiles` stores each student's selected program (`verified=false`).
- `student_course_attempts` stores owner, program, program-course row, grade, academic year, and term. Attempt rows are retained across program selection changes.
- The API derives ownership from the authenticated `app_users.id`; callers cannot select another user's record. Students can read and write only their own records.
- Catalog imports and recycle-bin actions do not write or delete student attempts. Foreign keys prevent permanent deletion of referenced programs or courses while attempts exist.

## Grade and GPA behavior

The student planning scale uses the supplied GU table: A+ begins at 97% inclusive, then A at 93%, A- at 89%, B+ at 84%, B at 80%, B- at 76%, C+ at 73%, C at 70%, C- at 67%, D+ at 64%, D at 60%, and F below 60%. Grade points are 4.0, 4.0, 3.7, 3.3, 3.0, 2.7, 2.3, 2.0, 1.7, 1.3, 1.0, and 0.0 respectively. The 97% boundary belongs to A+.

Semester GPA and CGPA use credit-weighted quality points: `sum(credits × grade points) / sum(included credits)`, rounded to two decimal places. F counts as 0.0 points; in-progress courses are not saved as graded attempts and are excluded. Semester GPA groups attempts by calendar year and normalized term. If a course appears more than once in one semester, that semester GPA is unavailable. CGPA is available only when each course has one saved graded attempt and every included course has positive credits. Repeated courses make CGPA unavailable because GU's replacement/inclusion rule has not been supplied. The student-entered program total is not used as the CGPA denominator.

These values are self-reported planning estimates, not official records. The schema still does not represent withdrawals, incompletes, or other non-letter outcomes, and permits zero-credit courses; an attempted zero-credit course therefore makes the affected GPA unavailable.

## Prerequisite groups

`course_prerequisite_groups` represents independent requirements; each mandatory group contains one course. Alternative groups contain multiple acceptable course options. The migration backfills every existing active or recycle-bin relationship as its own mandatory group. The legacy `course_prerequisites` links remain mirrored for old clients and catalog views. The existing flat prerequisite update remains an all-mandatory operation.

Catalog JSON exports and catalog backup snapshots include group metadata; the JSON import staging flow accepts `prerequisiteGroups` rows after their referenced program-course rows exist. Existing CSV/XLSX catalog exports serialize group data with each course. Admin catalog backups remain catalog-only and have no application restore route; student attempt data is retained separately and is not included in these catalog exports. A whole-database backup restore is outside this feature's verified scope.

## Migration and verification

Apply migrations `20261026100000_prerequisite_groups.sql` and `20261026110000_student_self_reported_progress.sql` only to a disposable test database during verification. They have not been applied to production. The database suite is guarded to require loopback `gu_pt_phase1_test` and explicit destructive-test confirmation. CI runs it with the repository's disposable PostgreSQL 16 service.

The new PostgreSQL integration suite is registered in `.github/workflows/architecture-review-1-integration.yml`, but that workflow was not triggered from this local-only change. No `TEST_DATABASE_URL` is available here, so migration execution, backfill, ownership persistence, group mutation, recycle-bin restore, and database error behavior remain unverified in this workspace.
