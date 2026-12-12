# Exam scheduling: design

Status: proposal, not implemented. Covers the data model, the exam rule schema, the solver, how the existing schedule agent (LLM) is reused, the API and the UI.

## 1. Principle: the AI proposes, code decides

This follows the existing schedule agent (`agent/agent.mjs`). There the LLM suggests groups, and `findGroupPlan`, `check()` and the backend `/validation` endpoint make every binding decision. Exam scheduling keeps that split, and goes further:

| Job | Done by | Why |
|---|---|---|
| Turn a coordinator's plain-English rules into structured rules | **LLM** (agent) | Language is what LLMs are good at; output is validated against a strict schema before use |
| Place every exam in a date/period and rooms | **Solver** (deterministic code) | A global problem over every registration; an LLM cannot hold it and would produce silent clashes |
| Check hard rules | **Solver + validator** (code) | Must be exact |
| Explain unplaced exams and trade-offs | **LLM** (agent) | Plain-English explanations, same pattern as `EXPLAIN_SYSTEM` |

The feature works fully **without** a model key: rules can be built in a form, and explanations fall back to the solver's own reason strings (as `autoBuild` already does when the model is unavailable).

## 2. Data model

### 2.1 `Term`: add the exam period

```js
examPeriod: {
  start: Date,            // first exam day (Cairo date)
  end: Date,              // last exam day
  makeupStart: Date,      // optional makeup window for students left with a clash
  makeupEnd: Date
}
```

Validate in `termController`: `teachingEnd <= examPeriod.start <= examPeriod.end <= termEnd`.

### 2.2 `ExamRoom` (new, collection `examrooms`)

Rooms today exist only as strings on offering slots. `roomsFromOfferings()` (`studyPlannerCore.js`) already derives them with a `seats` value. Exams need a separate **exam capacity**, because spaced seating fits fewer students than a lecture.

```js
{
  code: 'C7.201',          // uppercase, unique
  building: 'C7',
  seats: 120,              // normal capacity (seeded from offerings)
  examCapacity: 60,        // seats usable in an exam; editable by the administrator
  isActive: true,
  tags: ['lab']            // optional, for rules like "lab exams in lab rooms"
}
```

Seed script: `scripts/seedExamRooms.js` reads `roomsFromOfferings()` and sets `examCapacity = floor(seats * 0.5)` as a starting value.

### 2.3 `ExamRuleSet` (new)

One per term. Holds the structured rules (section 3), plus the plain-English text they came from.

```js
{
  term: ObjectId,
  periods: [{ id: 'P1', start: '09:00', end: '11:00' }, { id: 'P2', start: '12:30', end: '14:30' }, { id: 'P3', start: '15:30', end: '17:30' }],
  examDays: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
  rules: [ /* section 3 */ ],
  sourceText: 'No exams on Thursdays after 15:00. CSEN701 before CSEN702 ...',
  updatedBy: ObjectId
}
```

### 2.4 `ExamTimetable` (new): one version of the generated timetable

```js
{
  term: ObjectId,
  version: 3,
  status: 'draft' | 'published' | 'archived',
  ruleSetSnapshot: { /* copy of the ExamRuleSet used, so a version can always be explained */ },
  seed: 12345,             // the solver is deterministic for a given input + seed
  exams: [{
    course: ObjectId, courseCode: 'CSEN701', courseName: '...',
    date: '2027-01-10', period: 'P1', start: '09:00', end: '11:00',
    rooms: [{ code: 'C7.201', count: 60 }, { code: 'C7.202', count: 34 }],
    studentCount: 94,
    locked: false          // a coordinator pinned it by hand; the solver must not move it
  }],
  unplaced: [{ courseCode, reason }],
  makeups: [{ student: ObjectId, courseCode, date, period, room, reason: 'clash with CSEN702' }],
  metrics: { hardViolations: 0, studentsWithTwoInADay: 12, backToBackPairs: 40, avgCrunch: 3.1, maxCrunch: 8.4, penalty: 1820 },
  generatedBy: ObjectId, publishedBy: ObjectId, publishedAt: Date
}
```

Per-student seat assignment (`ExamSeat`: student, exam, room, seat number) can be added later for the boarding-pass idea. It is not needed for the first version.

### 2.5 Who sits which exam

Use `Registration` with the `visibleRegistrations()` filter (`registeredCoursesService.js`). For advising students, it drops failed courses the advisor has not approved. Only courses with a **published** offering in the term get an exam.

**Watch out:** a `Registration` row has **no term field**. `currentTermCourseIds()` works out "current" from the term in progress *today*, and a row left from an earlier term looks current. An exam timetable is usually generated near the end of a term, or for a term chosen in the UI, so don't rely on "today". Filter registrations against the published offerings of the *selected* term instead: a parameterised version of `currentTermCourseIds(term)`. A cleaner long-term fix is to add `term` to `Registration`, but that touches every feature that reads it.

## 3. Exam rule schema

Every rule has a `kind`, a `hard` flag (hard = must hold; soft = penalised), a `weight` for soft rules, and kind-specific parameters. Validated with Joi in the controller, following the project's style.

```js
{ id: 'r1', kind: 'maxExamsPerDay', hard: true, params: { max: 2 } }
```

### 3.1 Built-in rules (always on, not editable)

| Rule | Hard |
|---|---|
| A student has at most one exam per period | yes |
| Students seated in a room ≤ that room's `examCapacity` | yes |
| Exams only on `examDays`, inside `examPeriod`, in the defined `periods` | yes |
| Locked exams do not move | yes |

### 3.2 Configurable rules

| `kind` | Parameters | Typical | Meaning |
|---|---|---|---|
| `maxExamsPerDay` | `max` | hard, 2 | Per student |
| `minGapBetweenExams` | `periods` | soft | Penalise exams in consecutive periods for the same student |
| `avoidConsecutiveDays` | `maxRun` | soft | Penalise runs of exam days longer than `maxRun` |
| `heavyCoursesApart` | `minCreditHours`, `minDays` | soft | Courses ≥ `minCreditHours` should be ≥ `minDays` apart for shared students |
| `courseBefore` | `first`, `second` | hard/soft | `first` exam strictly before `second` |
| `courseOnDate` / `courseNotOnDate` | `course`, `dates[]` | hard | Pin or block dates |
| `courseInPeriods` | `course` or `group`, `periods[]` | hard/soft | e.g. DMET only in afternoon periods |
| `blockDateTime` | `dates[]`, `periods[]` | hard | e.g. a holiday or a campus event |
| `sameSlot` | `courses[]` | hard | Shared exam for cross-listed courses |
| `cohortSpread` | `major`, `semester`, `minDays` | soft | A cohort's exams spread across the period |
| `roomTag` | `course`, `tag` | hard | e.g. lab exams in rooms tagged `lab` |
| `maxRoomsPerExam` | `max` | soft | Avoid splitting an exam across many rooms |
| `instructorUnavailable` | `instructor`, `dates[]` | hard | Uses `CourseOffering.instructors` |

`group` selectors use the shapes already in `CourseOffering.eligibleGroups`: `{ major: 'CSEN', semester: 5 }`.

### 3.3 Plain English → rules (agent, LLM)

New agent endpoint: `POST /agent/exam-rules/parse` with `{ termId, text }`.

System prompt, in the existing style:

```
You turn a university coordinator's exam scheduling rules into JSON.
Use ONLY these rule kinds and parameter names: <the table above, as JSON>.
Use ONLY course codes, majors and dates from "context". Do not invent rules.
If a sentence cannot be expressed with these kinds, put it in "unsupported" with a short reason.
Reply with ONLY JSON: {"rules":[...],"unsupported":[{"text":"...","why":"..."}]}
```

`context` = the term's course codes, majors, exam period dates, periods and room tags.

After the model replies, **code** validates every rule:

- Joi schema
- course codes exist in the term
- dates fall inside the exam period
- no contradictions, e.g. `courseBefore A,B` and `courseBefore B,A`, or a pin on a blocked date

The UI then shows each rule as a readable sentence for the coordinator to confirm or edit. Nothing is saved until they confirm. Without a model key, the same rules are built with a form.

## 4. Solver

### 4.1 Where it lives

`server/src/services/examSolverCore.js` is a **pure** module with no database access, like `studyPlannerCore.js`, so it can be unit-tested. `examTimetableService.js` loads the input, calls the solver and saves an `ExamTimetable`.

It runs in the backend, not the agent, so generation works without the agent or a model key. At this project's scale (82 courses, tens to thousands of students) it finishes in seconds. If it grows, run it as a job using the same pattern as the agent's job runner: queue, progress polling, cancel.

### 4.2 Input

```js
{
  exams:    [{ id: 'CSEN701', size: 94, creditHours: 4, major: 'CSEN', semester: 7, locked: null | { date, period } }],
  students: Map<studentId, examId[]>,       // from Registration
  slots:    [{ date: '2027-01-10', period: 'P1', index: 0 }],   // examDays x periods, minus blocked ones
  rooms:    [{ code, examCapacity, tags }],
  rules:    [...],                          // built-in + configurable
  seed:     12345
}
```

Precompute a **conflict graph**: an edge between two exams if they share a student. The edge weight is the number of shared students.

### 4.3 Algorithm

**Phase 1: construct (greedy, DSatur-style)**

1. Place locked exams first.
2. Order the rest by "hardest first": fewest feasible slots, then most conflicts, then largest size. This is the same "most constrained first" idea `findGroupPlan` uses.
3. For each exam, try slots in order of lowest added soft penalty. A slot is feasible if:
   - no conflicting exam is already in it
   - every hard rule holds
   - rooms can seat it
4. Room packing: first-fit decreasing over free rooms in that slot. Prefer one room, then the fewest rooms, then the same building.
5. If no slot is feasible, try a **Kempe-chain swap**: move a blocking exam to another feasible slot. This is bounded, the same idea as `findGroupPlan`'s `maxVisited`.
6. If it still fails, mark the exam unplaced, with a reason built from what blocked each slot, e.g. "every slot on 10–14 Jan clashes with CSEN702 (31 shared students) or has no room for 94".

**Phase 2: improve (local search, bounded)**

Simulated annealing over moves that keep every hard rule:

- move one exam to another slot
- swap two exams' slots
- Kempe-chain swap

Objective = sum of `weight × violations` over the soft rules. Stop after N iterations or T seconds (default 20 000 / 10 s, set in `config/examScheduling.js`). Use a seeded random generator so a run with the same input and seed always gives the same result.

**Phase 3: makeups for leftover clashes**

If a hard rule cannot be met for some students (usually advising students retaking a course from another cohort; `Registration.isFailed`), do not block the whole timetable. Give those students a **makeup** in the makeup window and list them in `makeups`, so their advisor sees it in the advising workspace.

### 4.4 Crunch score (per student, 0–10)

Shows how hard each student's exam period is. It is reported in `metrics` and shown to students.

```
raw = 3 × (days with 2+ exams)
    + 2 × (exams in back-to-back periods)
    + 1 × (consecutive exam days beyond the first)
    + 0.5 × (sum of creditHours of exams within 2 days of another exam) / 4
crunch = min(10, raw)
```

The coordinator sees the distribution (average, max, and the students above 7). A student sees their score and where it ranks within their cohort.

### 4.5 Output of `solve()`

```js
{ placements: [{ examId, date, period, rooms: [{ code, count }] }],
  unplaced:   [{ examId, reason }],
  makeups:    [{ studentId, examId, reason }],
  metrics:    { hardViolations, penalty, studentsWithTwoInADay, backToBackPairs, avgCrunch, maxCrunch, perStudent: Map } }
```

`hardViolations` must be 0 before publishing. The publish endpoint re-validates; it never trusts the stored value.

## 5. Agent integration (reusing `agent/`)

| Agent endpoint | Reuses | Does |
|---|---|---|
| `POST /agent/exam-rules/parse` | `makeChat`, `parseJson`, the fallback model | Plain English → rules (3.3) |
| `POST /agent/exam-timetable/explain` | `EXPLAIN_SYSTEM` pattern | Explains `unplaced`, `makeups` and the worst crunch cases in plain English with a fix, e.g. "move CSEN702 to 13 Jan P2: frees 31 students, adds 1 back-to-back" |
| `POST /agent/exam-timetable/what-if` | same | Takes the solver's before/after metrics for a manual move and describes the trade-off |

The agent calls the backend with the user's token through `makeRequest`, as it does now. It never writes placements directly; it only calls backend endpoints that re-validate. The model gets compact summaries (exam codes, counts, reasons), never student identities, which also keeps student data out of the model provider.

The frontend reaches the agent the same way as `ScheduleAssistant.jsx` (`VITE_AGENT_URL`). The existing "The assistant is not running" handling applies.

## 6. Backend API

All under `/api/exam-scheduling`, `protect` plus a role check. Generating, editing and publishing are for coordinators and administrators. Students can only read their own published exams.

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET/PUT | `/terms/:termId/rules` | coordinator, admin | Read or save the `ExamRuleSet` |
| POST | `/terms/:termId/rules/validate` | coordinator, admin | Validate rules without saving (used after LLM parsing) |
| GET/PUT | `/rooms` | admin | List rooms; edit `examCapacity`, tags, active |
| POST | `/terms/:termId/timetables` | coordinator, admin | Generate a new draft version (`{ seed? }`) |
| GET | `/terms/:termId/timetables` | coordinator, admin | List versions with metrics |
| GET | `/timetables/:id` | coordinator, admin | One version, with the per-student crunch distribution |
| PATCH | `/timetables/:id/exams/:courseCode` | coordinator, admin | Manual move or lock; returns new metrics and any violations |
| POST | `/timetables/:id/preview-move` | coordinator, admin | What-if without saving (used by the drag UI) |
| POST | `/timetables/:id/publish` | coordinator, admin | Re-validate, publish, archive the previous published version, notify students |
| GET | `/me` | students | My published exams: date, period, room, crunch score |
| GET | `/timetables/:id/export` | coordinator, admin | CSV, using the existing `utils/csv.js` |

Publishing:

- notifies each affected student with `notifyMany` and a new type `EXAM_TIMETABLE_PUBLISHED`
- on a republish, only students whose exams changed are notified, with the change listed
- adds exams to Google/Outlook through the existing calendar sync (`routes/calendar.js`)

## 7. Frontend

| Page | Who | Content |
|---|---|---|
| `ExamRulesPage.jsx` | coordinator | Text box, then "Parse with AI", then rule cards to confirm or edit; also a form to add rules by hand |
| `ExamTimetablePage.jsx` | coordinator | Calendar grid (days × periods), generate, version list, metrics panel, crunch histogram, unplaced and makeup lists with AI explanations, drag to move with a live what-if, publish |
| `ExamRoomsPage.jsx` | administrator | Room exam capacities and tags |
| `MyExamsPage.jsx` | students | Exam list with countdown, room, crunch score, add to calendar |

Add them to `hubs.js` / `features.js` like the other pages.

## 8. Testing

Pure solver tests in `server/test/examSolver.test.js` (`node --test`, as the project does now):

- **No student has two exams in one period** in any result. This is a property test over random generated inputs.
- Room capacity is never exceeded, and locked exams never move.
- `courseBefore` holds; exams appear only on allowed days and periods.
- The same input and seed always produce the same result.
- An impossible input (too few slots) yields `unplaced` with reasons, not a crash.
- Local search never raises the penalty above the greedy result.

Agent tests in `agent.test.mjs`:

- rule parsing with a mocked `chat`
- rejection of invented course codes and invalid kinds
- the fallback when the model is unavailable

## 9. Delivery order

1. `Term.examPeriod`, `ExamRoom` with its seed script, `ExamRuleSet` with the form UI (no AI).
2. `examSolverCore.js` (greedy only), generate endpoint, timetable page (read-only grid), tests.
3. Local search, crunch score, metrics panel.
4. Publish, student page, notifications, calendar sync.
5. Agent: rule parsing, then explanations, then the what-if drag.
6. Makeups for advising students.

Each step can be shipped and demoed on its own.

## 10. Open questions for the team

- How many periods per day, and how long? (The draft above assumes three 2-hour periods.)
- Is Saturday an exam day? (`campusDays` includes it for classes.)
- Default for `maxExamsPerDay`: is 2 a hard rule at GUC, or is 1 preferred?
- Where do real exam capacities come from? Is 50% of lecture seats a good default?
- Do normal students have `Registration` documents for every course in their standard template? If not, generate those enrolments from `StandardScheduleTemplate` for the solver.
- Should instructors and invigilators be scheduled too, or left out of the first version?
