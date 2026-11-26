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
- Log in with GUC email and password (active accounts only, no sign-up)
- Reset password with a one-time password sent by email
- Log out and view own profile
- In-app notifications, mark as read
- Administrator activates/deactivates accounts

**Students (Coordinator / Administrator)**
- List all students with their workflow status
- Search by student ID, name or email
- Filter by type, advisor, major, semester, standing, status and account status
- Open a student's details

**Advisors**
- Coordinator adds/removes advisors by GUC email; advisor is emailed
- Coordinator assigns/reassigns advisors; students see their advisor

**Terms, courses and offerings (Administrator)**
- Create/update academic terms and their dates
- Create, view, update, delete courses; import courses from CSV
- Create, view, update, delete course offerings with lecture, tutorial and lab slots
- Publish/unpublish offerings

**Schedules**
- Coordinator creates standard schedule templates and assigns students to groups
- View weekly schedule, registered courses and slot details
- Download/print processed schedule
- View eligible groups for a whole-schedule swap

**Advising**
- Advisor views, searches and filters advising students
- Academic history and transcript (PDF download)
- Failed/unattended courses as mandatory candidates
- Students submit scheduling preferences
- Wallet balance and transaction history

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

**Requirements**
- [Node.js](https://nodejs.org/) 18+ and npm
- [MongoDB](https://www.mongodb.com/) (local or Atlas connection string)
- Git
- [Postman](https://www.postman.com/) (for testing)
- Optional: SMTP account (emails), Stripe test key, Google/Microsoft OAuth credentials

```bash
git clone <YOUR_REPO_URL>
cd Academic-Crisis-Loading
cd <University-Scheduling-folder-name>

# backend
cd server
npm install

# frontend
cd ../frontend
npm install
```

**Backend `.env`** (inside `server/`, next to `package.json`):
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
RETURN_OTP_IN_RESPONSE=true   # dev only: returns the OTP in the API response for testing
```

**Run**
```bash
# backend (API on http://localhost:4000)
npm start

# frontend (second terminal)
npm run dev
```
Health check: `GET http://localhost:4000/api/health` -> `{ "ok": true }`

---

## API References

Base URL: `http://localhost:4000`

| Method | Route | Description |
|---|---|---|
| POST | `/api/auth/login` | Log in with GUC email and password |
| POST | `/api/auth/forgot-password` | Send OTP to email |
| POST | `/api/auth/reset-password` | Reset password using OTP |
| POST | `/api/auth/logout` | Log out (token required) |
| GET | `/api/auth/profile` | View own profile (token required) |
| GET | `/api/users` | List users |
| PATCH | `/api/users/:id/active` | Activate/deactivate an account |
| GET | `/api/students` | List students |
| GET | `/api/students/:id` | View one student |
| GET | `/api/offerings/:id` | View one course offering |
| GET | `/api/courses/:id` | View one course |
| GET | `/api/terms` | List academic terms |
| POST | `/api/terms` | Create an academic term |
| PATCH | `/api/terms/:id` | Update an academic term |
| GET | `/api/courses` | List catalogue courses |
| POST | `/api/courses` | Create a course |
| PATCH | `/api/courses/:id` | Update a course |
| DELETE | `/api/courses/:id` | Delete a course |
| POST | `/api/courses/import` | Import courses from CSV (form-data `file`) |
| GET | `/api/notifications?userId=` | View notifications |
| PATCH | `/api/notifications/:id/read` | Mark a notification as read |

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