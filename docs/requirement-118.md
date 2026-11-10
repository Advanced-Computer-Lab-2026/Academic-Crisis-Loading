# Requirement 118: two consecutive probation semesters

Requirement 118 uses the existing `users` collection and Nodemailer email service. It sends the specified **Academic Probation Warning – GUC** email to the saved student GUC address, with the wording **may be exposed to termination**, after two consecutive completed probation semesters. It changes only warning delivery metadata; it does not calculate GPA, assign academic standing, change enrollment, or terminate accounts.

## Existing architecture and integration point

The backend has Express controllers/routes, the strict Mongoose `User` schema, JWT authentication in `middleware/authMiddleware.js`, academic-history reads, and `services/emailService.js`. `StudentProfile` also reads the `users` collection. Neither student model nor any route/service currently finalizes academic standing or writes probation history. The general `PATCH /api/users/:id` validator accepts academic-history details but not `academicStanding` or `probationHistory`. There is therefore no existing finalization workflow to attach an automatic email trigger to.

As subsequently requested, successful Advising Student login now calls `processLoginProbationWarning` after checking the password and activation. It treats the latest saved `probationHistory` semester as completed and requires the saved top-level `academicStanding` to agree. The warning is sent to `users.email`, not to the Gmail sender account. Repeated logins for the same qualifying semester do not resend a successfully accepted email. The login response includes `probationWarning.status` (`sent`, `already-sent`, `not-eligible`, or a delivery/error status). Delivery errors do not block successful authentication. Shared SMTP connection/greeting/socket timeouts bound normal waits, and ambiguous delivery keeps its claim rather than resending blindly.

The separate `processFinalizedProbationStanding` service remains available for a future trusted results-finalization workflow. That workflow must first persist the completed semester's `probationHistory` entry and matching top-level `academicStanding`, then await:

```js
import { processFinalizedProbationStanding } from './services/probationWarningService.js';

// After the finalized standing/history write has committed successfully:
const result = await processFinalizedProbationStanding(studentId, {
  finalizedSemester: completedSemesterNumber
});
// Monitor the result; retry confirmed failures, reconcile uncertain outcomes.
```

Call the explicit finalization service after committing any database transaction, outside an automatically retried transaction callback. Login already has its own integration; profile reads and page refreshes do not send email. Direct Compass edits do not invoke backend JavaScript, but a subsequent valid login checks those saved records. The local command below also provides an explicit processing entry point. No new public standing-update API, background scan, or frontend page is added. The future finalization workflow must supply its own staff authorization and finalization lifecycle.

The dependency on requirement 53 is handled through the existing student academic data. Warning delivery does not alter the advising-student details view or academic records.

## Chronology and eligibility

The user/profile models represent numbered student-progression semesters (`3`, `4`, etc.); `User.currentSemester` is stored as text and `StudentProfile.currentSemester` as a number. The separate `Term` model represents academic years and seasons. The warning uses numbered semesters from `probationHistory`, never lexicographical sorting, a count of probation entries, or the season order in `Term`.

Direct service/CLI callers explicitly pass `finalizedSemester`; login derives it numerically from the latest saved history record. `currentSemester` may already refer to the next enrolled semester and is not used as proof that a semester is complete. The service assumes saved history represents completed results, verifies the latest history semester equals the supplied completed semester, and requires both latest records to be exactly `Probation`, consecutive, and consistent with the saved top-level `academicStanding`. Positive safe-integer numbers and numeric strings are accepted. Missing, insufficient, malformed, duplicate, conflicting, gapped, recovered, or stale histories do not qualify. Duplicate history is rejected conservatively and must be corrected by the authoritative academic workflow; delivery does not repair it.

Only the exact role `advising_student` qualifies, as specified. Other spellings and other roles do not trigger this warning. The saved email is validated with the project's Joi email validation and `@student.guc.edu.eg` convention; whitespace/case are normalized for delivery. No client-selected recipient is accepted.

Each qualifying completed semester can generate at most one confirmed warning under the service's normal processing rules. A third consecutive probation semester also meets the latest-two rule and can generate a warning for that later semester, while reprocessing the same semester cannot. Recovery breaks the qualifying pair.

## Tracking and concurrent delivery

The strict `User` schema now supports optional `probationHistory` and `probationWarning` subdocuments. Existing documents without either field remain valid and are not migrated or backfilled. Normal processing reads them with `lean()` and writes only `probationWarning`, so unrelated required fields in legacy academic documents are not revalidated or rewritten.

The three requested tracking fields describe the latest **successful** warning. They change only when the provider's accepted-recipient list confirms acceptance of this student's email:

```js
probationWarning: {
  lastWarningSemester: 4, // actual qualifying completed semester
  emailSent: true,
  sentAt: ISODate('...'),
  delivery: {
    state: 'sent', // sending | sent | failed | uncertain
    semester: 4,
    token: 'unique-attempt-token',
    startedAt: ISODate('...'),
    messageId: 'provider-message-id'
  }
}
```

`delivery` is the minimal additional claim/attempt state. The original three fields cannot prevent two workers reading `emailSent: false` and both sending before either records success. A native MongoDB atomic compare-and-set matches the exact saved academic history and warning snapshot before replacing only warning metadata with a unique `sending` claim. Only one concurrent worker can claim that snapshot. Native updates preserve raw legacy history values, including numeric-string semesters. Completion/failure updates require ownership of the same token.

Confirmed SMTP rejection, authentication/connection failure before submission, or explicit recipient rejection marks the attempt `failed`; rerunning the service can retry it. An earlier successful warning's semester/time remain intact if a later attempt fails. Missing recipient confirmation or a possibly delivered SMTP timeout marks `uncertain`. A simulated `email-skipped-in-test` response never marks a real warning as successful.

An active `sending` or `uncertain` claim blocks automatic resending, including after a restart. There is deliberately no expiring lease: a slow SMTP request or crash after provider acceptance cannot safely be distinguished from nondelivery by a clock. If acceptance succeeds but saving tracking fails, the claim stays `sending`. MongoDB and SMTP do not share a transaction, so exactly-once external delivery cannot be guaranteed. Provider acceptance is also not proof of inbox delivery or absence of a later bounce. These cases require operator reconciliation rather than an unsafe automatic resend.

Finalization must serialize academic corrections for a student while a delivery is in flight. The snapshot check blocks changes made before claiming; it cannot recall an email already submitted while another process subsequently changes the student's results. For background retries, the upstream workflow should retain its completion event and monitor non-success results. This service does not silently scan or send on startup.

## Configuration and packages

No new npm packages are required. `mongoose`, `joi`, `dotenv`, and `nodemailer` already exist in `server/package.json`.

The backend and processing command load `University-Schedule-Management-System/server/.env`. Its `MONGODB_URI` is configured for the requested `University_Scheduling_System_Test` database and was verified by a read-only ping. Real credentials remain only in the Git-ignored local `.env`. A secret-free `server/.env.example` is provided.

Required environment variable names for this feature:

- `MONGODB_URI`
- `EMAIL_USER`
- `EMAIL_PASS`

Optional existing mail settings are `EMAIL_SERVICE` (defaults to Gmail), `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_SECURE`, `EMAIL_FROM`, and `EMAIL_FROM_NAME`. The existing service also recognizes `MAIL_USER`, `EMAIL_PASSWORD`, `SMTP_HOST`, `SMTP_PORT`, and `SMTP_SECURE` aliases. Match secure/port settings to your provider. No SMTP credentials are hardcoded. Gmail SMTP settings are configured in the local Git-ignored `.env`; SMTP connection and authentication were verified without sending an email.

The existing `NODE_ENV=test` mail behavior suppresses real delivery unless `SEND_REAL_EMAILS_IN_TESTS=true`; do not enable that for automated tests. Requirement 118 tests inject mocked delivery and a mocked Nodemailer transport and never use real student addresses for delivery.

## Local verification

From `University-Schedule-Management-System/server`, run:

```powershell
npm run test:probation
node --test test/probationWarnings.test.js test/probationLogin.test.js test/studentGraduationPlans.test.js test/studentExitExamRequests.test.js
```

Coverage includes all eleven requested scenarios plus unsorted/numeric-string semesters, gaps, conflicting duplicates, stale finalized standing, invalid recipients, ambiguous delivery, acceptance-persistence failure, simulated email, schema compatibility, exact message wording, and preservation of prior academic data. Concurrency is exercised with 25 simultaneous attempts against an atomic database stub. These tests do not connect to Atlas or deliver emails.

Login tests additionally cover a successful login invoking the actual mail adapter with a mocked SMTP transport, repeated/concurrent logins sending once, wrong passwords and inactive accounts sending nothing, nonqualifying histories/roles, confirmed SMTP failure followed by retry, and uncertain/tracking failures preserving login success and duplicate protection.

To exercise real delivery through the frontend, restart the backend, then sign in as an active `advising_student` with a valid saved `@student.guc.edu.eg` email whose mailbox you can access. Its top-level `academicStanding` must be `Probation`, and its latest two saved history entries must be consecutive probation semesters (for example 3 and 4). If no successful warning is recorded for that semester and no unresolved claim exists, the login sends the warning using the configured Gmail sender. Subsequent logins return `already-sent`. Check the student mailbox and MongoDB tracking below. This uses saved academic records as they stand; the implementation does not change academic history to make an arbitrary student eligible.

To preview a real saved student's eligibility without writes or email:

```powershell
npm run probation:process -- --student-id <MongoDB-user-id> --finalized-semester 4
```

Use the actual completed semester, not the example `4`. The default command reports `dryRun: true` and `eligible`, `not-eligible`, `already-sent`, `invalid-email`, `not-found`, or `reconciliation-required`. Previewing does not mark anything sent.

Only after SMTP configuration and deliberate selection of an authorized recipient, add `--send` to process the saved finalized standing. This sends a real warning if eligible. Do not use `--send` as a test against real student accounts. Repeating a successful invocation returns `already-sent`. Confirmed failures can be retried with the same command after fixing their cause. No production records were altered or warning emails sent during implementation.

## Verify tracking in Compass or mongosh

Open `University_Scheduling_System_Test`, collection `users`, and inspect the intended student's document, or run:

```js
db.users.findOne(
  { _id: ObjectId('<MongoDB-user-id>') },
  { role: 1, email: 1, academicStanding: 1, currentSemester: 1,
    probationHistory: 1, probationWarning: 1 }
);
```

For a successful semester-4 warning, verify `lastWarningSemester: 4`, `emailSent: true`, a non-null `sentAt`, and `delivery.state: 'sent'`. Before any successful send, previewing leaves fields unchanged. A confirmed failed first attempt has `emailSent: false`, null success semester/time, and `delivery.state: 'failed'`. If an earlier semester succeeded, its success fields stay present while the later attempt is marked failed.

For an abandoned `sending` or `uncertain` attempt, first establish that no worker still owns an active SMTP operation. Inspect provider logs using the recipient, claim's `startedAt`, and `messageId` where available. Do not clear the claim simply because it is old. If the provider confirms acceptance, atomically match the current claim token/state and set the success fields for `delivery.semester` plus `delivery.state: 'sent'`. If the provider confirms nondelivery, atomically match that claim and set `delivery.state: 'failed'` before retrying. If the outcome remains unknown, keep it blocked. Do not rewrite academic history or remove evidence of a previously successful warning during reconciliation.

## Files

Created:

- `server/src/utils/probationEligibility.js`: reusable chronological eligibility check.
- `server/src/services/probationWarningService.js`: delivery claims, SMTP acceptance tracking, retry/reconciliation rules.
- `server/scripts/processProbationWarning.js`: explicit processing command, dry-run by default.
- `server/test/probationWarnings.test.js`: mocked automated coverage.
- `server/test/probationLogin.test.js`: successful/failed login and one-time warning integration coverage.
- `server/.env.example`: secret-free configuration template.
- `docs/requirement-118.md`: integration, configuration, testing, and operational instructions (this file).

Modified:

- `server/src/models/User.js`: optional probation schemas.
- `server/src/services/emailService.js`: exact Requirement 118 message using existing mail transport.
- `server/src/controllers/authController.js`: login-triggered warning after credential verification, with nonblocking error handling.
- `server/package.json`: processing/test commands and inclusion in the full test suite.
- `README.md`: feature and documentation link.

Paths starting with `server/` are relative to `University-Schedule-Management-System/`; `docs/` and `README.md` are at repository root. No frontend files or unrelated academic records are changed.
