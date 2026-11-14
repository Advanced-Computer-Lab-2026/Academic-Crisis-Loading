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

## Extra-hours payment testing

The Advising Student extra-hours page can debit the student's existing wallet or redirect to Stripe Checkout in test mode. To enable the gateway locally, configure the backend environment with a Stripe test secret key (`STRIPE_SECRET_KEY=sk_test_...`) and set `FRONTEND_URL` to the Vite origin (normally `http://localhost:5173`). Never use a live Stripe key for this feature. Card details are entered on Stripe's hosted test checkout page and are not submitted to or stored by this app.

## Dashboard notes

Role names come from the login response. Information is presented in tables and summary cards. Services that the current backend does not expose are shown as unavailable. Schedule and transcript print actions use the browser print dialog when the backend returns data rather than a PDF.

## Administrator course offerings

Creating, editing and deleting are handled for one course offering at a time. The Term-wide actions section publishes or unpublishes all offerings in a selected term, and duplicates all offerings from a selected Winter, Spring or Summer source term into an existing later term. Both operations require confirmation; publication blockers and duplication skips or conflicts are shown for review. Duplicated offerings remain unpublished drafts.
