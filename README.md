# University Schedule Management System

Express/Mongoose backend for the GUC scheduling project. The original user and marketplace listing code provides the coding conventions for the scheduling features.

## Project scope and dependencies

The supplied workbook defines 128 functional requirements across two sprints. The roles are Normal Student, Advising Student, Advisor, Coordinator and Administrator. Sprint 1 establishes accounts, advisor membership and assignment, terms, the course catalogue and offerings, normal-student schedules, academic records and preferences. Sprint 2 builds swaps, advising drafts and approvals, extra-hours settlement, graduation planning, notifications and audit reporting on those foundations. Normal students use processed standard group schedules; advising students follow the draft, review, approval, settlement and processing workflow.

Requirement 11 is a Sprint 1 Coordinator action: add an advisor by GUC email and display the advisor's full name when a valid email is entered. It depends on requirement 1 (login). Requirements 12 (removal), 13 (membership email notifications) and 14 (student assignment) extend this membership feature and are not implemented here.

## Run the backend

From `University-Schedule-Management-System/server`:

```sh
npm ci
```

Copy `.env.example` to `.env`, set `MONGODB_URI` to your intended database, then run:

```sh
npm run dev
```

The default port is 4000. Startup fails if database configuration or connection fails.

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

## Verification

```sh
npm test
```

Tests exercise real HTTP routes, Joi validation, bcrypt login and authorization using isolated User/Session database doubles. They cover name lookup, account preservation, duplicate/concurrent additions, legacy membership fields, email restrictions, credential failures, expiration, inactive accounts, role changes and blocked public account management. They do not connect to MongoDB; live database persistence and concurrency still require integration verification against a test database.