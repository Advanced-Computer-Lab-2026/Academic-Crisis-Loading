# Advisor Sprint 2 database review

## Follow-up changes — 7 November 2026

The findings below describe the earlier inspection. Following explicit authorization to use 34, a narrowly scoped backfill set standardCreditHours to 34 on 12 advising students whose value was missing or null. No other fields were changed, and no records were removed. Existing values were preserved. The migration reported 12 matched, 12 modified, and zero still missing.

Application changes now read/write graduationplans.terms with grouped courses, catalogue credit hours and term totals; the Advisor API provides editor assignments derived from these terms. Exit-exam requests now use exitexamrequests, and approved exit exams in that collection are recognized at submission. Approved extra-hour decisions from extrahoursrequests are used for term limits. Standard allowance defaults to the user-authorized temporary 34, and registered hours are calculated from registrations.

Exit-exam eligibility now searches placements for the failed course and its unmet prerequisite chain across the next three seasons. Missing metadata or an inconclusive search blocks eligibility rather than granting an exit exam. Exactly one remaining failed course is required. This check does not prove the feasibility of a complete graduation schedule containing unrelated remaining courses; full plan submission retains its own validation.

Seven focused tests pass, including an API test with mocked database operations and checks against the actual plan schema. Frontend production build passes. No live request/plan creation, editing, submission or deletion was performed against MongoDB.

## Earlier read-only inspection

Inspected 7 November 2026. MongoDB was accessed through the native driver using only listCollections, countDocuments and find queries. No app startup, Mongoose models, migrations, seed scripts or mutation endpoints were run against MongoDB. No MongoDB documents, collections, indexes or credentials were changed.

## Configuration changes

Removed the embedded MongoDB connection URI from server/src/config/db.js and stored it in local server/.env, which is ignored and untracked. Added a credential-free .env.example. Startup now requires MONGO_URI and disables automatic Mongoose collection/index creation. Connection failures no longer log raw connection errors. README credentials are placeholders, not the actual credential. Rotation remains outstanding because the instruction prohibits database access changes. Removing the URI from source does not remove previously committed credentials from Git history.

## Observed data

- 12 advising students; 9 assigned to an active advising Advisor.
- None of the 12 has standardCreditHours, registeredCreditHours, graduatingWithinOneYear or nonempty restrictedCoursePairs, which the current implementation expects.
- 82 catalogue courses all have creditHours, offeringSeasons and prerequisite arrays.
- advisorrequests is empty. Existing records are in extrahoursrequests (10), mandatorycourseremovalrequests (10), and exitexamrequests (5).
- graduationplans contains 10 records; the sampled record stores terms rather than the assignments array expected by the code.
- advisingslotchangerequests has 2 records, while the current notification workflow reads/writes slotchanges (empty).
- notifications contains 62 records; their existence alone does not prove the requested triggers work.
- Winter 2026-2027 has already started. The code chooses future term starts, so it selects Winter 2027-2028, Spring 2026-2027 and Summer 2026-2027. Confirm that this is the intended meaning of the next seasons.

## Requirement findings

These are code/data inspection findings, not end-to-end pass claims. No database mutation was performed to exercise the workflows.

| Requirement | Finding |
|---|---|
| 64 mandatory removal | Partially verifiable. Failed-course records exist, but stored requests use a different collection and restricted-pair configuration is absent. |
| 83 extra hours | Blocked against current data. Required student hour fields are missing; existing requests use extrahoursrequests and nested eligibility/cost fields, while the code expects advisorrequests and flat fields. |
| 96 withdraw extra hours | Incompatible with existing requests: the endpoint searches advisorrequests, so it cannot withdraw the existing extrahoursrequests records. Mutation behavior not exercised. |
| 103 create graduation plan | Blocked for realistic validation: standard hour limits are absent. Existing plan structure uses terms instead of assignments. |
| 104 update own draft | Ownership and draft checks exist in code. Existing plan-format compatibility and actual update behavior remain unverified. |
| 105 delete own draft | Ownership and draft checks exist in code. Actual deletion was deliberately not exercised. |
| 106 private draft | Advisor queries use creator/student scope; Coordinator queries exclude drafts. Runtime visibility was not exercised. |
| 107 submit finalized plan | Incompatible with existing sampled plan format and missing term limits. Approved extra-hours/exit-exam records in separate collections are not consulted. |
| 108 exit exam | Incompatible with existing exitexamrequests approvals. Code can treat missing standard hours as inability to repeat, which can incorrectly allow a request. Eligibility needs correction before claiming compliance. |
| 119 notifications | Assignment and slot-change triggers exist in code, but slot-change data is in a different collection. Existing records alone do not verify notification delivery. |

## Validation and next work

The two local Advisor policy tests pass; db.js syntax and git diff whitespace checks pass. Those tests do not contact MongoDB. Full workflow validation requires adapting application reads to the updated schema, resolving the hour-limit source and restricted-pair policy, then testing writes against a separate disposable database or mocks. The inspected database must remain unchanged.

See DATABASE-INSPECTION.json for sanitized counts and field names. It contains no student names, emails, passwords or connection URI.
