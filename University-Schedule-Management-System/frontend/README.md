# University Schedule Management frontend

This React/Vite app provides stakeholder pages for the existing Express backend. It calls the backend for sign-in, reads, and updates; the backend remains responsible for validation and business rules. Sign in with an existing account and the returned role selects the workspace.

## Run

From this directory:

```sh
npm install
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). Start the backend separately at `http://localhost:4000`. The backend must allow browser requests from the frontend origin (its current CORS setup allows all origins).

To make a production build, run `npm run build`; Vite writes it to `dist/`.

## Dashboard notes

Role names come from the login response. Information is presented in tables and summary cards. Services that the current backend does not expose are shown as unavailable. Schedule and transcript print actions use the browser print dialog when the backend returns data rather than a PDF.
