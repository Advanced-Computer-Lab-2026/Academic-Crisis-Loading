# Advisor Sprint 2

Open **Advisor > Sprint 2 requests and graduation plans** and load an assigned student ID.

Implemented: mandatory-removal requests with reasons; extra-hours requests, price calculation and pending-only withdrawal; private graduation-plan creation, editing and deletion; validated read-only submission; exit-exam requests; assignment and slot-change notifications. Coordinator views exclude private drafts. Slot-change requests are available on the advising-student dashboard.

Student academic data must be populated by a trusted import or administrator: `standardCreditHours`, `registeredCreditHours`, `graduatingWithinOneYear`, academic standing, completed hours and course history. Restricted pairs use `restrictedCoursePairs` (arrays of course codes). The supplied requirements do not identify the exact restricted pairs, so no pairs are invented. Missing hour data prevents extra-hours requests. Course seasons, prerequisite codes and future term dates must also exist.

Coordinator decision, payment, cancellation and refund actions are outside these Advisor changes. Requests persist statuses for those workflows; approved extra-hour and exit-exam records are consulted during plan submission.

Validation: frontend production build and new policy tests pass. The existing server suite reports 41 failures out of 49 tests, including unauthenticated-access expectations on protected routes. Live database and browser validation have not been performed.

Run focused tests: `node --test test/advisorSprint2.test.js` from the server directory.
