import { Directory, FieldError, Loading, useEnhanced } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import ErrorDialog from './ErrorDialog.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import ProcessedSchedulePage from './ProcessedSchedulePage.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './AdvisingScheduleBuilder.css';
import './advising-slot-change-requests.css';
import './course-catalogues.css';
import { RemovalBasisSelect, removalReasons } from './RemovalEligibility.jsx';
import StudentRemovalRequestsPanel from './StudentRemovalRequestsPanel.jsx';

// Reqs 62, 63, 70-82 (Advisor / Coordinator):
// create a draft schedule for an advising student, pick mandatory and other courses, assign
// lecture / tutorial / lab slots, check validation issues, then mark it ready, process it
// or reopen it. Talks to /api/advising-schedules (see advisingScheduleRoutes.js).

const API = '/api/advising-schedules';
const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];
const TYPES = ['lecture', 'tutorial', 'lab'];
const thisYear = new Date().getFullYear();
const YEARS = Array.from({ length: 6 }, (_, i) => `${thisYear - 2 + i}-${thisYear - 1 + i}`);
const enc = encodeURIComponent;
const cap = (s) => String(s || '').replace(/^./, (c) => c.toUpperCase());
const dateText = (v) => {
  if (!v) return '-';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
};
const initials = (name) =>
  String(name || '?').split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

const ISSUE_LABEL = {
  EMPTY_SCHEDULE: 'Empty schedule',
  MISSING_MANDATORY_COURSE: 'Missing mandatory course',
  UNPUBLISHED_OFFERING: 'Offering not published',
  PREREQUISITE_NOT_MET: 'Prerequisite not met',
  MISSING_SLOT: 'Missing slot',
  CAPACITY_EXCEEDED: 'Over capacity',
  TIMETABLE_CLASH: 'Timetable clash',
  CREDIT_HOURS_EXCEEDED: 'Too many credit hours'
};

// Which stage a stored status belongs to, whatever its exact label ("Processed", "Final Processed", ...).
// Same rule as phaseOf() in scheduleStatus.js.
const phaseOf = (status) => {
  const s = String(status ?? '');
  if (/process/i.test(s)) return 'processed';
  if (/ready/i.test(s)) return 'ready';
  return 'draft';
};

// Student-list filters: ID group ("61-", "64-" ...), major and schedule status.
const statusOf = (s) => String(s?.scheduleStatus || s?.workflowStatus || '').trim();
const prefixOf = (s) => {
  const m = String(s?.studentId || '').match(/^(\d+)-/);
  return m ? `${m[1]}-` : '';
};
const uniqueSorted = (list) =>
  [...new Set(list.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));

const codeKey = (c) => String(c ?? '').replace(/\s+/g, '').toUpperCase();

// Buttons shown next to a mandatory course that has no published offering:
//  - ask the Administrator to publish it, or
//  - (Advisors only) ask the Coordinator to remove it from the mandatory list.
function OfferingRequestActions({ ctx, code, mandatory, requests, draft }) {
  const info = requests?.byCourse?.[codeKey(code)] || {};
  const canRemove = mandatory && requests?.viewerRole === 'advisor';
  const [open, setOpen] = useState(false);
  const [reasonType, setReasonType] = useState('');
  const [attempts, setAttempts] = useState(0); // tries with something required missing
  const basisChosen = removalReasons(requests?.removalEligibility, code, null, draft).some(option => option.value === reasonType && option.eligible);
  const [reason, setReason] = useState(
    `Not offered in ${draft?.term ?? 'this term'} ${draft?.academicYear ?? ''}: no published offering for this mandatory course.`
      .replace(/\s+/g, ' ')
      .trim()
  );
  const send = (path, body, ok) =>
    ctx.run(() => ctx.api('POST', `${API}/students/${ctx.id}/${path}`, body), ok);
  const withdraw = (path, what) => ctx.confirm(
    `Are you sure you want to withdraw your ${what} request for ${code}?`,
    () => send(path, { courseCode: code }, `Your ${what} request for ${code} was withdrawn.`)
  );

  return (
    <div className="asb-help">
      <div className="asb-help-buttons">
        {info.publish ? (
          <>
            <span className="asb-tag is-done">Publish requested</span>
            <button
              type="button"
              className="secondary-button"
              disabled={ctx.busy}
              onClick={() => withdraw('withdraw-publish', 'publish')}
            >
              Withdraw request
            </button>
          </>
        ) : (
          <button
            type="button"
            className="secondary-button"
            disabled={ctx.busy}
            onClick={() => ctx.confirm(`Are you sure you want to ask the Administrator to publish ${code}?`, () =>
              send('request-publish', { courseCode: code }, `Request sent: the Administrator was asked to publish ${code}.`))}
          >
            Ask Administrator to publish
          </button>
        )}
        {canRemove &&
          (info.removal ? (
            <>
              <span className="asb-tag is-done">Removal requested ({info.removal.status})</span>
              <button
                type="button"
                className="secondary-button"
                disabled={ctx.busy}
                onClick={() => withdraw('withdraw-removal', 'removal')}
              >
                Withdraw request
              </button>
            </>
          ) : (
            <button
              type="button"
              className="secondary-button"
              disabled={ctx.busy}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              Ask Coordinator to remove
            </button>
          ))}
      </div>
      {open && canRemove && !info.removal && (
        <div className="asb-help-form">
          <RemovalBasisSelect eligibility={requests?.removalEligibility} courseCode={code} draft={draft} value={reasonType} onChange={setReasonType} disabled={ctx.busy} error={attempts > 0 && !basisChosen ? 'Choose an applicable removal basis.' : undefined} />
          <label>
            Reason for the Coordinator (required)
            <textarea rows={2} value={reason} aria-invalid={attempts > 0 && reason.trim().length < 5 || undefined} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            {attempts > 0 && reason.trim().length < 5 && <FieldError key={attempts}>{reason.trim() ? 'Please enter a reason of at least 5 characters.' : 'This field is required'}</FieldError>}
          </label>
          <div className="asb-help-buttons">
            <button
              type="button"
              className="action-submit"
              disabled={ctx.busy}
              onClick={async () => {
                if (reason.trim().length < 5 || !basisChosen) { setAttempts((count) => count + 1); return; }
                setAttempts(0);
                ctx.confirm(`Are you sure you want to ask the Coordinator to remove ${code} from the mandatory course list?`, async () => {
                  const res = await send(
                    'request-removal',
                    { courseCode: code, reason: reason.trim(), reasonType },
                    `Request sent: the Coordinator was asked to remove ${code}.`
                  );
                  if (res) setOpen(false);
                });
              }}
            >
              Send removal request
            </button>
            <button type="button" className="secondary-button" disabled={ctx.busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

async function call(base, token, viewerId, method, path, body) {
  const sep = path.includes('?') ? '&' : '?';
  const url = `${base.replace(/\/$/, '')}${path}${viewerId ? `${sep}viewerId=${enc(viewerId)}` : ''}`;
  const response = await fetch(url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = Error(data.message || data.error || 'Request failed');
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}

function Notice({ notice, onDismiss }) {
  const enhanced = useEnhanced();
  if (!notice) return null;
  const isError = notice.type === 'error';
  const list = (notice.list || []).filter((x) => x && x !== notice.text);
  if (enhanced) return isError
    ? <ErrorDialog message={notice.text} onClose={onDismiss}>{list.length > 0 && <ul>{list.slice(0, 20).map((item, i) => <li key={i}>{item}</li>)}</ul>}</ErrorDialog>
    : <LoginSuccessToast key={notice.text} topLayer message={[notice.text, ...list.slice(0, 20)].join(' ')} dismissLabel="Dismiss message" onDismiss={onDismiss} />;
  return (
    <div className={`notice asb-toast ${isError ? 'error-notice' : 'success-notice'}`} role={isError ? 'alert' : 'status'}>
      <span className="notice-icon">{isError ? '!' : '✓'}</span>
      <div>
        <b>{notice.text}</b>
        {list.length > 0 && (
          <ul className="result-list">
            {list.slice(0, 20).map((item, i) => <li key={i}>{item}</li>)}
          </ul>
        )}
      </div>
      {onDismiss && (
        <button type="button" className="asb-notice-close" aria-label="Dismiss message" title="Dismiss" onClick={onDismiss}>
          &times;
        </button>
      )}
      <span className="asb-toast-timer" aria-hidden="true" />
    </div>
  );
}

function ConfirmationDialog({ confirmation, onClose, onConfirm }) {
  const enhanced = useEnhanced();
  if (!confirmation) return null;
  if (enhanced) return <AccountStatusConfirmation message={confirmation.message} dismissLabel="Close confirmation" onCancel={onClose} onConfirm={onConfirm} />;
  return (
    <div className="asb-confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="asb-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="asb-confirm-title">
        <button type="button" className="asb-confirm-x" aria-label="Close confirmation" onClick={onClose}>×</button>
        <h2 id="asb-confirm-title">Please confirm</h2>
        <p>{confirmation.message}</p>
        <div className="asb-confirm-actions">
          <button type="button" className="secondary-button" onClick={onClose}>No</button>
          <button type="button" className="action-submit" onClick={onConfirm}>Yes</button>
        </div>
      </section>
    </div>
  );
}

function CreditMeter({ hours }) {
  if (!hours) return null;
  const total = hours.totalAllowedHours || 0;
  const pct = total ? Math.min(100, Math.round((hours.selectedHours / total) * 100)) : 0;
  const over = hours.overLimitBy > 0;
  return (
    <section className="assigned-advisor-card asb-hours" aria-label="Credit hours">
      <div className="advisor-card-title">
        <h3>Credit hours</h3>
        <span className={`assignment-indicator ${over ? '' : 'assigned'}`}>
          {hours.selectedHours} of {total} used
        </span>
      </div>
      <div
        className={`asb-meter ${over ? 'is-over' : ''}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={hours.selectedHours}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
      <dl className="asb-hours-list">
        <div><dt>Allowed</dt><dd>{hours.allowedHours}</dd></div>
        <div><dt>Extra approved</dt><dd>{hours.extraHoursApproved}</dd></div>
        <div><dt>Selected</dt><dd>{hours.selectedHours}</dd></div>
        <div><dt>Mandatory</dt><dd>{hours.mandatoryHours}</dd></div>
        <div><dt>Remaining</dt><dd>{hours.remainingHours}</dd></div>
      </dl>
      {over && <p className="asb-warn">{hours.overLimitBy} hour(s) over the allowed limit.</p>}
      {hours.probation && <p className="muted">Probation: extra hours cannot be added.</p>}
      {!over && hours.mandatoryConsumesAllHours && !hours.probation && (
        <p className="muted">Mandatory courses use all allowed hours. Other courses need approved extra hours.</p>
      )}
    </section>
  );
}

function prefLines(p) {
  if (!p) return [];
  const day = (x) => `${x.day}${x.priority ? ` (priority ${x.priority})` : ''}`;
  const range = (x) => `${x.day} ${x.start}-${x.end}${x.priority ? ` (priority ${x.priority})` : ''}`;
  const group = (x) => `${x.group}${x.courseCode ? ` for ${x.courseCode}` : ''}${x.priority ? ` (priority ${x.priority})` : ''}`;
  return [
    ['Preferred days', (p.preferredDays || []).map(day)],
    ['Avoided days', (p.avoidedDays || []).map(day)],
    ['Desired days off', (p.desiredDaysOff || []).map(day)],
    ['Preferred times', (p.preferredTimeRanges || []).map(range)],
    ['Avoided times', (p.avoidedTimeRanges || []).map(range)],
    ['Preferred groups', (p.preferredGroups || []).map(group)],
    ['Note', p.note ? [p.note] : []]
  ].filter(([, items]) => items.length);
}

function PreferencesPanel({ preferences, hasSubmitted }) {
  const lines = prefLines(preferences);
  return (
    <details className="assigned-advisor-card asb-prefs" open>
      <summary>
        <b>Scheduling preferences</b>
        <span className="asb-summary-end">
          <span className="assignment-indicator">{hasSubmitted ? 'Submitted' : 'None submitted'}</span>
          <span className="asb-chevron" aria-hidden="true" />
        </span>
      </summary>
      {!hasSubmitted || !lines.length ? (
        <p className="muted">
          This student has not submitted preferences. You can still build the schedule.
        </p>
      ) : (
        <>
          <p className="muted">
            Last update {dateText(preferences.updatedAt || preferences.submittedAt)}. Preferences are used when
            feasible and never override academic or scheduling rules.
          </p>
          <dl className="asb-pref-list">
            {lines.map(([label, items]) => (
              <div key={label}><dt>{label}</dt><dd>{items.join('; ')}</dd></div>
            ))}
          </dl>
        </>
      )}
    </details>
  );
}

// ---------- Slot picker (req 75, 76, 77, 78) ----------
function SlotPicker({ ctx, code, tick, readOnly = false }) {
  const [slots, setSlots] = useState(null);
  const [error, setError] = useState('');
  const { api, id } = ctx;
  const base = `${API}/students/${id}/courses/${enc(code)}/slots`;

  useEffect(() => {
    let off = false;
    setSlots(null);
    setError('');
    api('GET', `${base}${readOnly ? '?preview=true' : ''}`)
      .then((d) => !off && setSlots(d))
      .catch((e) => !off && setError(e.message));
    return () => { off = true; };
  }, [api, base, readOnly, tick]);

  if (error) return <p className="asb-warn">{error}</p>;
  if (!slots) return <p className="muted">Loading slots...</p>;

  const types = TYPES.filter((t) => slots.requiredTypes.includes(t) || slots.groups[t].length);
  const body = (t, n) => ({ [`${t}Group`]: n });
  const details = (group) => (
    <>
      <b>Group {group.groupNumber}</b>
      <span className="asb-meetings">
        {group.meetings.map((meeting) => (
          <span key={meeting.slotId}>{meeting.day} {meeting.startTime}-{meeting.endTime}, room {meeting.room}</span>
        ))}
      </span>
      <span className="asb-capacity">
        {group.full ? 'Full' : `${group.remainingCapacity} seat${group.remainingCapacity === 1 ? '' : 's'} left`}
      </span>
      {group.clashes.length > 0 && !group.assigned && (
        <span className="asb-clash">Overlaps {group.clashes.length} assigned slot{group.clashes.length === 1 ? '' : 's'}</span>
      )}
    </>
  );

  return (
    <div className="asb-slots">
      {types.map((t) => {
        const assigned = slots.assigned[t];
        const groups = slots.groups[t];
        return (
          <fieldset key={t} className="asb-type">
            <legend>
              {cap(t)}
              <span className={`asb-tag ${assigned == null ? 'is-missing' : ''}`}>
                {assigned == null ? 'Not assigned' : `Group ${assigned}`}
              </span>
            </legend>
            {groups.length === 0 && <p className="muted">No {t} groups are published for this course.</p>}
            <div className="asb-groups">
              {groups.map((g) => readOnly ? (
                <div
                  key={g.groupNumber}
                  className={`asb-group-preview ${g.clashes.length ? 'has-clash' : ''}`}
                  role="group"
                  aria-label={`Group ${g.groupNumber}${g.full ? ', full' : `, ${g.remainingCapacity} seats left`}`}
                  title={g.clashes.join('\n')}
                >
                  {details(g)}
                </div>
              ) : (
                <button
                  key={g.groupNumber}
                  type="button"
                  className={`asb-group ${g.assigned ? 'is-assigned' : ''} ${g.clashes.length ? 'has-clash' : ''}`}
                  aria-pressed={g.assigned}
                  title={g.clashes.join('\n')}
                  disabled={!ctx.editable || ctx.busy || g.assigned || (g.full && !g.assigned)}
                  onClick={() => ctx.confirm(`Are you sure you want to ${assigned == null ? 'assign' : 'change'} the ${t} slot to group ${g.groupNumber}?`, () =>
                    ctx.run(
                      () => api(assigned == null ? 'PUT' : 'PATCH', base, body(t, g.groupNumber)),
                      `${cap(t)} group ${g.groupNumber} ${assigned == null ? 'assigned' : 'changed'}.`
                    ))}
                >
                  {details(g)}
                </button>
              ))}
            </div>
            {assigned != null && ctx.editable && !readOnly && (
              <button
                type="button"
                className="secondary-button asb-small"
                disabled={ctx.busy}
                onClick={() => ctx.confirm(`Are you sure you want to remove the ${t} slot?`, () =>
                  ctx.run(() => api('DELETE', `${base}/${t}`), `${cap(t)} slot removed.`))}
              >
                Remove {t} slot
              </button>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}

function EligibleCoursePreview({ ctx, course, tick, onAdd, onClose }) {
  return (
    <div className="asb-preview-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="asb-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="asb-preview-title"
      >
        <button type="button" className="asb-preview-close" aria-label="Close slot preview" onClick={onClose}>×</button>
        <div className="asb-preview-heading">
          <div className="asb-preview-kicker">ELIGIBLE COURSE</div>
          <h2 id="asb-preview-title">{course.code} · {course.name}</h2>
          <p>These slots are view-only. Add the course before assigning a group.</p>
        </div>
        <div className="asb-chips">
          <span className="asb-tag">{course.creditHours} h</span>
          <span className="asb-tag">{cap(course.courseType)}</span>
        </div>
        <SlotPicker ctx={ctx} code={course.code} tick={tick} readOnly />
        <div className="asb-preview-actions">
          {ctx.editable && (
            <button type="button" className="action-submit" disabled={ctx.busy} onClick={onAdd}>
              Add
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

// ---------- Tab: courses in the draft ----------
function CoursesTab({ ctx, draft, tick }) {
  const [open, setOpen] = useState(null);
  if (!draft.courses.length) {
    return (
      <div className="workflow-state">
        No courses yet. Start with the mandatory courses in the Add courses tab.
      </div>
    );
  }
  return (
    <ul className="asb-course-list">
      {draft.courses.map((c) => (
        <li key={c.courseId} className="asb-course">
          <div className="asb-course-head">
            <div>
              <b>{c.courseCode}</b> {c.courseName}
              <div className="asb-chips">
                <span className="asb-tag">{c.creditHours} h</span>
                {c.isMandatory && <span className="asb-tag is-mandatory">Mandatory</span>}
                {c.requiredTypes.map((t) => (
                  <span key={t} className={`asb-tag ${c.groups[t] == null ? 'is-missing' : ''}`}>
                    {cap(t)}: {c.groups[t] == null ? 'not assigned' : `group ${c.groups[t]}`}
                  </span>
                ))}
              </div>
            </div>
            <div className="asb-course-actions">
              <button
                type="button"
                className="quiet-button"
                aria-expanded={open === c.courseCode}
                onClick={() => setOpen(open === c.courseCode ? null : c.courseCode)}
              >
                {open === c.courseCode ? 'Hide slots' : ctx.editable ? 'Choose slots' : 'View slots'}
              </button>
              {ctx.editable && !c.isMandatory && (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={ctx.busy}
                  onClick={() => ctx.confirm(`Are you sure you want to remove ${c.courseCode} from this schedule?`, () =>
                    ctx.run(
                      () => ctx.api('DELETE', `${API}/students/${ctx.id}/courses/${enc(c.courseCode)}`),
                      `${c.courseCode} removed.`
                    ))}
                >
                  Remove
                </button>
              )}
            </div>
          </div>
          {open === c.courseCode && <SlotPicker ctx={ctx} code={c.courseCode} tick={tick} />}
        </li>
      ))}
    </ul>
  );
}

// ---------- Tab: add courses (req 63, 70, 71) ----------
function AddCoursesTab({ ctx, tick, draft }) {
  const { api, id } = ctx;
  const [mandatory, setMandatory] = useState(null);
  const [requests, setRequests] = useState(null);
  const [eligible, setEligible] = useState(null);
  const [checked, setChecked] = useState([]);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [previewCourse, setPreviewCourse] = useState(null);

  useEffect(() => {
    let off = false;
    setError('');
    Promise.all([
      api('GET', `${API}/students/${id}/mandatory-courses`),
      api('GET', `${API}/students/${id}/eligible-courses${search ? `?q=${enc(search)}` : ''}`)
    ])
      .then(([m, e]) => {
        if (off) return;
        setMandatory(m.mandatoryCourses);
        setRequests({ ...m.requests, removalEligibility: m.removalEligibility });
        setEligible(e);
        setChecked([]);
      })
      .catch((e) => !off && setError(e.message));
    return () => { off = true; };
  }, [api, id, tick, search]);

  if (error) return <p className="asb-warn">{error}</p>;
  if (!mandatory || !eligible) return <p className="muted">Loading courses...</p>;

  const selectable = mandatory.filter((m) => !m.selected && m.offeredInTerm);
  const toggle = (code) =>
    setChecked((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]));
  const addCourse = (course) => ctx.confirm(`Are you sure you want to add ${course.code} to this schedule?`, async () => {
    const result = await ctx.run(
      () => api('POST', `${API}/students/${id}/courses`, { courseCode: course.code }),
      `${course.code} added.`
    );
    if (result) setPreviewCourse(null);
  });

  return (
    <div className="asb-add">
      <section className="assigned-advisor-card">
        <div className="advisor-card-title">
          <h3>Mandatory courses</h3>
          <span className="assignment-indicator">{mandatory.length}</span>
        </div>

        {mandatory.length === 0 ? (
          <p className="muted">This student has no mandatory courses.</p>
        ) : (
          <ul className="asb-pick-list">
            {mandatory.map((m) => (
              <li key={m.courseId}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!ctx.editable || m.selected || !m.offeredInTerm}
                    checked={m.selected || checked.includes(m.code)}
                    onChange={() => toggle(m.code)}
                  />
                  <span><b>{m.code}</b> {m.name}</span>
                </label>
                <span className="asb-tag">{m.creditHours} h</span>
                <span className="asb-tag">{cap(m.reason)}</span>
                {m.selected && <span className="asb-tag is-done">Selected</span>}
                {!m.selected && !m.offeredInTerm && <span className="asb-tag is-missing">Not offered this term</span>}
                {!m.selected && !m.offeredInTerm && (
                  <OfferingRequestActions ctx={ctx} code={m.code} mandatory requests={requests} draft={draft} />
                )}
              </li>
            ))}
          </ul>
        )}
        {ctx.editable && selectable.length > 0 && (
          <div className="asb-row">
            <button
              type="button"
              className="action-submit"
              disabled={ctx.busy || !checked.length}
              onClick={() => ctx.confirm(`Are you sure you want to select ${checked.length} mandatory course${checked.length === 1 ? '' : 's'}?`, () =>
                ctx.run(
                  () => api('POST', `${API}/students/${id}/mandatory-courses`, { courseCodes: checked }),
                  'Mandatory courses selected.'
                ))}
            >
              Select checked ({checked.length})
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={ctx.busy}
              onClick={() => ctx.confirm('Are you sure you want to select all mandatory courses?', () =>
                ctx.run(
                  () => api('POST', `${API}/students/${id}/mandatory-courses`, { all: true }),
                  'All mandatory courses selected.'
                ))}
            >
              Select all mandatory
            </button>
          </div>
        )}
      </section>

      <section className="assigned-advisor-card">
        <div className="advisor-card-title">
          <h3>Other eligible courses</h3>
          <span className="assignment-indicator">{eligible.count}</span>
        </div>

        {eligible.unselectedMandatory.length > 0 && (
          <p className="asb-warn">
            Select the mandatory courses first: {eligible.unselectedMandatory.join(', ')}.
          </p>
        )}
        <SearchBar value={query} onChange={value => { setQuery(value); setSearch(value.trim()); }} ariaLabel="Search eligible courses" placeholder="Search by course code or name" />
        {eligible.publishedOfferingCount === 0 && (
          <p className="asb-warn">
            No course offerings are published for {eligible.term} {eligible.academicYear}, so nothing can be
            added. Publish the offerings for this term, or create the schedule for a term that has published
            offerings.
          </p>
        )}
        {eligible.courses.length === 0 ? (
          <p className="muted">No eligible courses match.</p>
        ) : (
          <ul className="asb-pick-list">
            {eligible.courses.map((c) => (
              <li key={c.id}>
                <span><b>{c.code}</b> {c.name}</span>
                <span className="asb-tag">{c.creditHours} h</span>
                <span className="asb-tag">{cap(c.courseType)}</span>
                <button
                  type="button"
                  className="quiet-button"
                  onClick={() => setPreviewCourse(c)}
                >
                  Show slots
                </button>
                {ctx.editable && (
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={ctx.busy}
                    onClick={() => addCourse(c)}
                  >
                    Add
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {eligible.notEligible.length > 0 && (
          <details className="asb-why">
            <summary>
              <b>Why are other courses not listed?</b>
              <span className="asb-summary-end">
                <span className="assignment-indicator">{eligible.notEligible.length}</span>
                <span className="asb-chevron" aria-hidden="true" />
              </span>
            </summary>
            <ul className="asb-why-list">
              {eligible.notEligible.map((c) => (
                <li key={c.code}>
                  <b>{c.code}</b> {c.name}
                  <span className="muted">Not eligible: {c.reasons.join('; ')}.</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      {previewCourse && (
        <EligibleCoursePreview
          ctx={ctx}
          course={previewCourse}
          tick={tick}
          onClose={() => setPreviewCourse(null)}
          onAdd={() => addCourse(previewCourse)}
        />
      )}
    </div>
  );
}

// ---------- Tab: validation and status (req 79, 80, 81, 82) ----------
function ReviewTab({ ctx, draft, tick }) {
  const { api, id } = ctx;
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [attempts, setAttempts] = useState(0); // tries without the required reason

  useEffect(() => {
    let off = false;
    setError('');
    api('GET', `${API}/students/${id}/validation`)
      .then((d) => !off && setResult(d))
      .catch((e) => !off && setError(e.message));
    return () => { off = true; };
  }, [api, id, tick]);

  const post = (path, body, ok) => ctx.run(() => api('POST', `${API}/students/${id}/${path}`, body), ok);
  const status = draft.status;

  return (
    <div className="asb-review">
      <section className="assigned-advisor-card">
        <div className="advisor-card-title">
          <h3>Validation</h3>
          {result && (
            <span className={`assignment-indicator ${result.valid ? 'assigned' : ''}`}>
              {result.valid ? 'No blocking issues' : `${result.issueCount} issue${result.issueCount === 1 ? '' : 's'}`}
            </span>
          )}
        </div>
        {error && <p className="asb-warn">{error}</p>}
        {!result && !error && <p className="muted">Checking schedule...</p>}
        {result && result.issues.length === 0 && (
          <p className="muted">Every required course and slot is assigned, with no clashes or capacity problems.</p>
        )}
        {result && result.issues.length > 0 && (
          <ul className="asb-issues">
            {result.issues.map((issue, i) => (
              <li key={i} className="asb-issue">
                <div className="asb-issue-head">
                  <span className="asb-tag is-missing">{ISSUE_LABEL[issue.code] || issue.code}</span>
                  {issue.courseCode && <span className="asb-code">{issue.courseCode}</span>}
                </div>
                <div className="asb-issue-body">
                  <p className="asb-issue-msg">{issue.message}</p>
                  {issue.hint && <p className="asb-issue-hint">{issue.hint}</p>}
                </div>
                {issue.code === 'UNPUBLISHED_OFFERING' && issue.courseCode && (
                  <OfferingRequestActions
                    ctx={ctx}
                    code={issue.courseCode}
                    mandatory={!!issue.mandatory}
                    requests={result.requests}
                    draft={draft}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="assigned-advisor-card">
        <div className="advisor-card-title">
          <h3>Schedule status</h3>
          <span className="status-chip">{status}</span>
        </div>
        {draft.reopenReason && phaseOf(status) === 'draft' && (
          <p className="muted">Reopened: {draft.reopenReason}</p>
        )}
        {phaseOf(status) === 'draft' && (
          <div className="asb-row">
            <button type="button" className="action-submit" disabled={ctx.busy}
              onClick={() => ctx.confirm('Are you sure you want to mark this schedule Ready for Student Review?', () => post('ready', undefined, 'Schedule marked Ready for Student Review.'))}>
              Mark ready for student review
            </button>
            <button type="button" className="secondary-button" disabled={ctx.busy}
              onClick={() => ctx.confirm('Are you sure you want to process this schedule?', () => post('process', undefined, 'Schedule processed.'))}>
              Process schedule
            </button>
          </div>
        )}
        {phaseOf(status) === 'ready' && (
          <div className="asb-row">
            <button type="button" className="action-submit" disabled={ctx.busy}
              onClick={() => ctx.confirm('Are you sure you want to process this schedule?', () => post('process', undefined, 'Schedule processed.'))}>
              Process schedule
            </button>
          </div>
        )}
        {phaseOf(status) === 'processed' && (
          <>
            <p className="muted">
              Processed {dateText(draft.processedAt)}. The student can view and download it. Reopening returns it to
              Draft and hides it from the student.
            </p>
            <label className="form-field">
              <span>Reason for reopening</span>
              <textarea
                rows={3}
                value={reason}
                aria-invalid={attempts > 0 && reason.trim().length < 3 || undefined}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Why does this schedule need to change?"
              />
              {attempts > 0 && reason.trim().length < 3 && <FieldError key={attempts}>{reason.trim() ? 'Please enter a reason of at least 3 characters.' : 'This field is required'}</FieldError>}
            </label>
            <div className="asb-row">
              <button
                type="button"
                className="action-submit"
                disabled={ctx.busy}
                onClick={() => reason.trim().length < 3 ? setAttempts((count) => count + 1) : ctx.confirm('Are you sure you want to reopen this schedule as a draft?', async () => {
                  const res = await post('reopen', { reason: reason.trim() }, 'Schedule reopened as a draft.');
                  if (res) setReason('');
                })}
              >
                Reopen schedule
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// Wraps a collapsible panel we do not control and opens it once, as soon as it renders.
// The person can still collapse it afterwards (it only ever opens a closed panel once).
function OpenByDefault({ children }) {
  const ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    let done = false;
    const openIt = () => {
      if (done) return;
      const details = root.querySelector('details:not([open])');
      if (details) { details.open = true; done = true; return; }
      const toggle = root.querySelector('[aria-expanded="false"]');
      if (toggle) { toggle.click(); done = true; }
    };
    openIt();
    const observer = new MutationObserver(openIt);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className="asb-pair-item">{children}</div>;
}

// Lays out two collapsible cards side by side and keeps them in step: opening or closing
// one with its arrow opens or closes the other. Works with <details> cards and with
// button cards that use aria-expanded.
function PairedPanels({ children }) {
  const ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    let syncing = false;
    const getToggle = (item) => {
      const details = item.querySelector('details');
      if (details) return { el: details, isDetails: true };
      const button = item.querySelector('[aria-expanded]');
      return button ? { el: button, isDetails: false } : null;
    };
    const isOpen = (t) => (t.isDetails ? t.el.open : t.el.getAttribute('aria-expanded') === 'true');
    const setOpen = (t, value) => {
      if (isOpen(t) === value) return;
      if (t.isDetails) { t.el.open = value; return; }
      syncing = true;
      t.el.click();
      syncing = false;
    };
    const onClick = (e) => {
      if (syncing) return;
      const items = [...root.children];
      const source = items.find((item) => item.contains(e.target));
      const t = source && getToggle(source);
      if (!t) return;
      const header = t.isDetails ? t.el.querySelector(':scope > summary') : t.el;
      if (!header?.contains(e.target)) return;
      // read the new state after the click has been handled
      window.setTimeout(() => {
        const open = isOpen(t);
        items.forEach((item) => {
          if (item === source) return;
          const other = getToggle(item);
          if (other) setOpen(other, open);
        });
      }, 0);
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  }, []);
  return <div ref={ref} className="asb-pair">{children}</div>;
}

// Inline so global select rules (fixed width, ellipsis) cannot cut the term text short.
const TERM_SELECT_SIZE = { width: 280, minWidth: 280, maxWidth: '100%', textOverflow: 'clip' };
const COMPACT_TERM_SELECT_SIZE = { width: '100%', minWidth: 0, maxWidth: '100%', textOverflow: 'clip' };

// ---------- Student list row ----------
// One row of the student list: who they are (ID, major, status) plus a term picker that opens
// the student straight on the chosen term.
function TermPicker({ s, terms, onOpen, compact = false }) {
  return (
          <select
            aria-label={`Open a term for ${s.fullName}`}
            style={compact ? COMPACT_TERM_SELECT_SIZE : TERM_SELECT_SIZE}
            value=""
            disabled={!terms}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) return;
              if (v === '__new__') { onOpen(s, undefined, terms.length > 0); return; }
              const [academicYear, term] = v.split('|');
              onOpen(s, { academicYear, term });
            }}
          >
            <option value="" disabled>{terms ? 'Choose a term...' : 'Loading terms...'}</option>
            {(terms || []).map((d) => (
              <option key={d.id} value={`${d.academicYear}|${d.term}`}>
                {d.term} {d.academicYear} ({d.status})
              </option>
            ))}
            {terms && <option value="__new__">{terms.length ? 'New schedule for another term...' : 'Create first schedule...'}</option>}
          </select>
  );
}

// Row of the enhanced list: opens the student, or one of their terms.
function EnhancedStudentRow({ s, terms, loadTerms, onOpen }) {
  useEffect(() => { loadTerms(s); }, [s, loadTerms]);
  return <TermPicker s={s} terms={terms} onOpen={onOpen} compact />;
}

function StudentRow({ s, terms, loadTerms, onOpen }) {
  useEffect(() => { loadTerms(s); }, [s, loadTerms]);
  const status = statusOf(s);
  const phase = status ? phaseOf(status) : 'none';
  return (
    <div className="asb-srow">
      <button type="button" className="asb-srow-main" onClick={() => onOpen(s)}>
        <span className="student-avatar">{initials(s.fullName)}</span>
        <span className="asb-srow-info">
          <b>{s.fullName}</b>
          <span className="asb-student-meta">
            <span>{s.studentId || s.studentEmail || '-'}</span>
            <span>{s.major || 'Undeclared'}</span>
          </span>
        </span>
      </button>
      <div className="asb-srow-side">
        <span className={`asb-status is-${phase}`}>{status || 'No schedule'}</span>
        <label className="form-field asb-srow-term">
          <TermPicker s={s} terms={terms} onOpen={onOpen} />
        </label>
      </div>
    </div>
  );
}

// ---------- Page ----------
export default function AdvisingScheduleBuilderPage({ base, token, user, onOpenRemovalRequest, initialStudent = null, onBack = null }) {
  const enhanced = useEnhanced();
  const viewerId = user?.id || user?._id || '';
  const api = useMemo(
    () => (method, path, body) => call(base, token, viewerId, method, path, body),
    [base, token, viewerId]
  );

  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [fPrefix, setFPrefix] = useState('');
  const [fMajor, setFMajor] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [student, setStudent] = useState(null);
  const [draft, setDraft] = useState(null);
  const [drafts, setDrafts] = useState([]);
  const [termCache, setTermCache] = useState({}); // student id -> that student's schedules, for the list's term pickers
  const termRequested = useRef(new Set());
  const [prefs, setPrefs] = useState({ preferences: null, hasSubmitted: false });
  const [noDraft, setNoDraft] = useState(false);
  const [creating, setCreating] = useState(false); // creating a schedule for another term
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [tab, setTab] = useState('courses');
  const [tick, setTick] = useState(0);
  const [newYear, setNewYear] = useState('');
  const [newTerm, setNewTerm] = useState('');

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const askConfirmation = (message, action) => setConfirmation({ message, action });

  // Loads the student list. quiet = refresh in the background (no spinner, no error banner).
  const loadStudents = useCallback(async (quiet = false) => {
    if (!quiet) setListLoading(true);
    try {
      const d = await api('GET', '/api/advisors/students');
      setStudents(d.students || []);
      setListError('');
    } catch (e) {
      if (!quiet) setListError(e.message);
    } finally {
      if (!quiet) setListLoading(false);
    }
  }, [api]);

  useEffect(() => { loadStudents(); }, [loadStudents]);
  useEffect(() => { if (initialStudent) openStudent(initialStudent); }, [initialStudent?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Loads a student's schedules once so the row's term picker can offer them.
  const loadTerms = useCallback(async (s) => {
    if (termRequested.current.has(s.id)) return;
    termRequested.current.add(s.id);
    try {
      const list = await api('GET', `${API}/students/${enc(s.id)}/drafts`);
      setTermCache((c) => ({ ...c, [s.id]: list.drafts || [] }));
    } catch {
      setTermCache((c) => ({ ...c, [s.id]: [] }));
    }
  }, [api]);

  const prefixOptions = useMemo(() => uniqueSorted(students.map(prefixOf)), [students]);
  const majorOptions = useMemo(() => uniqueSorted(students.map((s) => String(s.major || '').trim())), [students]);
  const statusOptions = useMemo(() => uniqueSorted(students.map(statusOf)), [students]);
  const hasNoStatus = useMemo(() => students.some((s) => !statusOf(s)), [students]);
  const filtersActive = Boolean(fPrefix || fMajor || fStatus);

  const filtered = students.filter((s) => {
    if (fPrefix && prefixOf(s) !== fPrefix) return false;
    if (fMajor && String(s.major || '').trim() !== fMajor) return false;
    if (fStatus === '__none__' && statusOf(s)) return false;
    if (fStatus && fStatus !== '__none__' && statusOf(s) !== fStatus) return false;
    const q = search.trim().toLowerCase();
    // The search box also understands majors and statuses, e.g. "csen", "draft", "61-".
    return !q || [s.fullName, s.studentId, s.studentEmail, s.major, statusOf(s)].some((v) => String(v || '').toLowerCase().includes(q));
  });

  // Runs a request, shows its outcome, and refreshes every panel that depends on the draft.
  const run = useCallback(async (fn, success) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fn();
      if (res?.draft) setDraft(res.draft);
      setTick((t) => t + 1);
      loadStudents(true);
      if (res?.skipped?.length) {
        // Part of the request went through; say what was left out and why.
        const added = res.added?.length ?? 0;
        setNotice({
          type: 'success',
          text: `${added} course(s) added, ${res.skipped.length} skipped (no published offering).`,
          list: res.skipped.map((s) => s.message)
        });
      } else if (success) {
        setNotice({ type: 'success', text: success });
      }
      return res ?? true;
    } catch (e) {
      const list = [
        ...(e.data?.issues || []).map((i) => i.message || String(i)),
        ...(e.data?.errors || []).map((x) => x.message || String(x))
      ];
      setNotice({ type: 'error', text: e.message, list });
      return null;
    } finally {
      setBusy(false);
    }
  }, [loadStudents]);

  async function openStudent(s, termDraft, startNew = false) {
    setStudent(s);
    setDraft(null);
    setNoDraft(false);
    setCreating(false);
    setNotice(null);
    setTab('courses');
    setLoading(true);
    const id = enc(s.id);
    const q = termDraft ? `?academicYear=${enc(termDraft.academicYear)}&term=${enc(termDraft.term)}` : '';
    try {
      const [list, current] = await Promise.all([
        api('GET', `${API}/students/${id}/drafts`),
        api('GET', `${API}/students/${id}${q}`).catch((e) => {
          if (e.status === 404 && /no schedule draft/i.test(e.message)) return null;
          throw e;
        })
      ]);
      setDrafts(list.drafts || []);
      if (current) {
        setDraft(current.draft);
        setPrefs({ preferences: current.preferences, hasSubmitted: current.hasSubmitted });
      } else {
        setNoDraft(true);
      }
    } catch (e) {
      setNotice({ type: 'error', text: e.message });
    } finally {
      setLoading(false);
      if (startNew) setCreating(true);
    }
  }

  async function createDraft() {
    const body = newYear && newTerm ? { academicYear: newYear, term: newTerm } : {};
    setBusy(true);
    setNotice(null);
    try {
      const res = await api('POST', `${API}/students/${enc(student.id)}`, body);
      setDraft(res.draft);
      setPrefs({ preferences: res.preferences, hasSubmitted: res.hasSubmitted });
      setNoDraft(false);
      setCreating(false);
      setNewYear('');
      setNewTerm('');
      setTick((t) => t + 1);
      setNotice({ type: 'success', text: 'Draft schedule created.' });
      loadStudents(true);
      const list = await api('GET', `${API}/students/${enc(student.id)}/drafts`);
      setDrafts(list.drafts || []);
    } catch (e) {
      setNotice({ type: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  }

  const editable = !!draft && phaseOf(draft.status) === 'draft';
  // Every action on a schedule carries that schedule's id, so it is applied to the one on screen
  // (for example the processed Winter schedule), not to the student's newest draft.
  const draftApi = useMemo(() => {
    const draftId = draft?.id;
    if (!draftId) return api;
    return (method, path, requestBody) =>
      api(method, `${path}${path.includes('?') ? '&' : '?'}draftId=${enc(draftId)}`, requestBody);
  }, [api, draft?.id]);
  const ctx = { api: draftApi, id: student ? enc(student.id) : '', editable, busy, run, confirm: askConfirmation };

  return (
    <section className="advisor-workflow asb-page">
      {!enhanced && <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Build advising schedule</div>
          <h1>Build advising schedule</h1>
        </div>
      </div>}

      {!student ? (
        <>
          <div style={enhanced ? undefined : { marginTop: 20 }}>
            <SearchBar
              value={search}
              onChange={setSearch}
              onSubmit={() => setSearch(value => value.trim())}
              ariaLabel="Search students"
              placeholder="Search by ID, name, email, major or status"
              activeCount={(fPrefix ? 1 : 0) + (fMajor ? 1 : 0) + (fStatus ? 1 : 0)}
            >
                <label className="catalogue-field">
                  <span>ID group</span>
                  <select data-native-select value={fPrefix} onChange={(e) => setFPrefix(e.target.value)}>
                    <option value="">All ID groups</option>
                    {prefixOptions.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
                <label className="catalogue-field">
                  <span>Major</span>
                  <select data-native-select value={fMajor} onChange={(e) => setFMajor(e.target.value)}>
                    <option value="">All majors</option>
                    {majorOptions.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
                <label className="catalogue-field">
                  <span>Status</span>
                  <select data-native-select value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
                    <option value="">All statuses</option>
                    {statusOptions.map((v) => <option key={v} value={v}>{v}</option>)}
                    {hasNoStatus && <option value="__none__">No schedule</option>}
                  </select>
                </label>
                <ClearButton className="secondary-button" disabled={!filtersActive && !search.trim()} onClear={() => { setSearch(''); setFPrefix(''); setFMajor(''); setFStatus(''); }}>Clear</ClearButton>
            </SearchBar>
          </div>

          {enhanced ? <Directory label="Advising students" head={`${filtered.length}${filtered.length !== students.length ? ` of ${students.length}` : ''} advising student${students.length === 1 ? '' : 's'}`} loading={listLoading} loadingLabel="Loading students..." error={listError} onRetry={() => loadStudents()} empty="No students match your search or filters." className="eh-builder-list"
            columns={['Student', 'Student ID', 'Major', 'Status', 'Term']} template="minmax(220px, 1.4fr) minmax(120px, .7fr) minmax(100px, .5fr) minmax(170px, .9fr) minmax(200px, 1.1fr)"
            onRowClick={row => openStudent(row.student)}
            rows={filtered.map((s) => ({ id: s.id, name: s.fullName, sub: s.studentId || s.studentEmail || '-', label: `Open schedule for ${s.fullName}`, student: s, cells: [s.studentId || s.studentEmail || '-', s.major || 'Undeclared'], badge: [statusOf(s) || 'No schedule', scheduleStatusTone(statusOf(s))],
              extra: <EnhancedStudentRow s={s} terms={termCache[s.id]} loadTerms={loadTerms} onOpen={openStudent} /> }))} /> : <section className="student-picker" style={{ marginTop: 14 }}>
            <div className="picker-head">
              <p>
                {listLoading
                  ? 'Loading...'
                  : `${filtered.length}${filtered.length !== students.length ? ` of ${students.length}` : ''} advising student${students.length === 1 ? '' : 's'}`}
              </p>
            </div>
            {listError ? (
              <div className="notice error-notice"><span className="notice-icon">!</span><div>{listError}</div></div>
            ) : (
              <div className="student-list">
                {filtered.length ? filtered.map((s) => (
                  <StudentRow key={s.id} s={s} terms={termCache[s.id]} loadTerms={loadTerms} onOpen={openStudent} />
                )) : (
                  <div className="workflow-state">{listLoading ? 'Loading students...' : 'No students match your search or filters.'}</div>
                )}
              </div>
            )}
          </section>}
        </>
      ) : (
        <>
          <div className="asb-backbar">
            <button
              type="button"
              className="secondary-button asb-back"
              disabled={busy}
              onClick={() => {
                if (onBack) { onBack(); return; }
                askConfirmation('Are you sure you want to go back to the student list?', () => {
                  setStudent(null); setDraft(null); setNotice(null);
                  termRequested.current = new Set(); setTermCache({});
                  loadStudents(true);
                });
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
              Back to students
            </button>
          </div>

          <section className="asb-student">
            <span className="student-avatar">{initials(student.fullName)}</span>
            <div className="asb-student-info">
              <b>{student.fullName}</b>
              <span className="asb-student-meta">
                <span>{student.studentId || '-'}</span>
                <span>{student.major || 'Undeclared'}</span>
                {student.studentEmail && <span>{student.studentEmail}</span>}
              </span>
            </div>
            {draft && (
              <label className="form-field asb-term-switch">
                <span>Term</span>
                <select
                  style={TERM_SELECT_SIZE}
                  value={creating ? '__new__' : `${draft.academicYear}|${draft.term}`}
                  onChange={(e) => {
                    if (e.target.value === '__new__') {
                      setNotice(null);
                      setCreating(true);
                      return;
                    }
                    const [academicYear, term] = e.target.value.split('|');
                    setCreating(false);
                    openStudent(student, { academicYear, term });
                  }}
                >
                  {drafts.map((d) => (
                    <option key={d.id} value={`${d.academicYear}|${d.term}`}>
                      {d.term} {d.academicYear} ({d.status})
                    </option>
                  ))}
                  <option value="__new__">New schedule for another term...</option>
                </select>
              </label>
            )}
          </section>

          <Notice notice={notice} onDismiss={() => setNotice(null)} />
          {loading && <Loading label="Loading schedule..."><div className="wallet-loading"><span className="transcript-spinner" />Loading schedule...</div></Loading>}

          {!loading && (noDraft || creating) && (
            <form className="assigned-advisor-card asb-create" onSubmit={(event) => { event.preventDefault(); askConfirmation('Are you sure you want to create this draft schedule?', createDraft); }}>
              <div className="advisor-card-title"><h3>{creating ? 'New schedule for another term' : 'No draft schedule yet'}</h3></div>
              <p className="muted">
                Create an open draft for this student. Leave the term empty to use the current or next term.
              </p>
              <div className="field-grid">
                <label className="form-field">
                  <span>Academic year</span>
                  <select value={newYear} onChange={(e) => setNewYear(e.target.value)}>
                    <option value="">Current or next term</option>
                    {YEARS.map((y) => <option key={y}>{y}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  <span>Term</span>
                  <select value={newTerm} onChange={(e) => setNewTerm(e.target.value)}>
                    <option value="">Current or next term</option>
                    {SEASONS.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
              </div>
              <div className="asb-row">
                <button className="action-submit" disabled={busy || Boolean(newYear) !== Boolean(newTerm)}>
                  {busy ? 'Please wait...' : 'Create draft schedule'}
                </button>
                {creating && (
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => setCreating(false)}>
                    Cancel
                  </button>
                )}
              </div>
              {Boolean(newYear) !== Boolean(newTerm) && <p className="muted">Choose both an academic year and a term.</p>}
            </form>
          )}

          {!loading && draft && !creating && (
            <>
              <div className="asb-meta">
                <span>{draft.term} {draft.academicYear}</span>
                <span>Version {draft.version}</span>
                <span>Last saved {dateText(draft.lastSavedAt || draft.updatedAt)}</span>
                {editable && (
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={busy}
                    onClick={() => askConfirmation('Are you sure you want to save this draft?', () => run(
                      () => ctx.api('POST', `${API}/students/${ctx.id}/save`),
                      'Draft saved. You can continue editing it later.'
                    ))}
                  >
                    Save draft
                  </button>
                )}
              </div>

              {!editable && (
                <div className="asb-info" role="status">
                  <span className="asb-info-icon" aria-hidden="true">i</span>
                  <div>
                    <b>{phaseOf(draft.status) === 'processed' ? 'This schedule is processed' : 'Ready for student review'}</b>
                    <p>
                      {phaseOf(draft.status) === 'processed'
                        ? 'It is read-only. To make changes, reopen it from the Validation and status tab.'
                        : 'It is read-only while the student reviews it. Process it from the Validation and status tab when it is final.'}
                    </p>
                  </div>
                </div>
              )}

              <PairedPanels>
                <OpenByDefault>
                  <StudentRemovalRequestsPanel key={student.id} api={api} student={student} role={String(user?.role || '').replace('_', '-')} tick={tick} onOpenRequest={onOpenRemovalRequest} />
                </OpenByDefault>
                <div className="asb-pair-item">
                  <PreferencesPanel preferences={prefs.preferences} hasSubmitted={prefs.hasSubmitted} />
                </div>
              </PairedPanels>
              <CreditMeter hours={draft.creditHours} />

              <div className="asb-tabs" role="tablist">
                {[['courses', `Courses (${draft.courses.length})`], ['add', 'Add courses'], ['review', 'Validation and status'], ['schedule', 'View schedule']].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    className={tab === key ? 'is-active' : ''}
                    onClick={() => setTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div role="tabpanel">
                {tab === 'courses' && <CoursesTab ctx={ctx} draft={draft} tick={tick} />}
                {tab === 'add' && <AddCoursesTab ctx={ctx} tick={tick} draft={draft} />}
                {tab === 'review' && <ReviewTab ctx={ctx} draft={draft} tick={tick} />}
                {tab === 'schedule' && <ProcessedSchedulePage key={`s-${student.studentId || student.id}`} base={base} token={token} user={user} mode="weekly" allowStudentSelection embedded fixedStudent={String(student.studentId || student.id)} />}
              </div>
            </>
          )}
        </>
      )}
      <ConfirmationDialog
        confirmation={confirmation}
        onClose={() => setConfirmation(null)}
        onConfirm={() => {
          const action = confirmation?.action;
          setConfirmation(null);
          action?.();
        }}
      />
    </section>
  );
}