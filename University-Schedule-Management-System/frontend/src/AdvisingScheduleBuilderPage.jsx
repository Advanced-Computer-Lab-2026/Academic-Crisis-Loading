import { Directory, FieldError, Loading, useEnhanced } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import ProcessedSchedulePage from './ProcessedSchedulePage.jsx';
import AdvisingWorkspace from './AdvisingWorkspace.jsx';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import './AdvisingScheduleBuilder.css';
import './advising-slot-change-requests.css';
import './course-catalogues.css';
import './financial-statistics.css';
import './advising-builder.css';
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
              <span className={`asb-tag ${/pending/i.test(info.removal.status) ? 'is-pending' : /reject/i.test(info.removal.status) ? 'is-missing' : 'is-done'}`}>Removal requested ({info.removal.status})</span>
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
  if (!notice) return null;
  const isError = notice.type === 'error';
  const list = (notice.list || []).filter((x) => x && x !== notice.text);
  const message = notice.context ? `${notice.context}: ${notice.text}` : notice.text;
  if (isError) return <ErrorToast key={message} topLayer message={message} dismissLabel="Dismiss message" onDismiss={onDismiss}>
    {list.length > 0 && <ul>{list.slice(0, 20).map((item, i) => <li key={i}>{item}</li>)}</ul>}
  </ErrorToast>;
  return <LoginSuccessToast key={message} topLayer message={[message, ...list.slice(0, 20)].join(' ')} dismissLabel="Dismiss message" onDismiss={onDismiss} />;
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
    <details className="assigned-advisor-card asb-prefs">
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
            Last update {dateText(preferences.updatedAt || preferences.submittedAt)}.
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
  const enhanced = useEnhanced();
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
  const seats = (group) => (group.full ? 'Full' : `${group.remainingCapacity} seat${group.remainingCapacity === 1 ? '' : 's'} left`);
  const details = (group) => enhanced ? (
    <>
      <span className="asb-gc-head">
        <b>Group {group.groupNumber}</b>
        <span className={`asb-gc-seats ${group.full ? 'is-full' : group.remainingCapacity <= 3 ? 'is-low' : 'is-ok'}`}>{seats(group)}</span>
      </span>
      <span className="asb-gc-meetings">
        {group.meetings.map((meeting) => (
          <span key={meeting.slotId} className="asb-gc-meeting">
            <i>{String(meeting.day).slice(0, 3)}</i>
            <span>{meeting.startTime}–{meeting.endTime}</span>
            <small>Room {meeting.room}</small>
          </span>
        ))}
      </span>
      {group.clashes.length > 0 && !group.assigned && (
        <span className="asb-gc-clash">Overlaps {group.clashes.length} assigned slot{group.clashes.length === 1 ? '' : 's'}</span>
      )}
      {!readOnly && <span className="asb-gc-foot">{group.assigned ? 'Assigned' : group.full ? 'No seats left' : 'Choose this group'}</span>}
    </>
  ) : (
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
  const enhanced = useEnhanced();
  const [open, setOpen] = useState(null);
  if (!draft.courses.length) {
    return (
      <div className="workflow-state">
        {enhanced ? 'No courses yet. Press “Add a course” below and start with the mandatory courses.' : 'No courses yet. Start with the mandatory courses in the Add courses tab.'}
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
function AddCoursesTab({ ctx, tick, draft, onAdded }) {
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
    if (result) {
      setPreviewCourse(null);
      // What is still left to add once this course is in the schedule.
      onAdded?.(eligible.courses.filter((c) => c.code !== course.code).length + selectable.length);
    }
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
          <ul className="asb-pick-list is-mandatory">
            {mandatory.map((m) => (
              <li key={m.courseId} className={m.selected ? 'is-selected' : !m.offeredInTerm ? 'is-blocked' : ''}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!ctx.editable || m.selected || !m.offeredInTerm}
                    checked={m.selected || checked.includes(m.code)}
                    onChange={() => toggle(m.code)}
                  />
                  <span className="asb-pick-name"><b>{m.code}</b> {m.name}</span>
                </label>
                <span className="asb-pick-tags">
                  <span className="asb-tag">{m.creditHours} h</span>
                  <span className="asb-tag is-reason">{cap(m.reason)}</span>
                  {m.selected && <span className="asb-tag is-done">Selected</span>}
                  {!m.selected && !m.offeredInTerm && <span className="asb-tag is-missing">Not offered this term</span>}
                </span>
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
              onClick={() => ctx.confirm(`Are you sure you want to select ${checked.length} mandatory course${checked.length === 1 ? '' : 's'}?`, async () => {
                const done = await ctx.run(
                  () => api('POST', `${API}/students/${id}/mandatory-courses`, { courseCodes: checked }),
                  'Mandatory courses selected.'
                );
                if (done) onAdded?.(eligible.courses.length + selectable.length - checked.length);
              })}
            >
              Select checked ({checked.length})
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={ctx.busy}
              onClick={() => ctx.confirm('Are you sure you want to select all mandatory courses?', async () => {
                const done = await ctx.run(
                  () => api('POST', `${API}/students/${id}/mandatory-courses`, { all: true }),
                  'All mandatory courses selected.'
                );
                if (done) onAdded?.(eligible.courses.length);
              })}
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
          <ul className="asb-pick-list is-eligible">
            {eligible.courses.map((c) => (
              <li key={c.id}>
                <span className="asb-pick-name"><b>{c.code}</b> {c.name}</span>
                <span className="asb-pick-tags">
                  <span className="asb-tag">{c.creditHours} h</span>
                  <span className="asb-tag is-reason">{cap(c.courseType)}</span>
                </span>
                <button
                  type="button"
                  className="quiet-button asb-pick-slots"
                  onClick={() => setPreviewCourse(c)}
                >
                  Show slots
                </button>
                {ctx.editable && (
                  <button
                    type="button"
                    className="quiet-button asb-pick-add"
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
        {phaseOf(status) === 'ready' && (
          <>
            <label className="form-field">
              <span>To change it, send it back to draft. What needs to change?</span>
              <textarea rows={2} value={reason} aria-invalid={attempts > 0 && reason.trim().length < 3 || undefined}
                onChange={(e) => setReason(e.target.value)} placeholder="e.g. remove a course that breaks the bachelor-project limit" />
              {attempts > 0 && reason.trim().length < 3 && <FieldError key={attempts}>{reason.trim() ? 'Please enter a reason of at least 3 characters.' : 'This field is required'}</FieldError>}
            </label>
            <button type="button" className="secondary-button" disabled={ctx.busy}
              onClick={() => {
                if (reason.trim().length < 3) { setAttempts((n) => n + 1); return; }
                ctx.confirm('Send this schedule back to draft? It is hidden from the student until it is ready for review again.', async () => {
                  const res = await post('return-to-draft', { reason: reason.trim() }, 'Schedule sent back to draft.');
                  if (res) { setReason(''); setAttempts(0); }
                });
              }}>
              Back to draft
            </button>
          </>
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


// ---------- Enhanced layout pieces ----------
// Credit hours as one bar: every course of the schedule is a block of its hours, so adding a course
// shows straight away how much of the allowance it takes. The allowed hours and the approved extra
// hours are marked on the bar.
const countText = (n) => `${n} course${n === 1 ? '' : 's'}`;
function CreditPanel({ hours, courses }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (!hours) return null;
  const allowed = Number(hours.allowedHours) || 0;
  const extra = Number(hours.extraHoursApproved) || 0;
  const total = Number(hours.totalAllowedHours) || allowed + extra;
  const selected = Number(hours.selectedHours) || 0;
  const mandatory = Math.min(Number(hours.mandatoryHours) || 0, selected);
  const over = Math.max(0, Number(hours.overLimitBy) || 0);
  const free = Math.max(0, total - selected);
  // Same colours as the rest of the builder: amber = mandatory, violet = other courses.
  const groups = [
    { name: 'Mandatory courses', color: 'var(--status-amber-bar)', value: mandatory, note: countText(courses.filter((c) => c.isMandatory).length) },
    { name: 'Other courses', color: 'var(--status-violet-bar)', value: Math.max(0, selected - mandatory), note: countText(courses.filter((c) => !c.isMandatory).length) },
    over > 0
      ? { name: 'Over the limit', color: 'var(--status-red-bar)', value: over, note: 'must be removed' }
      : { name: 'Still free', color: 'var(--md-outline-v)', value: free, note: 'can be added' }
  ];
  const scale = Math.max(total, selected, 1);
  const share = (value) => (value / scale) * 100;
  const R = 86;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const segments = groups.map((g) => { const dash = (share(g.value) / 100) * C; const seg = { ...g, dash, offset }; offset += dash; return seg; });

  return (
    <section className={`fin-stats asb-hours${open ? ' is-open' : ''}`} aria-label="Credit hours">
      <button type="button" className="fin-stats-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
        <span className="fin-stats-icon"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg></span>
        <span className="fin-stats-title"><b>Credit hours</b><small>{selected} of {total} used · {over ? `${over} over` : `${hours.remainingHours} left`}</small></span>
        <span className="fin-stats-preview" aria-hidden="true">
          <span className="fin-stats-strip">
            {courses.filter((c) => Number(c.creditHours) > 0).map((c, i) => <i key={`${c.courseCode}-${i}`} title={`${c.courseCode}: ${c.creditHours} h`} style={{ flexGrow: Number(c.creditHours), background: c.isMandatory ? 'var(--status-amber-bar)' : 'var(--status-violet-bar)' }} />)}
            {free > 0 && <i style={{ flexGrow: free, background: 'var(--md-surface-ch)' }} />}
          </span>
          <span className="fin-stats-legend">{groups.map((g) => <span key={g.name}><i style={{ background: g.color }} />{g.name} <b>{g.value} h</b></span>)}</span>
        </span>
        <span className="fin-stats-cta"><span>{open ? 'Hide credit hours' : 'Show credit hours'}</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></span>
      </button>

      <div className="fin-stats-panel" id={panelId}><div className="fin-stats-clip"><div className="fin-stats-inner">
        <div className="fin-stats-heading">
          <div><h2>How the allowance is used</h2><p>Every course you add takes its credit hours from the student’s allowance.</p></div>
        </div>
        <div className="fin-stats-content">
          <div className="fin-stats-donut">
            <svg viewBox="0 0 220 220" role="img" aria-label={`${selected} of ${total} credit hours used`}>
              <circle className="fin-stats-track" cx="110" cy="110" r={R} fill="none" strokeWidth="27" />
              {segments.filter((s) => s.value > 0 && !/free/i.test(s.name)).map((s, i) => (
                <circle key={s.name} className="fin-stats-segment" style={{ '--i': i, stroke: s.color, cursor: 'default' }} cx="110" cy="110" r={R} fill="none" strokeWidth="27"
                  strokeDasharray={`${s.dash} ${C - s.dash}`} strokeDashoffset={-s.offset} transform="rotate(-90 110 110)" />
              ))}
            </svg>
            <div className="fin-stats-center" style={{ cursor: 'default' }}><small>HOURS USED</small><strong>{selected} / {total}</strong><span>{over ? `${over} over the limit` : `${hours.remainingHours} remaining`}</span></div>
          </div>
          <div className="fin-stats-rows">
            {groups.map((g, i) => (
              <div key={g.name} className="fin-stats-row" style={{ '--color': g.color, '--i': i, cursor: 'default' }}>
                <span className="fin-stats-row-top"><i aria-hidden="true" /><b>{g.name}</b><small>{g.note}</small><span>{g.value} h</span><strong>{Math.round(share(g.value))}%</strong></span>
                <span className="fin-stats-bar" aria-hidden="true"><i style={{ width: `${share(g.value)}%` }} /></span>
              </div>
            ))}
          </div>
          <div className="fin-stats-insights">
            <div className="fin-stats-insight is-violet"><span>{allowed}</span><p><b>{allowed} hours allowed</b>{extra ? `Plus ${extra} approved extra hours, for ${total} in total.` : 'No extra hours are approved for this student.'}</p></div>
            {over > 0
              ? <div className="fin-stats-insight is-red"><span>!</span><p><b>{over} hours over the limit</b>Remove courses until the selected hours fit the allowance.</p></div>
              : hours.probation
                ? <div className="fin-stats-insight is-amber"><span>!</span><p><b>On probation</b>Extra hours cannot be added for this student.</p></div>
                : hours.mandatoryConsumesAllHours
                  ? <div className="fin-stats-insight is-amber"><span>!</span><p><b>Mandatory courses fill the allowance</b>Other courses need approved extra hours.</p></div>
                  : <div className="fin-stats-insight is-green"><span>{hours.remainingHours}</span><p><b>{hours.remainingHours} hours still free</b>Enough room for more courses within the allowance.</p></div>}
          </div>
        </div>
      </div></div></div>
    </section>
  );
}

// The three steps of building a schedule, so an advisor always sees where they are and what comes next.
function BuildSteps({ draft, editable, onAdd, onGroups, onReview }) {
  const slots = draft.courses.flatMap((c) => c.requiredTypes.map((t) => c.groups[t] != null));
  const missing = slots.filter((done) => !done).length;
  const steps = [
    { title: 'Add courses', text: draft.courses.length ? `${draft.courses.length} course${draft.courses.length === 1 ? '' : 's'} added` : 'Mandatory courses first, then any other eligible course', done: draft.courses.length > 0, go: editable ? onAdd : null, action: 'Add courses' },
    { title: 'Choose groups', text: !draft.courses.length ? 'A lecture, tutorial and lab group for each course' : missing ? `${missing} group${missing === 1 ? '' : 's'} still to choose` : 'Every group is chosen', done: draft.courses.length > 0 && !missing, go: onGroups, action: 'Show courses' },
    { title: 'Check and send', text: phaseOf(draft.status) === 'draft' ? 'Solve any problems, then send it for review or process it' : draft.status, done: phaseOf(draft.status) !== 'draft', go: onReview, action: 'Open Validation and status' }
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="asb-steps" aria-label="Steps to build the schedule">
      {steps.map((s, i) => (
        <li key={s.title} className={s.done ? 'is-done' : i === current ? 'is-current' : ''} aria-current={i === current ? 'step' : undefined}>
          <span className="asb-step-num" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
          <span className="asb-step-copy"><b>{s.title}</b><small>{s.text}</small></span>
          {s.go && i === current && <button type="button" className="asb-step-go" onClick={s.go}>{s.action}</button>}
        </li>
      ))}
    </ol>
  );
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
export default function AdvisingScheduleBuilderPage({
  base, token, user, onOpenRemovalRequest, onOpenSchedule, onOpenHistory,
  initialStudent = null, onBack = null
}) {
  const enhanced = useEnhanced();
  const viewerId = user?.id || user?._id || '';
  const isAdvisor = String(user?.role || '').replace(/_/g, '-') === 'advisor';
  const api = useMemo(
    () => (method, path, body) => call(base, token, viewerId, method, path, body),
    [base, token, viewerId]
  );

  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [fPrefix, setFPrefix] = useState('');
  const [fMajor, setFMajor] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [sort, setSort] = useState('name'); // order of the enhanced list, as in the Student directory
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
  const [addOpen, setAddOpen] = useState(false); // the Add courses part of the Courses tab
  const [tick, setTick] = useState(0);
  const [newYear, setNewYear] = useState('');
  const [newTerm, setNewTerm] = useState('');

  const noticeContext = (status = draft?.status, message = '', studentName = student?.fullName) => {
    const indicatedStatus = /\bready for (?:student )?review\b/i.test(message) ? 'Ready for review'
      : /\bprocessed\b/i.test(message) ? 'Processed'
        : /\bdraft\b/i.test(message) ? 'Draft' : '';
    const currentStatus = status ? (phaseOf(status) === 'ready' ? 'Ready for review' : cap(phaseOf(status))) : '';
    return [studentName, indicatedStatus || currentStatus || (creating || noDraft ? 'Draft' : '')].filter(Boolean).join(' · ');
  };

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const askConfirmation = (message, action, onNo) => setConfirmation({ message, action, onNo });

  // Loads the student list. quiet = refresh in the background (no spinner, no error banner).
  const loadStudents = useCallback(async (quiet = false) => {
    if (!quiet) setListLoading(true);
    try {
      // An Advisor builds only the schedules of the students assigned to them; a Coordinator sees everyone.
      const d = await api('GET', `/api/advisors/students${isAdvisor ? '?advisor=me' : ''}`);
      setStudents(d.students || []);
      setListError('');
    } catch (e) {
      if (!quiet) setListError(e.message);
    } finally {
      if (!quiet) setListLoading(false);
    }
  }, [api, isAdvisor]);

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

  const sorted = useMemo(() => [...filtered].sort((x, y) => {
    const key = (s) => String(sort === 'id' ? s.studentId || '' : sort === 'status' ? statusOf(s) : s.fullName || '');
    return key(x).localeCompare(key(y), undefined, { numeric: true }) || String(x.fullName || '').localeCompare(String(y.fullName || ''));
  }), [filtered, sort]);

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
        const text = `${added} course(s) added, ${res.skipped.length} skipped (no published offering).`;
        setNotice({
          type: 'success',
          text,
          context: noticeContext(res?.draft?.status, text),
          list: res.skipped.map((s) => s.message)
        });
      } else if (success) {
        setNotice({ type: 'success', text: success, context: noticeContext(res?.draft?.status, success) });
      }
      return res ?? true;
    } catch (e) {
      const list = [
        ...(e.data?.issues || []).map((i) => i.message || String(i)),
        ...(e.data?.errors || []).map((x) => x.message || String(x))
      ];
      setNotice({ type: 'error', text: e.message, context: noticeContext(draft?.status, e.message), list });
      return null;
    } finally {
      setBusy(false);
    }
  }, [draft?.status, loadStudents, noDraft, student?.fullName, creating]);

  async function openStudent(s, termDraft, startNew = false) {
    setStudent(s);
    setDraft(null);
    setNoDraft(false);
    setCreating(false);
    setNotice(null);
    setTab('courses');
    setAddOpen(false);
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
      setNotice({ type: 'error', text: e.message, context: noticeContext(undefined, e.message, s.fullName) });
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
      setNotice({ type: 'success', text: 'Draft schedule created.', context: noticeContext(res.draft?.status, 'Draft schedule created.') });
      loadStudents(true);
      const list = await api('GET', `${API}/students/${enc(student.id)}/drafts`);
      setDrafts(list.drafts || []);
    } catch (e) {
      setNotice({ type: 'error', text: e.message, context: noticeContext(draft?.status, e.message) });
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

  const goBack = () => askConfirmation('Are you sure you want to go back to the student list?', () => {
    setStudent(null); setDraft(null); setNotice(null);
    termRequested.current = new Set(); setTermCache({});
    loadStudents(true);
  });
  const saveDraft = (afterSave) => askConfirmation('Are you sure you want to save this draft?', async () => {
    const saved = await run(
      () => ctx.api('POST', `${API}/students/${ctx.id}/save`),
      'Draft saved. You can continue editing it later.'
    );
    if (saved && enhanced) { if (typeof afterSave === 'function') afterSave(); else { setAddOpen(false); setTab('review'); } }
  });
  // After a course is added: keep adding, or close "Add courses" (it closes by itself when nothing is left).
  const afterAdd = (remaining) => {
    if (remaining > 0) askConfirmation('Do you want to add another course?', () => {}, () => setAddOpen(false));
    else setAddOpen(false);
  };
  // Courses tab: jump to one of its parts.
  const scrollToPart = (id) => window.requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  // Enhanced layout: once a schedule is loaded, the student's workspace (AdvisingWorkspace.jsx) takes over.
  const showWorkspace = Boolean(enhanced && student && draft && !loading && !creating);
  const termSelect = draft && (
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
  );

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
            actions={students.length > 1 && <label><span className="admin-directory-sr">Sort students</span><select data-native-select value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">Sort: Name</option><option value="id">Sort: Student ID</option><option value="status">Sort: Status</option></select></label>}
            columns={['Student', 'Student ID', 'Major', 'Advising reason', 'Status', 'Term']}
            template="minmax(220px, 1.4fr) minmax(120px, .7fr) minmax(100px, .6fr) minmax(130px, .8fr) minmax(150px, .9fr) minmax(200px, 1.1fr)"
            rows={sorted.map((s) => ({
              id: s.id,
              name: s.fullName,
              sub: s.studentId || s.studentEmail || '-',
              label: `Open schedule for ${s.fullName}`,
              student: s,
              cells: [s.studentId || s.studentEmail || '-', s.major || 'Undeclared', s.advisingReason || '—'],
              badge: [statusOf(s) || 'No schedule', scheduleStatusTone(statusOf(s))],
              extra: <EnhancedStudentRow s={s} terms={termCache[s.id]} loadTerms={loadTerms} onOpen={openStudent} />
            }))}
            onSelect={(row) => { const target = students.find((s) => s.id === row.id); if (target) openStudent(target); }} /> : <section className="student-picker" style={{ marginTop: 14 }}>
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
          {enhanced && !showWorkspace && (
            <section className="asb-head">
              <button type="button" className="asb-head-back" disabled={busy} onClick={onBack || goBack}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>
                Back to students
              </button>
              <div className="asb-head-main">
                <span className="asb-head-avatar" aria-hidden="true">{initials(student.fullName)}</span>
                <div className="asb-head-id">
                  <h2>{student.fullName}</h2>
                  <p>{[student.studentId, student.major || 'Undeclared', student.studentEmail].filter(Boolean).map((part) => <span key={part}>{part}</span>)}</p>
                </div>
                {draft && <label className="form-field asb-term-switch"><span>Term</span>{termSelect}</label>}
              </div>
              {!loading && draft && !creating && (
                <div className="asb-head-foot">
                  <span className="asb-head-status">{draft.status}</span>
                  <span>Version {draft.version}</span>
                  <span>Last saved {dateText(draft.lastSavedAt || draft.updatedAt)}</span>
                </div>
              )}
            </section>
          )}
          {!enhanced && <><div className="asb-backbar">
            <button
              type="button"
              className="secondary-button asb-back"
              disabled={busy}
              onClick={onBack || goBack}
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
                {termSelect}
              </label>
            )}
          </section></>}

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

          {showWorkspace && (
            <AdvisingWorkspace ctx={ctx} draft={draft} student={student} prefs={prefs} prefLines={prefLines(prefs.preferences)} tick={tick}
              termSelect={<label className="form-field aw-term"><span>Term</span>{termSelect}</label>}
              onBack={onBack || goBack} onSave={saveDraft} onOpenSchedule={onOpenSchedule} onOpenHistory={isAdvisor ? onOpenHistory : undefined}
              removalPanel={<StudentRemovalRequestsPanel key={student.id} api={api} student={student} role={String(user?.role || '').replace('_', '-')} tick={tick} onOpenRequest={onOpenRemovalRequest} />}
              renderRequests={(code, requests, mandatory) => <OfferingRequestActions ctx={ctx} code={code} mandatory={mandatory} requests={requests} draft={draft} />}
              renderPreview={(course, close) => <EligibleCoursePreview ctx={ctx} course={course} tick={tick} onClose={close}
                onAdd={() => askConfirmation(`Are you sure you want to add ${course.code} to this schedule?`, async () => {
                  const res = await run(() => ctx.api('POST', `${API}/students/${ctx.id}/courses`, { courseCode: course.code }), `${course.code} added.`);
                  if (res) close();
                })} />} />
          )}

          {!showWorkspace && !loading && draft && !creating && (
            <>
              {!enhanced && <div className="asb-meta">
                <span>{draft.term} {draft.academicYear}</span>
                <span>Version {draft.version}</span>
                <span>Last saved {dateText(draft.lastSavedAt || draft.updatedAt)}</span>
                {editable && (
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={busy}
                    onClick={saveDraft}
                  >
                    Save draft
                  </button>
                )}
              </div>}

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

              <div className="asb-pair">
                <div className="asb-pair-item">
                  <StudentRemovalRequestsPanel key={student.id} api={api} student={student} role={String(user?.role || '').replace('_', '-')} tick={tick} onOpenRequest={onOpenRemovalRequest} />
                </div>
                <div className="asb-pair-item">
                  <PreferencesPanel preferences={prefs.preferences} hasSubmitted={prefs.hasSubmitted} />
                </div>
              </div>

              <div className="asb-tabs" role="tablist">
                {[['courses', `Courses (${draft.courses.length})`], ['review', 'Validation and status'], ...(enhanced && onOpenSchedule ? [] : [['schedule', 'View schedule']])].map(([key, label]) => (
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

              {enhanced ? <CreditPanel hours={draft.creditHours} courses={draft.courses} /> : <CreditMeter hours={draft.creditHours} />}

              {enhanced && onOpenSchedule && (
                <p className="asb-schedule-link">
                  <span className="asb-schedule-link-icon" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18" /></svg>
                  </span>
                  <span>Click <button type="button" className="asb-schedule-link-here" onClick={() => onOpenSchedule(student.studentId || student.id)}>here</button> to view this student’s most updated schedule.</span>
                </p>
              )}

              <div role="tabpanel">
                {tab === 'courses' && (
                  <div className="asb-flow">
                    {enhanced && <BuildSteps draft={draft} editable={editable} onAdd={() => { setAddOpen(true); scrollToPart('asb-add-courses'); }} onGroups={() => scrollToPart('asb-in-schedule')} onReview={() => setTab('review')} />}
                    <section className="asb-flow-part" id="asb-in-schedule" aria-labelledby="asb-in-schedule-title">
                      <header className="asb-flow-head">
                        <div><h3 id="asb-in-schedule-title">Courses in this schedule</h3><p>Open a course to choose its lecture, tutorial and lab groups.</p></div>
                        {enhanced && editable && <button type="button" className="secondary-button asb-save" disabled={busy} onClick={saveDraft}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h11l3 3v13H5Z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></svg>
                          Save draft
                        </button>}
                      </header>
                      <CoursesTab ctx={ctx} draft={draft} tick={tick} />
                      {enhanced && editable && !addOpen && (
                        <div className="asb-add-bar">
                          <button type="button" className="action-submit asb-add-open" aria-expanded="false" aria-controls="asb-add-courses" onClick={() => { setAddOpen(true); scrollToPart('asb-add-courses'); }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                            Add a course
                          </button>
                        </div>
                      )}
                    </section>
                    {editable && (!enhanced || addOpen) && (
                      <section className="asb-flow-part asb-add-part" id="asb-add-courses" aria-labelledby="asb-add-title">
                        <header>
                          <div><h3 id="asb-add-title">Add courses</h3><p>Select the mandatory courses first, then add any other eligible course.</p></div>
                          {enhanced && <button type="button" className="asb-add-x" aria-label="Close Add courses" title="Close" onClick={() => setAddOpen(false)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>}
                        </header>
                        <AddCoursesTab ctx={ctx} tick={tick} draft={draft} onAdded={enhanced ? afterAdd : undefined} />
                      </section>
                    )}
                  </div>
                )}
                {tab === 'review' && <ReviewTab ctx={ctx} draft={draft} tick={tick} />}
                {tab === 'schedule' && <ProcessedSchedulePage key={`s-${student.studentId || student.id}`} base={base} token={token} user={user} mode="weekly" allowStudentSelection embedded fixedStudent={String(student.studentId || student.id)} />}
              </div>

            </>
          )}
        </>
      )}
      <ConfirmationDialog
        confirmation={confirmation}
        onClose={() => {
          const onNo = confirmation?.onNo;
          setConfirmation(null);
          onNo?.();
        }}
        onConfirm={() => {
          const action = confirmation?.action;
          setConfirmation(null);
          action?.();
        }}
      />
    </section>
  );
}
