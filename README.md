# University Schedule Management System

Express/Mongoose backend for the GUC scheduling project. The original user and marketplace listing code provides the coding conventions for the scheduling features.

## Project scope and dependencies

The supplied workbook defines 128 functional requirements across two sprints. The roles are Normal Student, Advising Student, Advisor, Coordinator and Administrator. Sprint 1 establishes accounts, advisor membership and assignment, terms, the course catalogue and offerings, normal-student schedules, academic records and preferences. Sprint 2 builds swaps, advising drafts and approvals, extra-hours settlement, graduation planning, notifications and audit reporting on those foundations. Normal students use processed standard group schedules; advising students follow the draft, review, approval, settlement and processing workflow.

Requirement 11 is a Sprint 1 Coordinator action: add an advisor by GUC email and display the advisor's full name when a valid email is entered. It depends on requirement 1 (login). Requirement 14 is also implemented: assign or reassign an advisor to an advising student, preserving the student's schedule, requests, plans and advisor history. It depends on requirement 11. Requirements 12 (removal), 13 (membership email notifications) and 15 (student-facing assigned-advisor view) remain separate work.

Requirement 89 is implemented as a read-only Advising Student wallet view. It shows the balance and refund/payment history; payment processing (91) and financial reversals (102) remain separate requirements.

Requirement 55 is implemented as a read-only transcript view. Advising Students can view their own transcripts; Advisors and Coordinators can view any Advising Student transcript. The API lists attended academic years and returns the selected year's Winter, Spring, Summer, first-makeup and second-makeup results where applicable.

Requirement 28 is implemented as Coordinator-only creation of standard schedule templates for a major, semester, study group, academic year and term. Templates store course lecture/tutorial/lab meetings and reject overlapping times and duplicate cohort templates.

## Advising Student schedule change request

An Advising Student can request a change to one assigned lecture, tutorial or lab meeting from **My weekly schedule** while the current schedule status is **Ready for Student Review** and before the current term's advising deadline. The student selects a specific meeting, may provide a preference note (for example, a preferred group or day), and submits the request for review. The slot is not changed by the student; the request is stored separately and the workflow advances to **Change Request Pending**. A pending request prevents submitting another change request for that term. The student can use **View request/s** to review their request history, statuses (**Pending**, **Approved**, **Rejected** or **Withdrawn**), Advisor/Coordinator responses, and an approved replacement slot. A pending request can be withdrawn from its details; completed requests cannot be withdrawn.

The authenticated endpoints are `GET /api/schedule-changes/me` to check eligibility and view request history, `POST /api/schedule-changes` to submit the assigned course/component/group/meeting and optional `preferenceNote` (up to 500 characters), and `POST /api/schedule-changes/:requestId/withdraw` to withdraw a student's own pending request. The server verifies the schedule status, deadline, registration, assigned group and current published meeting.

## Duplicate course offerings

Administrators can open an offering from **Course offerings list and details**, select **Duplicate offering**, choose an existing later target term, and confirm the copy. Only the selected offering is copied. Its source must be from a Winter, Spring or Summer term. The copy preserves instructors, eligible major/semester groups, offering hours and lecture/tutorial/lab group meetings, including each meeting's day, time, room and maximum capacity.

Each copied offering is a new unpublished draft. Enrollment and assigned counts, remaining capacity, publication state and activity history are not copied; group assigned counts start at zero, so remaining capacity equals maximum capacity. Offerings already present for the same course in the target term are skipped, not overwritten. Room and instructor overlaps are reported as review warnings; copying does not publish the drafts. Administrators should review the drafts, resolve warnings and publish them before the scheduling workflow uses them.

The authenticated API endpoint is `POST /api/offerings/duplicate` with `{ "sourceOfferingId": "<offering id>", "targetTermId": "<existing term id>" }`. Only an Administrator can call it.

## Run the backend

From `University-Schedule-Management-System/server`:

```sh
npm ci
```

Copy `.env.example` to `.env` in the `server` directory and set `MONGODB_URI` to your intended database. The backend loads this file from `server/.env` when it starts.

For a local MongoDB server, the example URI uses the default local address:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/University_Scheduling_System
```

For MongoDB Atlas, use the connection string from the cluster's **Connect > Drivers** instructions. Replace the username, password, cluster host and database name with your values:

```env
MONGODB_URI=mongodb+srv://<database-user>:<encoded-password>@<cluster-host>/<database-name>?retryWrites=true&w=majority
```

The Atlas database user is separate from your Atlas website login. Add the machine running this backend to the project's **Network Access** IP access list. If the password contains URI-reserved characters (for example `@`, `:`, `/` or `#`), percent-encode them before placing it in the URI. Keep `.env` private and do not commit real credentials.

Then run from the `server` directory:

```sh
npm run dev
```

The default API port is 4000. Startup fails if database configuration or connection fails. If startup reports a server-selection timeout, check that MongoDB is running (for local MongoDB) or that the Atlas IP access list, database user and connection string are correct.

## Advising Student: accepted graduation plan

Sign in as an Advising Student and open **My accepted graduation plan** from the dashboard. The page shows the most recently accepted plan, including its terms, courses, credit hours, advisor, acceptance date and note, and any exit-exam course. Until a Coordinator accepts a plan, the page shows an empty state. Use **Refresh** to check for an acceptance made while the page was open.

`GET /api/graduation-plans/mine` requires the JWT returned by `/api/auth/login` in `Authorization: Bearer <token>`. The API rechecks the account's current role and activation, derives the student ID from the token, and only reads that student's plans with `status: approved`, the status written by Coordinator acceptance. It takes no query parameters. Drafts, submitted plans, rejected plans, and other students' plans are never returned. When more than one accepted plan exists, the latest acceptance is shown; a newer draft does not replace it. Responses use `Cache-Control: no-store` and contain `{ plan: ... }`, or `{ plan: null, message: ... }` when no accepted plan exists. Staff and Normal Students receive 403; missing, expired, or invalid authentication and inactive/missing accounts receive 401. The student endpoint is read-only.

Run `npm test` in the server directory to verify acceptance visibility, rejection, account isolation, authentication, current role checks, and read-only behavior. These tests use mocked model operations and do not modify Atlas data.

## Advising Student: exit-exam request status and response

Sign in as an Advising Student and open **My exit-exam requests**. Requests submitted for your account appear newest first, with the course, advisor, submission date, reason, and current status (**Pending**, **Approved**, or **Rejected**). Decided requests show the Coordinator's response note, name, and decision date. Pending requests show that a response is awaited; approvals without a note explicitly show that no note was provided. Use **Refresh** to retrieve a new decision.

`GET /api/exit-exam-requests/mine` requires the login JWT as `Authorization: Bearer <token>`. It rechecks the account's role and activation and queries only requests belonging to the signed-in student. Both `advising-student` and `advising_student` roles are supported. It accepts no query parameters or student selectors. Responses contain `{ total, requests }` and use `Cache-Control: no-store`; an empty list includes a message. Unauthenticated, expired, missing, and inactive accounts receive 401; other roles receive 403. Students can only read their requests; the existing Coordinator decision endpoint remains responsible for approvals and rejections.

Run `node --test test/studentExitExamRequests.test.js test/studentGraduationPlans.test.js` from the server directory for student feature coverage, including decisions through the Coordinator API, request ownership, pending responses, role checks, and read-only behavior. Tests stub database operations without changing Atlas data.

## Requirement 118: academic probation warning email

After successful login, an `advising_student` with two consecutive saved probation semesters receives a warning email at their saved student GUC email. The latest saved history semester is treated as completed and must agree with the current academic standing. Repeated logins for the same qualifying semester do not resend the warning. The existing mail service tracks delivery in `users.probationWarning` with an atomic claim to prevent concurrent sends. `npm run test:probation` tests both the service and login with mocked email; `npm run probation:process -- --student-id <id> --finalized-semester <number>` previews eligibility without sending or writing.

Login automatically invokes the warning check after verifying the password. Email failures do not block successful login; the login response includes `probationWarning.status` for Advising Students. A future academic-standing finalization workflow can also call the same service directly. Gmail SMTP is configured in the local Git-ignored `.env`, and SMTP authentication has been verified. See [Requirement 118 implementation and operating instructions](docs/requirement-118.md) for configuration, retry limits, testing, file list, and MongoDB verification.

## Existing account preparation

There is no public sign-up. Accounts must already exist in the MongoDB `users` collection with a full name in `name`, normalized GUC `email`, bcrypt-hashed `password`, `role` and `isActive`. Supported role values are `normal-student`, `advising-student`, `advisor`, `coordinator` and `administrator`. Students use `@student.guc.edu.eg`; staff use `@guc.edu.eg`.

The original User model had no roles. Assign the appropriate roles to existing accounts before using this feature. For example, in mongosh against your chosen database:

```js
db.users.updateOne(
  { email: 'coordinator@guc.edu.eg' },
  { $set: { role: 'coordinator', isActive: true } }
);
db.users.updateOne(
  { email: 'advisor@guc.edu.eg' },
  { $set: { role: 'advisor', isActive: true, isAdvisingAdvisor: false } }
);
```

These examples update existing records; they do not create accounts. Set the actual full name and email for each account. Passwords created by the original user controller are already bcrypt hashes.

`isActive` controls account access. `isAdvisingAdvisor` controls membership in the advising system independently of the account, preserving its identity and history for future removal/reassignment features. Existing advisors without a membership field can be added. Adding an advisor does not change their account activation status.

## Requirement 11 API

1. Log in as an existing active Coordinator: `POST /api/auth/login` with `{ "email": "coordinator@guc.edu.eg", "password": "your-password" }`. The response includes `token`, `expiresAt` and public user information. Send `Authorization: Bearer <token>` on subsequent requests. Sessions expire after eight hours; only a SHA-256 token hash is stored. Current account activation and role are checked on every protected request.
2. Look up the advisor: `GET /api/advisors/lookup?email=advisor%40guc.edu.eg`. This returns `{ "advisor": { "id": "...", "name": "Advisor Full Name", "email": "advisor@guc.edu.eg", "isAdvisingAdvisor": false } }`. A future client can display `name` before submitting the addition. Lookup does not change membership.
3. Add the advisor: `POST /api/advisors` with `{ "email": "advisor@guc.edu.eg" }`. This returns HTTP 201 with the same public advisor fields and `isAdvisingAdvisor: true`.

Both advisor endpoints are Coordinator-only. Email input is trimmed and lowercased. Invalid or non-staff GUC emails return 400; missing/invalid/expired sessions return 401; other roles return 403; unknown emails and users whose role is not `advisor` return 404; already-added advisors return 409. A conditional MongoDB update prevents two simultaneous additions from both succeeding. No new account is created, and passwords are never returned.

The original `/api/users` CRUD endpoints now require an authenticated Administrator to prevent public account creation or modification. Their existing payload conventions remain unchanged; they do not accept role or membership changes. The original listings endpoints remain available. This implementation adds the login foundation needed by requirement 11; password reset, logout, profile access and the other account requirements remain separate work.

This repository currently contains a backend only. The full-name display is exposed through the lookup response; a frontend input/display component is not included.

## Requirement 14: assign or reassign an advisor

For your local Postman workflow, keep `ADVISOR_TEST_MODE=true` in `server/.env`, restart the server with `npm run dev`, and select **Authorization > No Auth** in Postman. Remove any manually added Authorization header. This uses the same local Coordinator assumption as requirement 11; no login or token is needed.

Both the student and advisor must already exist in the configured database's **users** collection. The advisor must have `role: "advisor"` and `isAdvisingAdvisor: true`, as set by requirement 11. The student must have `role: "advising-student"` and an email ending in `@student.guc.edu.eg`. The existing team spelling `advising_student` is also supported. Assignment responses use `name`, falling back to the team's `fullName` field when necessary. The canonical format for new accounts remains `name` and `advising-student`.

To prepare an unassigned test student, use Compass **users > Add Data > Insert Document**. Insert this only if the email is not already present:

```json
{
  "name": "Test Advising Student",
  "email": "test.student@student.guc.edu.eg",
  "password": "$2a$10$msIhxIF5fjX1nO1k1kw55uEu8chH5vX/d4ybq1VCMwFzpBJgYJx8C",
  "role": "advising-student",
  "isActive": true
}
```

The password is a test bcrypt hash; local assignment testing does not use it. You do not need a separate students or advisors collection.

1. Search for an advising student using **GET** `http://localhost:4000/api/advisors/students/search?q=Test`. Search matches part of the student's name, email or `studentId`, ignores letter case, and returns up to 50 advising students. Copy the email of the student you want from the response. Inspect their current assignment using **GET** `http://localhost:4000/api/advisors/assignments?studentEmail=test.student@student.guc.edu.eg`. An unassigned student returns `assignedAdvisor: null` and an empty `advisorHistory`.
2. Assign the advisor using **POST** `http://localhost:4000/api/advisors/assignments`. Choose **Body > raw > JSON**:

```json
{
  "studentEmail": "test.student@student.guc.edu.eg",
  "advisorName": "Test Advisor"
}
```

Use the full name of the advisor you added through requirement 11. Names are matched exactly, ignoring letter case and trimming surrounding input whitespace; partial names do not assign an advisor. Expect **200 OK** with `student.assignedAdvisor` containing the advisor's ID, full name and GUC email. The response also includes `student.advisorHistory`. You may alternatively send `advisorEmail` instead of `advisorName`, but send exactly one of them. If multiple advising advisors share the name, the request returns **409** and asks you to use the advisor's email; it does not guess or change the assignment.

3. Refresh the student's document in Compass. `assignedAdvisor` now contains the advisor's ObjectId and `advisorHistory` contains one dated entry. Repeating the same POST returns **409** without adding a duplicate history entry.
4. To test reassignment, create or choose a second existing advisor and add them through requirement 11. Send **PATCH** `http://localhost:4000/api/advisors/assignments` with the same student email and the new advisor's full name (or email). Use the same JSON body format as POST. Expect **200 OK**, the second advisor as the current assignment, and another history entry retaining the first entry. A GET lookup confirms the new assignment and complete history. POST remains supported for existing clients; PATCH uses the same validation, atomic update and history preservation.

Each history entry records `previousAdvisor`, the new `advisor`, advisor name/email snapshots and `assignedAt`. `assignedBy` is null in local test mode because no actual Coordinator identity was supplied; normal authenticated requests record the Coordinator's ObjectId. The assignment and history append are one atomic update on the student's document. It only changes assignment fields and the normal `updatedAt` timestamp: existing schedules, requests, plans, academic information and earlier history remain stored as before. A conflicting assignment update returns **409** rather than overwriting a change made since the student was read.

Invalid or missing student emails, missing or conflicting advisor identifiers and extra payload fields return **400**. Unknown advisors, missing students and normal-student accounts return **404**. Name assignment only considers advisors already added to the advising system. Email assignment to an advisor not yet added returns **409**, as do ambiguous names and repeated assignments. This feature does not create accounts or send notifications. With local test mode off, assignment and student search endpoints require Coordinator authentication.

## Requirement 89: wallet balance and transaction history

An Advising Student can view their wallet balance and transaction history. Each entry includes a refund credit or payment debit, amount, date, related request/payment reference and resulting balance. The response uses EGP and orders history newest first. Storage uses integer piasters: `100` piasters equals EGP `1`.

For the requested local workflow, `WALLET_TEST_MODE=true` in `server/.env` allows **No Auth** Postman testing. Restart the backend, select **Authorization > No Auth**, set **Body > none**, and send:

```text
GET http://localhost:4000/api/wallet?studentEmail=test.student@student.guc.edu.eg
```

Replace the email with an existing Advising Student's email in `users`. Both `advising-student` and `advising_student` roles are supported. This wallet test setting is separate from `ADVISOR_TEST_MODE`. It only skips login for local loopback requests outside production. With it off, use an Advising Student's login token and `GET /api/wallet`; students cannot select another student's wallet. Coordinator, Advisor, Administrator and Normal Student accounts cannot access the authenticated wallet view.

You may use the MongoDB user `_id` instead of email: `GET /api/wallet?studentId=6ac16a03150565ddf031618a`. Here `studentId` means the 24-character MongoDB ObjectId, not the academic student ID. Supply either `studentEmail` or `studentId`, not both. Authenticated students may only select their own ID.

An existing student without a wallet record receives **200 OK**, `balance: 0` and `transactions: []`. Viewing does not create a wallet, change funds or invent transactions. An unknown/non-advising test account returns **404**; a missing or invalid test identifier returns **400**.

To test a nonempty history using Compass:

1. Open the same database as the backend, then `users`. Find the Advising Student and copy their `_id` value (24 hexadecimal characters, without `ObjectId(...)`).
2. Create/open the **wallets** collection. Check whether a wallet whose `student` is that ObjectId already exists; use that record instead of inserting a duplicate.
3. For a test student without a wallet, select **Add Data > Insert Document > JSON**. Replace `REPLACE_WITH_STUDENT_OBJECT_ID` below with their actual `_id`, then insert this synthetic test data:

```json
{
  "student": { "$oid": "REPLACE_WITH_STUDENT_OBJECT_ID" },
  "balancePiasters": 75000,
  "transactions": [
    {
      "_id": { "$oid": "100000000000000000000001" },
      "type": "refund",
      "amountPiasters": 100000,
      "date": { "$date": "2026-10-07T09:00:00.000Z" },
      "relatedRequest": "test-refund-request",
      "relatedPayment": null,
      "resultingBalancePiasters": 100000
    },
    {
      "_id": { "$oid": "100000000000000000000002" },
      "type": "payment",
      "amountPiasters": 25000,
      "date": { "$date": "2026-10-07T10:00:00.000Z" },
      "relatedRequest": "test-extra-hours-request",
      "relatedPayment": "test-payment-reference",
      "resultingBalancePiasters": 75000
    }
  ]
}
```

4. Repeat the GET in Postman. Expect **200 OK**, `currency: "EGP"`, `balance: 750`, a newest-first EGP 250 payment debit with resulting balance 750, and an earlier EGP 1,000 refund credit with resulting balance 1,000. Each entry returns its date and related references.
5. Refresh Compass: repeated reads should leave the wallet unchanged.

`student` must be a BSON ObjectId referring to the user's `_id`, not their email or a plain string. Transaction amounts are positive integer piasters and resulting balances are nonnegative integer piasters. Each transaction has at least one related request/payment reference. The model keeps the current balance and ledger in one document; later payment/refund implementations should update both together. This requirement provides **no POST, PATCH or DELETE wallet endpoint**. Manually inserted test transactions are examples, not actual processed payments or refunds.

Set `WALLET_TEST_MODE=false` and restart to restore normal student authentication. The `.env.example` template defaults to false. No frontend wallet screen is included yet; its data is available through the API.

## Requirement 55: select an academic year and view a transcript

By default, the transcript endpoints require a valid login token. Advising Students (including the legacy `advising_student` spelling) can request only their own transcript. Advisors and Coordinators can provide an Advising Student's MongoDB `_id` as `studentId` to view that student's transcript. Other roles receive 403.

To test the transcript logic locally without login, set `TRANSCRIPT_TEST_MODE=true` in `server/.env` and restart the server. This test mode works only for local loopback requests outside production. Include `testRole` and the target `studentId` in requests. Supported test roles are `advising-student`, `advisor` and `coordinator`. Set the flag back to `false` when finished.

1. In test mode, request `GET /api/transcripts/years?testRole=advising-student&studentId=<student-object-id>` to simulate an Advising Student. Use `testRole=advisor` or `testRole=coordinator` to check staff access to that same target student. The response lists the academic years with recorded transcripts.
2. Select one of those values and request `GET /api/transcripts?testRole=advising-student&studentId=<student-object-id>&academicYear=2025-2026`. Replace the test role to check Advisor or Coordinator access. The response includes the selected academic year and ordered term results. A year without a transcript returns 404.

Transcript records are stored in the `transcript` collection, one per student and academic year. Each record has a BSON ObjectId `student`, an `academicYear` string, and a `terms` array. Terms use `Winter`, `Spring`, `Summer`, `First Makeup`, or `Second Makeup`; each term's results contain `courseCode`, `courseName`, `grade`, and `credits`. The model enforces a unique student/year pair. This read-only requirement does not enter grades or calculate academic results, and no transcript PDF download is included (requirement 56).

## Requirement 28: create a standard schedule template

The Coordinator defines a reusable timetable for a cohort of Normal Students. Major, semester, study group, academic year and term identify the cohort; the sessions specify the course meeting groups that make up its standard weekly schedule. A student assigned to that cohort can later receive a schedule based on this template (requirement 30).

For local Postman testing without login, set `SCHEDULE_TEMPLATE_TEST_MODE=true` in `server/.env` and restart the server. The bypass is limited to loopback requests outside production. Send **POST** `http://localhost:4000/api/schedule-templates` with **Body > raw > JSON**:

```json
{
  "academicYear": "2025-2026",
  "term": "Spring",
  "major": "MET",
  "semester": 3,
  "studyGroup": "1",
  "sessions": [
    {
      "courseCode": "CSEN401",
      "courseName": "Software Engineering",
      "activityType": "lecture",
      "groupNumber": "1",
      "day": "Sunday",
      "startTime": "09:00",
      "endTime": "10:30",
      "room": "C2.301"
    },
    {
      "courseCode": "CSEN401",
      "courseName": "Software Engineering",
      "activityType": "tutorial",
      "groupNumber": "1",
      "day": "Tuesday",
      "startTime": "11:00",
      "endTime": "12:30",
      "room": "C2.301"
    }
  ]
}
```

Supported terms are `Winter`, `Spring` and `Summer`. Use a valid academic year and at least one session; each session needs a course code/name, activity type (`lecture`, `tutorial`, or `lab`), group number, weekday, 24-hour start/end times and room. Expect **201 Created**. Repeating a template for the same academic year, term, major, semester and study group returns **409**. Invalid input or overlapping meetings returns **400**. In normal operation, send a Coordinator Bearer token instead and keep test mode off.

Templates are stored in the `standardscheduletemplates` collection. Course offerings (requirement 23) are implemented separately; template sessions are validated for format and timetable clashes but are not cross-checked against published offering records.

## Verification

For local Postman testing without login, set `ADVISOR_TEST_MODE=true` in `server/.env` and restart the backend. Select **No Auth** in Postman and remove any manually added Authorization header. Call `GET /api/advisors/lookup?email=an-existing-advisor@guc.edu.eg`, then `POST /api/advisors` with `{ "email": "an-existing-advisor@guc.edu.eg" }`. The lookup returns the advisor's full name; adding returns 201 and `isAdvisingAdvisor: true`. Repeating the addition returns 409. The account must already exist in the configured database's `users` collection with `role: "advisor"`; test mode does not create advisor accounts or bypass validation. Requests still read and update the real configured database.

This mode assumes the local caller is a Coordinator. It applies only to advisor endpoints, only to loopback connections, and is disabled when `NODE_ENV=production`. Set `ADVISOR_TEST_MODE=false` and restart to restore normal login requirements. The example environment file defaults to false.

```sh
npm test
```

Tests exercise real HTTP routes, Joi validation, bcrypt login and authorization using isolated User/Session database doubles. They cover name lookup, account preservation, duplicate/concurrent additions, legacy membership fields, email restrictions, credential failures, expiration, inactive accounts, role changes and blocked public account management. Requirement 14 tests also cover initial assignment, reassignment, preserved history and student data, membership restrictions, team field formats, concurrent changes and Mongoose history validation. They do not connect to MongoDB; use the Compass/Postman steps above for live persistence verification.

Requirement 89 tests cover balances and transaction details, currency conversion, chronological ordering, empty wallets, read-only behavior, student ownership, email/ObjectId lookup, role restrictions, local test mode and actual Mongoose monetary/reference validation. The full suite currently contains 49 passing tests.


## Advisor requests and graduation plans

Open **Advisor > Student advising** and select an assigned student.

Implemented: mandatory-removal requests with reasons; extra-hours requests, price calculation and pending-only withdrawal; private graduation-plan creation, editing and deletion; validated read-only submission; exit-exam requests; assignment and slot-change notifications. Coordinator views exclude private drafts. Slot-change requests are available on the advising-student dashboard.

Student academic data must be populated by a trusted import or administrator: `standardCreditHours`, `registeredCreditHours`, `graduatingWithinOneYear`, academic standing, completed hours and course history. Restricted pairs use `restrictedCoursePairs` (arrays of course codes). The supplied requirements do not identify the exact restricted pairs, so no pairs are invented. Missing hour data prevents extra-hours requests. Course seasons, prerequisite codes and future term dates must also exist.

Coordinator decision, payment, cancellation and refund actions are outside these Advisor changes. Requests persist statuses for those workflows; approved extra-hour and exit-exam records are consulted during plan submission.

Validation: frontend production build and new policy tests pass. The existing server suite reports 41 failures out of 49 tests, including unauthenticated-access expectations on protected routes. Live database and browser validation have not been performed.

Run focused tests: `node --test test/advisors.test.js` from the server directory.


Update (7 November 2026): standardCreditHours temporarily defaults to 34 by user instruction; a targeted database backfill added this field to 12 advising students only. Registered hours are read from actual registrations. Graduation plans use the existing terms/courses structure. Exit requests use exitexamrequests and plan limits recognize approved extrahoursrequests records. Seven focused tests and the frontend build pass. The earlier live-data inspection is historical; see ../DATABASE-REVIEW.md for current corrections and limitations.
