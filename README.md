# Unify

> A university scheduling and advising platform for the GUC: schedules, advising, course catalogue, offerings, swaps, extra hours and graduation plans in one place.


---

## Motivation

Course scheduling at a large university involves many people and many rules: normal students who follow a standard schedule, advising students who need an individual schedule, advisors who build and review it, coordinators who oversee the process, and administrators who manage terms, courses and offerings. Done manually, this is slow, error-prone and hard to track.

**Unify** centralizes this in one system. Each role gets the tools it needs, scheduling rules (capacity, timetable clashes, prerequisites, credit-hour limits, deadlines) are enforced automatically, and everyone can see where each student's schedule stands.

We built Unify as our university project for the ACL course at the GUC, to practice designing and building a full MERN application for a real-world problem.

---

## Build Status

**Current status:** Sprint 2 submission, in active development.

**Known issues:**
- The `GET /api/users`, `/api/courses`, `/api/terms` and `/api/students` routes have no `protect` middleware, so they are not authenticated yet.
- `POST /api/auth/register` exists in the code although the spec says there is no sign-up.
- JWT falls back to a default secret (`supersecretkey123`) if `JWT_SECRET` is missing. It must always be set in `.env`.
- Notifications are fetched with a `userId` query parameter instead of being taken from the logged-in token.
- Some route files are mounted twice in `app.js` (e.g. `/api/extra-hours-requests`, `/api/graduation-plans`, `/api/health`).
- Password-reset and notification emails need valid SMTP credentials; otherwise they will fail.
- Payments use Stripe **test mode** only.

---

## Code Style

- **Language:** JavaScript (ES modules: `import` / `export`)
- **Variables and functions:** `camelCase` (e.g. `createTerm`, `checkDateOrder`)
- **React components and pages:** `PascalCase` file names (e.g. `AcademicTermsPage.jsx`)
- **Mongoose models:** `PascalCase` (e.g. `Course`, `CourseOffering`)
- **Constants:** `UPPER_SNAKE_CASE` (e.g. `COURSE_TYPES`, `SEASONS`)
- **API routes:** lowercase, kebab-case (e.g. `/api/schedule-swap`, `/api/course-offerings`)
- **Backend structure:** `routes/` -> `controllers/` -> `services/` + `models/`, with `middleware/` for auth and access checks
- **Validation:** Joi schemas in the controllers
- **Comments:** each controller function has a comment with its HTTP method and path, e.g. `// POST /api/terms`

---

## Screenshots

| Screen | Preview |
|---|---|
| Overview | ![Overview](screenshots/overview.png) |
| Profile | ![Profile](screenshots/profile.png) |
| Weekly schedule | ![Schedule](screenshots/schedule.png) |
| Registered courses | ![Registered courses](screenshots/registered-course.png) |
| Transcript | ![Transcript](screenshots/transcript.png) |
| Academic history | ![Academic history](screenshots/academic-history.png) |

---

## Tech / Framework Used

**MERN stack**
- **MongoDB** with **Mongoose** (database and ODM)
- **Express.js** (REST API)
- **React** (frontend)
- **Node.js** (runtime)

**Other libraries**
- `jsonwebtoken` (JWT authentication) and `bcryptjs` (password hashing)
- `joi` (request validation)
- `nodemailer` (OTP and notification emails)
- `multer` and `csv-parse` (CSV course import)
- `morgan`, `cors`, `dotenv`
- **Stripe** (test-mode checkout for extra-hours payments)
- Google Calendar / Microsoft Outlook Calendar via OAuth (calendar sync)
- Postman (API testing)

---

## Features

**Accounts and authentication**
- Log in with GUC email and password (active accounts only)
- Reset password with a one-time password (OTP) sent by email
- Log out and view own profile
- In-app notifications: view, mark one as read, mark all as read
- Administrator activates/deactivates accounts
- Wallet balance and transaction history for students

**Students (Coordinator / Administrator)**
- List all students with their workflow status
- Search by student ID, name or email
- Filter by type, advisor, major, semester, standing, status and account status
- Open a student's details and assign a study group

**Advisors**
- Coordinator adds/removes advisors by GUC email; the advisor is emailed
- Coordinator assigns/reassigns advisors; students see their advisor
- Advisor views, searches and filters their advising students

**Terms, courses and offerings (Administrator)**
- Create/update academic terms and their dates (registration, advising and swap deadlines)
- Create, view, update and delete courses in the catalogue
- Create, view, update and delete course offerings with lecture, tutorial and lab slots
- Publish/unpublish a single offering or all offerings of a term; duplicate offerings to a new term
- View instructors

**Standard schedules and weekly schedule**
- Coordinator creates and updates standard schedule templates by year, term, major, semester and study group
- Students view their weekly schedule, registered courses and course details
- Download the processed schedule
- Calendar sync with Google Calendar and Microsoft Outlook (OAuth)
- Coordinator/Administrator view and export schedule activity

**Group swaps (normal students)**
- View current group, full schedule and the groups the student may swap to
- Submit a swap request choosing one or more desired groups
- Browse open requests from other students that they are eligible to complete (requester identity is hidden)
- Complete a matching request, which swaps both students' groups
- Withdraw own request; view requests submitted and completed
- Swaps are only allowed before the term's swap deadline
- Submit, view and withdraw schedule change requests

**Advising schedules (Advisor / Coordinator)**
- Create a draft schedule for an advising student, save it and continue editing later
- Select mandatory courses (failed/unattended) and view eligible courses
- Add/remove courses, check credit hours, and assign, change or remove lecture/tutorial/lab slots
- Validate the schedule, mark it ready, process it, or reopen it
- Request publishing of an unpublished offering or removal of a mandatory course (coordinator approves/rejects)
- Approve or reject slot-change requests; students submit and withdraw them
- Add the bachelor project to an eligible student's draft
- View the student's scheduling preferences while building the draft
- Advising summaries and the coordinator's pending-work overview

**Extra hours (advisor, coordinator, student)**
- Advisor submits an extra-hours request for an advising student (requested hours, courses, reason); the system checks the policy limits
- Advisor can withdraw a request while it is still pending
- Coordinator lists, searches and filters requests (student, advisor, decision, settlement option/status), views details and approves or rejects them
- Approved requests open for settlement: the student pays per semester from the wallet, by card (Stripe checkout) or defers to the next installment
- Students view approved requests, payment history, receipts and request history
- Coordinator/Administrator view and export the finance records, and refund a paid charge or cancel a deferred one (reversal)

**Graduation plans and exit exams**
- Advisor creates, edits, deletes and submits a graduation plan for a student
- The system checks the plan against the student's remaining courses and credit limits
- Coordinator lists, searches and views submitted plans, then accepts them or rejects them (a rejected plan returns to the advisor as a draft)
- Student views their accepted graduation plan
- Advisor submits an exit-exam request; coordinator approves or rejects it with a note; student views their requests

**Academic records**
- Academic history and transcripts (all years or one year), with PDF download
- Mandatory (failed/unattended) courses and student scheduling preferences

---

## Code Examples

### 1. Login (JWT + active-account check)
```js
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    const isStudent = email.endsWith('@student.guc.edu.eg');
    const isStaff = email.endsWith('@guc.edu.eg');
    if (!isStudent && !isStaff) {
      return res.status(400).json({ message: 'Email must end with @guc.edu.eg or @student.guc.edu.eg' });
    }
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid credentials.' });
    if (user.isActive === false) {
      return res.status(403).json({ message: 'Account deactivated. Login blocked.' });
    }
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid credentials.' });

    const token = jwt.sign({ id: user._id, role: user.role },
      process.env.JWT_SECRET || 'supersecretkey123', { expiresIn: '1d' });
    res.json({ token, user: { id: user._id, name: user.fullName || user.name, email: user.email, role: user.role } });
  } catch (err) { res.status(500).json({ error: err.message }); }
};
```

### 2. Auth middleware
```js
export const protect = (req, res, next) => {
  const authHeader = req.header('Authorization');
  const token = authHeader?.startsWith('Bearer ') ? authHeader.replace('Bearer ', '') : authHeader;
  if (!token) return res.status(401).json({ message: 'No token provided. Access denied.' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET || 'supersecretkey123');
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }
};
```

### 3. Create academic term (validation + duplicate check)
```js
export async function createTerm(req, res, next) {
  try {
    const { value, error } = createSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const orderError = checkDateOrder(value);
    if (orderError) return res.status(400).json({ message: orderError });

    const dup = await Term.findOne({ academicYear: value.academicYear, season: value.season });
    if (dup) return res.status(409).json({ message: 'This term already exists' });

    const term = await Term.create(value);
    res.status(201).json({ term: publicTerm(term) });
  } catch (err) { next(err); }
}
```

### 4. Activate / deactivate a user
```js
export async function setUserActive(req, res, next) {
  try {
    const { value, error } = Joi.object({ isActive: Joi.boolean().required() }).validate(req.body);
    if (error) return res.status(400).json({ message: error.message });

    const filter = userFilter(req.params.id);
    if (!filter) return res.status(400).json({ message: 'Invalid user id' });
    const doc = await User.findOneAndUpdate(filter, { $set: { isActive: value.isActive } }, { new: true });
    if (!doc) return res.status(404).json({ message: 'User not found' });
    res.json({ user: publicUser(doc) });
  } catch (err) { next(err); }
}
```

### 5. Course model
```js
const courseSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true },
  creditHours: { type: Number, required: true, min: 0 },
  courseType: { type: String, enum: ['core', 'elective', 'huma'], required: true },
  faculty: { type: String, required: true },
  majors: { type: [String], default: [] },
  recommendedSemester: { type: Number, required: true, min: 1 },
  offeringSeasons: { type: [String], default: [] },
  prerequisites: { type: [String], default: [] },
  credits: { type: Number, required: true }
}, { timestamps: true, collection: 'courses' });
```

---

## Installation

### 1. Prerequisites
- [Node.js](https://nodejs.org/) 18 or newer (includes npm). Check with `node -v`.
- [MongoDB](https://www.mongodb.com/): either a local MongoDB server running on your machine, or a free [MongoDB Atlas](https://www.mongodb.com/atlas) connection string.
- [Git](https://git-scm.com/)
- [Postman](https://www.postman.com/) (optional, for testing the API)
- Optional services: an SMTP account (emails), a Stripe **test** secret key (card payments), Google / Microsoft OAuth credentials (calendar sync)

### 2. Clone the repository
```bash
git clone https://github.com/<your-username>/<repo-name>.git
cd <repo-name>/<University-Scheduling-folder-name>
```

### 3. Set up the backend
```bash
cd server
npm install
```
Create a file named `.env` inside `server/` (next to `package.json`):
```env
PORT=4000
MONGODB_URI=<your MongoDB connection string>
JWT_SECRET=<a long random secret>
FRONTEND_URL=http://localhost:5173
EMAIL_HOST=<smtp host>
EMAIL_PORT=587
EMAIL_USER=<email user>
EMAIL_PASS=<email password>
EMAIL_FROM=<sender address>
STRIPE_SECRET_KEY=<stripe TEST secret key>
GOOGLE_CLIENT_ID=<optional>
GOOGLE_CLIENT_SECRET=<optional>
MICROSOFT_CLIENT_ID=<optional>
MICROSOFT_CLIENT_SECRET=<optional>
UNIVERSITY_TIMEZONE=Africa/Cairo
RETURN_OTP_IN_RESPONSE=true   # development only: returns the OTP in the API response for testing
```
Start the backend:
```bash
npm start
```
Check it works: open `http://localhost:4000/api/health`. You should see `{ "ok": true }`.

### 4. Set up the frontend
Open a second terminal:
```bash
cd <repo-name>/<University-Scheduling-folder-name>/frontend
npm install
npm run dev
```
Open the link Vite prints (by default `http://localhost:5173`) and log in with a user that exists in your database.

### Troubleshooting
- **`MongoServerError` / cannot connect:** check `MONGODB_URI` and that MongoDB is running.
- **Frontend cannot reach the API:** make sure the backend is running on port 4000 and `FRONTEND_URL` matches the frontend address (CORS).
- **No emails arrive:** the `EMAIL_*` values must be valid, or set `RETURN_OTP_IN_RESPONSE=true` in development to see the OTP in the response.
- **Port already in use:** change `PORT` in `.env`.

---

## API References

Base URL: `http://localhost:4000`. Routes marked **Token** need the header `Authorization: Bearer <token>` (get the token from `POST /api/auth/login`). Some routes are also limited to a role (shown in the last column).

### Authentication
| Method | Route | Description | Access |
|---|---|---|---|
| POST | `/api/auth/login` | Log in with GUC email and password | Public |
| POST | `/api/auth/forgot-password` | Send OTP to email | Public |
| POST | `/api/auth/reset-password` | Reset password using the OTP | Public |
| POST | `/api/auth/logout` | Log out | Token |
| GET | `/api/auth/profile` | View own profile | Token |

### Users, students and advisors
| Method | Route | Description | Access |
|---|---|---|---|
| GET | `/api/users` | List users | - |
| PATCH | `/api/users/:id/active` | Activate/deactivate an account | - |
| GET | `/api/users/:id/academic-history` | Academic history (`/pdf` for PDF) | Token |
| GET / PUT | `/api/users/me/scheduling-preferences` | View / save own scheduling preferences | Token |
| GET | `/api/students` | List students | - |
| GET | `/api/students/:id` | View one student | - |
| PATCH | `/api/students/:id/study-group` | Assign a study group | - |
| POST | `/api/advisors` | Add an advisor by GUC email | Coordinator |
| DELETE | `/api/advisors` | Remove an advisor | Coordinator |
| GET / POST / PATCH | `/api/advisors/assignments` | View / assign / reassign an advisor | Coordinator |
| GET | `/api/advisors/students` | Advisor's advising students | Advisor / Coordinator |
| GET | `/api/advisors/students/search` | Search advising students | Coordinator |

### Terms, courses and offerings
| Method | Route | Description | Access |
|---|---|---|---|
| GET / POST | `/api/terms` | List / create terms | - |
| GET / PATCH | `/api/terms/:id` | View / update a term | - |
| GET / POST | `/api/courses` | List / create courses | - |
| GET / PATCH / DELETE | `/api/courses/:id` | View / update / delete a course | - |
| GET / POST | `/api/offerings` | List / create offerings | Admin |
| GET | `/api/offerings/term/:termId` | Offerings of a term | Admin |
| PATCH | `/api/offerings/:id/publish` | Publish (or `/unpublish`) an offering | Admin |
| PATCH | `/api/offerings/term/:termId/publish` | Publish (or `/unpublish`) all offerings of a term | Admin |
| POST | `/api/offerings/duplicate` | Duplicate offerings to another term | Admin |
| POST / PATCH / DELETE | `/api/offerings/:id/slots` | Add / update (`/:slotId`) / delete slots | Admin |
| GET | `/api/instructors` | List instructors | - |

### Schedules and group swaps
| Method | Route | Description | Access |
|---|---|---|---|
| GET | `/api/schedules/:studentId` | Weekly schedule of a student | Token |
| GET | `/api/schedule/processed` | Processed schedule | Token |
| GET | `/api/registered-courses` | My registered courses (`/:courseId` for one) | Token |
| GET / POST | `/api/schedule-templates` | List / create standard schedule templates | Token |
| PATCH | `/api/schedule-templates/:academicYear/:term/:major/:semester/:studyGroup` | Update a template | Token |
| GET | `/api/schedule-swap/groups` | Groups I can swap to | Token |
| GET | `/api/schedule-swap/my-schedule` | My current group and schedule | Token |
| POST | `/api/schedule-swap/requests` | Submit a swap request (`{ "desiredGroups": ["3","5"] }`) | Token |
| GET | `/api/schedule-swap/requests/open` | Open requests I can complete | Token |
| GET | `/api/schedule-swap/requests/mine` | Requests I submitted / completed | Token |
| POST | `/api/schedule-swap/requests/:id/complete` | Complete someone's request (swap) | Token |
| PATCH | `/api/schedule-swap/requests/:id/withdraw` | Withdraw my request | Token |
| GET / POST | `/api/schedule-changes` | My change requests (`/me`) / create one | Token |
| GET | `/api/schedule-activity` | Schedule activity (`/export` to export) | Coordinator / Admin |

### Advising schedules
Base: `/api/advising-schedules/students/:studentId`

| Method | Route | Description |
|---|---|---|
| POST / GET | `/` | Create / get the draft schedule |
| POST | `/save` | Save the draft |
| GET / POST | `/mandatory-courses` | View / select mandatory courses |
| GET | `/eligible-courses` | Eligible courses |
| POST | `/courses` | Add a course |
| DELETE | `/courses/:courseCode` | Remove a course |
| GET | `/credit-hours` | Credit hour totals |
| GET / PUT / PATCH | `/courses/:courseCode/slots` | View / assign / change slots |
| DELETE | `/courses/:courseCode/slots/:type` | Remove a slot |
| GET | `/validation` | Validate the schedule |
| POST | `/ready` | Mark ready |
| POST | `/process` | Process the schedule |
| POST | `/reopen` | Reopen the schedule |
| GET / PATCH | `/api/advising-slot-changes` | List requests / `/:requestId/decision` to approve or reject |

### Extra hours
| Method | Route | Description | Access |
|---|---|---|---|
| POST | `/api/advisors/students/:studentId/sprint2/requests` | Submit an extra-hours, exit-exam or mandatory-removal request | Advisor |
| POST | `/api/advisors/students/:studentId/sprint2/requests/:id/withdraw` | Withdraw a pending request | Advisor |
| GET | `/api/coordinator/extra-hours-requests` | List/search/filter requests | Coordinator |
| GET | `/api/coordinator/extra-hours-requests/:id` | Request details | Coordinator |
| PATCH | `/api/coordinator/extra-hours-requests/:id/decision` | Approve or reject | Coordinator |
| GET | `/api/extra-hours-requests/me` | My approved requests | Token |
| GET | `/api/extra-hours-requests/me/payment-history` | My payment history | Token |
| POST | `/api/extra-hours-requests/:requestId/pay-wallet` | Pay from the wallet | Token |
| POST | `/api/extra-hours-requests/:requestId/stripe-checkout` | Start a Stripe card payment | Token |
| POST | `/api/extra-hours-requests/:requestId/next-installment` | Defer to the next installment | Token |
| GET | `/api/extra-hours-requests/semester-payments/:paymentId/receipt` | Payment receipt | Token |
| GET | `/api/extra-hours-finance` | Finance records (`/export`, `/:id`) | Coordinator / Admin |
| POST | `/api/extra-hours-finance/:id/reversal` | Refund or cancel a charge | Coordinator / Admin |
| GET | `/api/wallet` | Wallet balance and transactions | Student |

### Graduation plans and exit exams
| Method | Route | Description | Access |
|---|---|---|---|
| POST | `/api/advisors/students/:studentId/sprint2/plans` | Create a graduation plan | Advisor |
| PATCH / DELETE | `/api/advisors/students/:studentId/sprint2/plans/:id` | Edit / delete a plan | Advisor |
| POST | `/api/advisors/students/:studentId/sprint2/plans/:id/submit` | Submit a plan | Advisor |
| GET | `/api/graduation-plans` | Advisor: own plans; coordinator: submitted plans | Token |
| GET | `/api/coordinator/graduation-plans` | List submitted plans (`/search` to search) | Coordinator |
| GET | `/api/coordinator/graduation-plans/:id` | Plan details with exit-exam check | Coordinator |
| PATCH | `/api/coordinator/graduation-plans/:id/decision` | Accept or reject a plan | Coordinator |
| GET | `/api/graduation-plans/mine` | My accepted graduation plan | Student |
| GET | `/api/coordinator/exit-exam-requests` | List/search exit-exam requests | Coordinator |
| PATCH | `/api/coordinator/exit-exam-requests/:id/decision` | Approve or reject | Coordinator |
| GET | `/api/exit-exam-requests/mine` | My exit-exam requests | Student |

### Other
| Method | Route | Description | Access |
|---|---|---|---|
| GET | `/api/notifications` | My notifications | Token |
| PATCH | `/api/notifications/read-all` | Mark all as read | Token |
| PATCH | `/api/notifications/:id/read` | Mark one as read | Token |
| GET | `/api/transcripts` | My transcript (`/years`, `/all`, `/all/pdf` for staff) | Token |
| GET | `/api/coordinator/pending-work` | Coordinator pending-work overview | Coordinator |
| GET | `/api/coordinator/mandatory-course-removal-requests` | List removal requests (`/:id`, `/:id/decision`) | Coordinator |
| GET | `/api/calendar/status` | Calendar sync status (`/connect`, `/outlook/connect`) | Token |
| GET | `/api/health` | Health check | Public |

---

## Tests

All tests were done in **Postman** against `http://localhost:4000`. Screenshots are in `screenshots/tests/`.

| # | Request | Expected | Screenshot |
|---|---|---|---|
| 1 | `GET /api/offerings/6af3a004d745ec5c4553b097` | 200 + offering details | ![](screenshots/tests/get-offering.png) |
| 2 | `GET /api/courses/64c000000000000000000007` | 200 + course details | ![](screenshots/tests/get-course.png) |
| 3 | `POST /api/auth/login` | 200 + token | ![](screenshots/tests/login.png) |
| 4 | `GET /api/terms` | 200 + list of terms | ![](screenshots/tests/get-terms.png) |
| 5 | `GET /api/students/64a00000000000000000000f` | 200 + student details | ![](screenshots/tests/get-student.png) |

---

## Contribute

1. Fork the repository
2. Create a branch: `git checkout -b feature/your-feature`
3. Follow the code style above and add Postman tests for new routes
4. Commit with a clear message and push the branch
5. Open a Pull Request describing what changed and why

Fixes for the issues listed in **Build Status** (especially route authentication) are very welcome.

---

## Credits

- GUC project specification and course materials
- Node.js, Express, Mongoose, React, Joi, Nodemailer and Stripe documentation
- [YouTube tutorial used for help](https://youtu.be/SWT7rR12ZEs)
- [Claude](https://claude.ai) (Anthropic), AI assistant used for help with code and documentation
- GitHub Copilot, AI coding assistant used during development

---

## License

Released under the [MIT License](LICENSE).

Third-party licenses:
- React, Express, Mongoose, Joi, Nodemailer, jsonwebtoken, bcryptjs: MIT
- Stripe (Stripe Node/API libraries): Apache License 2.0
- MongoDB: Server Side Public License (SSPL)
