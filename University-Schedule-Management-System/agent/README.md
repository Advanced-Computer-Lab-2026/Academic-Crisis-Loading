# Schedule Agent

The schedule agent is a small HTTP service that connects the Schedule Builder frontend to the advising API. It builds schedules using available courses and groups, and reports progress and blockers in the frontend.

## Requirements

- Node.js 20.6 or newer
- The backend API and frontend configured for this project
- An API key for the configured LLM when generating schedules. Status-only transitions do not need a model call.

## Start the application

Run each service in its own terminal from the project folder:

1. Start the backend:

   ```sh
   cd server
   npm run dev
   ```

2. Start the agent:

   ```sh
   cd agent
   node --env-file=../server/.env server.mjs
   ```

   The agent listens on port `5174` by default.

3. Start the frontend:

   ```sh
   cd frontend
   npm run dev
   ```

Open the frontend URL printed by Vite, sign in as an advisor or coordinator, and open **Schedule builder**.

## Use the schedule assistant

### Build schedules for multiple students

On the Schedule Builder page:

1. Choose the academic term.
2. Choose which existing schedule status to process, or select **Any status**.
3. Choose the target status: **Draft**, **Ready for review**, or **Processed**.
4. Start the build and follow each student's progress, result, and blockers in the page.
5. Pause to stop workers from starting the next students, or cancel to stop the remaining queue. A student already being processed is allowed to finish.
6. When the batch ends, choose **Accept** to apply the selected target status to successful schedules, or keep the generated schedules as Drafts. Status changes for existing Ready or Processed schedules are deferred until acceptance.

Generated course and group edits are saved in Draft while the batch is running. Keeping changes as drafts does not roll back those edits; it only avoids applying the selected target status and leaves existing schedules that needed only a status transition unchanged.

For each schedule, the agent selects eligible extra courses locally, then asks the configured LLM to propose class groups. A local constraint solver checks capacity, lecture/tutorial/lab pairings, and timetable clashes, and chooses a valid plan. If the model is temporarily unavailable, the agent logs the issue and can fall back to local group selection.

After finding a complete valid plan, it uses a bounded search to improve soft group preferences instead of exploring every possible preference combination. Status-only transitions for schedules already at Ready or Processed may complete without an LLM call.

### Build one student's schedule

Open a student's draft and use the Schedule Assistant shown on the draft page. It uses the configured LLM to suggest courses and groups based on the student's schedule and the instructions entered. The local solver checks the proposed groups before applying them.

### Build schedule templates in batches

On the Schedule Templates page, use **Build schedule templates** outside the create and update forms. Choose an academic year from 2025–2026 through 2029–2030 and Winter, Spring, or Summer, then choose a major, semester, and **All study groups** or one specific group. The assistant includes every published session option linked to each selected group, including alternate tutorial and lab groups. It reports published courses or activities that have no matching group and identifies schedule conflicts before confirmation. Conflict-free templates are saved when confirmed; each conflicted template can be opted into or skipped individually. You can pause, resume, or cancel generation before applying results.

## Configuration

The agent command above loads environment variables from `server/.env`. Do not put keys in this README or commit them to source control.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AGENT_PORT` | `5174` | Port used by the agent HTTP service |
| `API_BASE` | `http://localhost:3000` (or `PORT` if set) | Base URL of the backend API; set this explicitly if the API runs on another port |
| `ALLOWED_ORIGIN` | `http://localhost:5173` | Frontend origin allowed to call the agent |
| `VITE_AGENT_URL` | `http://localhost:5174` | Frontend URL for the agent; set in the frontend environment if `AGENT_PORT` changes |
| `AGENT_MODEL` | `gemini-3.5-flash-lite` | Model used for single-student, bulk, and template schedule generation |
| `AGENT_BASE_URL` | Gemini OpenAI-compatible endpoint | Model API base URL |
| `AGENT_API_KEY` | `GEMINI_API_KEY` | Model API key; `AGENT_API_KEY` takes precedence |
| `AGENT_FALLBACK_MODEL` | none | Optional model to try after a temporary primary-model failure; retired `gemini-2.5-flash` values are redirected to `gemini-3.5-flash-lite` |
| `AGENT_CONCURRENCY` | `2` | Number of student schedules or schedule templates processed concurrently |

If the backend does not use the port in `API_BASE`, set `API_BASE` in `server/.env` to the backend URL, for example `http://localhost:4000`. The backend must also be running and reachable from the agent.

## Troubleshooting

- **“The assistant is not running”**: start or restart the agent using the command above.
- **Student schedule generation asks for a model key**: set `GEMINI_API_KEY` or `AGENT_API_KEY` in `server/.env`, then restart the agent.
- **Template groups have no AI recommendation**: all available published session options are still included; set a model key and restart the agent to add AI recommendations.
- **Connection or authorization errors**: make sure the backend is running, the signed-in user has advisor/coordinator access, and `API_BASE` points to the backend.
- **A group has seats but is blocked**: check its lecture-group pairing and the timetable clash shown in the blocker. Seats alone do not make a group compatible.
- **A job stops updating**: keep the agent running until the job finishes. Job progress is held in agent memory and is lost if the agent restarts.

## Tests

Run the agent regression tests with:

```sh
cd agent
node --test agent.test.mjs
```
