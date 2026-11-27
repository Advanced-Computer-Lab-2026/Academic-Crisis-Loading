import { createContext, useContext, useId, useState } from 'react';
import './tab-hub.css';

// One short "How to use this page" line per sidebar section, per role. The same line shows on
// every page (tab) of the section. Keys are hub keys (hubs.js) or the page id of a single page.
export const SECTION_HELP = {
  advisor: {
    'advisor-scheduling': 'Build your advisees’ schedules and check their timetables and preferences.',
    60: 'Add the bachelor project to an eligible advisee’s Winter or Spring schedule.',
    'advisor-students': 'Find advising students and view their academic history and transcripts.',
    'advisor-requests': 'Submit and track requests, and manage your advisees’ graduation plans.'
  },
  coordinator: {
    122: 'See every student’s workflow status and the requests waiting for action.',
    'student-directory': 'Find any student and open their details, academic history and transcripts.',
    'advising-students': 'View any student’s schedule, build advising schedules, manage normal-student templates and groups, and check the schedule history.',
    60: 'Add the bachelor project to an eligible student’s Winter or Spring schedule.',
    'requests-coord': 'Decide slot-change, removal, exit-exam and extra-hours requests, and review submitted graduation plans.',
    98: 'Search, export, refund or cancel extra-hours financial records.',
    'advisors-coord': 'Add or remove advisors, assign them to students and view advisor requests.'
  },
  administrator: {
    6: 'Find students, view schedules, or check schedule activity history.',
    10: 'Activate or deactivate user accounts.',
    98: 'Search, export, refund or cancel extra-hours financial records.',
    16: 'Manage academic terms, the course catalogue and course offerings.'
  },
  'advising-student': {
    33: 'See your registered courses and total credit hours.',
    schedule: 'View your schedule, request slot changes and set your scheduling preferences.',
    15: 'See your assigned advisor’s name and email.',
    academics: 'View your academic history, transcripts, graduation plan and requests.',
    finance: 'Check your wallet and your extra-hours payments.'
  },
  'normal-student': {
    33: 'See your registered courses and total credit hours.',
    31: 'View your weekly schedule and request or complete group swaps.'
  }
};

// Pages that are tabs of a single-page section share that section's line.
const ALIASES = {
  administrator: { 19: 16, 23: 16, 128: 16, 31: 6, 123: 6 },
  'normal-student': { 34: 31 }
};

// The help line for what is on screen: a hub (by its key) or a single page (by its id). None on Overview.
export function sectionHelpFor(role, hub, active) {
  if (!role || active === 'home') return null;
  const key = hub ? hub.key : String(ALIASES[role]?.[active] ?? active);
  return SECTION_HELP[role]?.[key] ?? null;
}

// The open section's help line, provided by App for the page on screen.
export const SectionHelpContext = createContext(null);
export const useSectionHelp = () => useContext(SectionHelpContext);

// The ⓘ button and its panel (same markup and styles as TabHub's).
export function HelpButton({ text }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!text) return null;
  return <div className="tab-hub-help" onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); event.currentTarget.querySelector('button')?.focus(); } }}>
    <button type="button" className="tab-hub-help-button" aria-label="How to use this page" aria-expanded={open} aria-controls={id} onClick={() => setOpen(v => !v)}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
    </button>
    {open && <div id={id} className="tab-hub-help-panel" role="region" aria-label="How to use this page"><h2>How to use this page</h2><span className="tab-hub-help-text">{text}</span></div>}
  </div>;
}
