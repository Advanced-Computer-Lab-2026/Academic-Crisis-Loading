import {useCallback, useEffect, useState} from 'react';

const TABS = [
  {id: 'request', label: 'Request a change'},
  {id: 'mine', label: 'My requests'},
];

const TYPE_LABEL = {lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab'};

const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('en-EG', {dateStyle: 'medium', timeStyle: 'short'}).format(d);
};

const slotLine = (s) => [s.day, s.startTime && s.endTime ? `${s.startTime}–${s.endTime}` : s.startTime, s.room].filter(Boolean).join(' · ');

async function api(base, token, path, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
      ...(options.body ? {'Content-Type': 'application/json'} : {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.message || data.error || `Request failed (${response.status})`);
  return data;
}

const Status = ({value}) => <span className={`swap-status swap-status-${String(value).toLowerCase()}`}>{value}</span>;
const Note = ({kind = 'error', children}) => (
  <div className={`notice ${kind === 'error' ? 'error-notice' : 'success-notice'}`} role={kind === 'error' ? 'alert' : 'status'}>
    <span className="notice-icon">{kind === 'error' ? '!' : '✓'}</span><div><b>{children}</b></div>
  </div>
);

function SlotBlock({title, group, slots, tone}) {
  return (
    <div className={`slot-block ${tone ? `slot-block-${tone}` : ''}`}>
      <span className="slot-block-title">{title}</span>
      <b className="swap-group-tag">{group != null ? `G${group}` : '—'}</b>
      {(slots || []).length
        ? slots.map((s) => <div key={s.id || slotLine(s)}>{slotLine(s)}</div>)
        : <div className="swap-muted">No time found</div>}
    </div>
  );
}

export default function SlotChangePage({base, token}) {
  const [tab, setTab] = useState('request');
  const [eligible, setEligible] = useState({courses: [], error: ''});
  const [mine, setMine] = useState({requests: [], error: ''});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [flash, setFlash] = useState(null);
  const [form, setForm] = useState({offeringId: '', type: '', slotId: '', reason: ''});

  const load = useCallback(async () => {
    setLoading(true);
    const [el, rq] = await Promise.allSettled([
      api(base, token, '/api/advisors/slot-change-requests/eligible'),
      api(base, token, '/api/advisors/slot-change-requests'),
    ]);
    setEligible(el.status === 'fulfilled' ? {courses: el.value.courses || [], error: ''} : {courses: [], error: el.reason.message});
    setMine(rq.status === 'fulfilled' ? {requests: rq.value.requests || [], error: ''} : {requests: [], error: rq.reason.message});
    setLoading(false);
  }, [base, token]);

  useEffect(() => { load(); }, [load]);

  const pendingCount = mine.requests.filter((r) => r.status === 'pending').length;

  // ---- dropdown choices, all from real data ----
  const course = eligible.courses.find((c) => c.offeringId === form.offeringId) || null;
  const activity = course?.activities.find((a) => a.type === form.type) || null;
  const option = activity?.options.find((o) => o.slotId === form.slotId) || null;
  const reasonOk = form.reason.trim().length >= 5;
  const blockedByPending = Boolean(activity?.pendingRequestId);
  const canSubmit = option && !option.full && reasonOk && !blockedByPending && busy !== 'submit';

  const choose = (patch) => setForm((old) => ({...old, ...patch}));

  async function run(key, work, okText) {
    setBusy(key);
    setFlash(null);
    try {
      await work();
      setFlash({kind: 'success', text: okText});
      return true;
    } catch (err) {
      setFlash({kind: 'error', text: err.message});
      return false;
    } finally {
      setBusy('');
      await load();
    }
  }

  async function submit() {
    const ok = await run('submit', () => api(base, token, '/api/advisors/slot-change-requests', {
      method: 'POST',
      body: JSON.stringify({offering: form.offeringId, slot: form.slotId, reason: form.reason.trim()}),
    }), 'Request submitted. Your assigned advisor has been notified.');
    if (ok) {
      setForm({offeringId: '', type: '', slotId: '', reason: ''});
      setTab('mine');
    }
  }

  const withdraw = (r) => {
    if (!window.confirm('Withdraw this pending request?')) return;
    return run(`w${r._id}`, () => api(base, token, `/api/advisors/slot-change-requests/${r._id}/withdraw`, {method: 'POST'}),
      'Request withdrawn. Your assigned advisor has been notified.');
  };

  return (
    <section className="swap-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Slot-change requests</div>
          <h1>Slot-change requests</h1>
          <p>Ask your advisor to move you to another lecture, tutorial or lab group in a course you are registered in.</p>
        </div>
      </div>

      <div className="swap-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            className={`swap-tab ${tab === t.id ? 'is-active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'mine' && pendingCount > 0 && <i className="swap-count">{pendingCount}</i>}
          </button>
        ))}
      </div>

      {flash && <Note kind={flash.kind}>{flash.text}</Note>}
      {loading && !eligible.courses.length && !mine.requests.length && <div className="swap-empty">Loading…</div>}

      {/* ---------------- tab: eligible slots ---------------- */}
      {tab === 'eligible' && (
        <div className="swap-panel">
          <p className="swap-muted">Other groups available in your registered courses. Full groups cannot be requested.</p>
          {eligible.error && <Note>{eligible.error}</Note>}
          {!loading && !eligible.error && !eligible.courses.length && (
            <div className="swap-empty">No published course offering has another group you could move to.</div>
          )}
          {eligible.courses.map((c) => (
            <article key={c.offeringId} className="swap-card">
              <header>
                <div>
                  <h2>{c.courseCode} <span className="swap-muted">{c.courseName}</span></h2>
                  <p className="swap-muted">{[c.term, c.academicYear].filter(Boolean).join(' · ')}</p>
                </div>
              </header>
              {c.activities.map((a) => (
                <div key={a.type} className="slot-activity">
                  <div className="slot-activity-head">
                    <h3>{TYPE_LABEL[a.type] || a.type}</h3>
                    {a.pendingRequestId && <Status value="pending" />}
                  </div>
                  <SlotBlock title="You are in" group={a.currentGroup} slots={a.currentSlots} tone="current" />
                  {a.options.length ? (
                    <div className="slot-options">
                      {a.options.map((o) => (
                        <div key={o.slotId} className="slot-option">
                          <SlotBlock title={o.full ? 'Full' : `${o.remaining} seat${o.remaining === 1 ? '' : 's'} left`} group={o.groupNumber} slots={o.slots} />
                          <button type="button" className="swap-btn swap-btn-primary"
                            disabled={o.full || Boolean(a.pendingRequestId)}
                            onClick={() => startRequest(c, a, o)}>
                            {a.pendingRequestId ? 'Request pending' : 'Request this group'}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : <p className="swap-muted">No other group exists for this activity.</p>}
                </div>
              ))}
            </article>
          ))}
        </div>
      )}

      {/* ---------------- tab: request ---------------- */}
      {tab === 'request' && (
        <article className="action-card">
          <div className="action-card-head">
            <div className="action-symbol">＋</div>
            <div>
              <h2>Submit a slot-change request</h2>
              <p>Choose the course, the activity and the group you want. Your assigned advisor is notified.</p>
            </div>
          </div>

          {eligible.error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div><b>{eligible.error}</b></div></div>}
          {!loading && !eligible.error && !eligible.courses.length && (
            <p className="muted">No published course offering has another group you could move to.</p>
          )}

          <form onSubmit={(e) => { e.preventDefault(); if (canSubmit) submit(); }}>
            <div className="field-grid">
              <label className="form-field">
                <span>Course<i className="required-mark">Required</i></span>
                <select value={form.offeringId} disabled={loading} onChange={(e) => choose({offeringId: e.target.value, type: '', slotId: ''})}>
                  <option value="">Choose a course</option>
                  {eligible.courses.map((c) => (
                    <option key={c.offeringId} value={c.offeringId}>{c.courseCode}{c.courseName ? ` — ${c.courseName}` : ''}</option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Activity<i className="required-mark">Required</i></span>
                <select value={form.type} disabled={!course} onChange={(e) => choose({type: e.target.value, slotId: ''})}>
                  <option value="">Choose an activity</option>
                  {(course?.activities || []).map((a) => (
                    <option key={a.type} value={a.type}>{TYPE_LABEL[a.type] || a.type} (you are in G{a.currentGroup})</option>
                  ))}
                </select>
              </label>
              <label className="form-field span-2">
                <span>Destination group<i className="required-mark">Required</i></span>
                <select value={form.slotId} disabled={!activity} onChange={(e) => choose({slotId: e.target.value})}>
                  <option value="">Choose a group</option>
                  {(activity?.options || []).map((o) => (
                    <option key={o.slotId} value={o.slotId} disabled={o.full}>
                      {`Group ${o.groupNumber} — ${o.slots.map(slotLine).join(' / ')}${o.full ? ' (full)' : ` (${o.remaining} left)`}`}
                    </option>
                  ))}
                </select>
              </label>
              {activity && option && (
                <div className="form-field span-2">
                  <span>Current and requested slot</span>
                  <div className="slot-compare">
                    <SlotBlock title="Current" group={activity.currentGroup} slots={activity.currentSlots} tone="current" />
                    <span className="slot-arrow" aria-hidden="true">→</span>
                    <SlotBlock title="Requested" group={option.groupNumber} slots={option.slots} tone="next" />
                  </div>
                </div>
              )}
              <label className="form-field span-2">
                <span>Reason<i className="required-mark">Required</i></span>
                <textarea className="slot-reason" rows={3} maxLength={2000} value={form.reason}
                  placeholder="Tell your advisor why you need this change (at least 5 characters)"
                  onChange={(e) => choose({reason: e.target.value})} />
              </label>
            </div>
            {blockedByPending && (
              <div className="notice error-notice" role="alert" style={{marginTop: 12}}><span className="notice-icon">!</span>
                <div><b>You already have a pending request for this activity. Withdraw it first to send a new one.</b></div></div>
            )}
            <button className="action-submit" disabled={!canSubmit}>{busy === 'submit' ? 'Please wait…' : 'Submit request'}</button>
          </form>
        </article>
      )}

      {/* ---------------- tab: my requests ---------------- */}
      {tab === 'mine' && (
        <div className="swap-panel">
          {mine.error && <Note>{mine.error}</Note>}
          {!loading && !mine.error && !mine.requests.length && <div className="swap-empty">You have no slot-change requests.</div>}
          {mine.requests.map((r) => (
            <article key={r._id} className="swap-card">
              <header>
                <div>
                  <h2>
                    {r.courseCode || 'Course'} · {TYPE_LABEL[r.activityType] || r.activityType} <Status value={r.status} />
                  </h2>
                  <p className="swap-muted">
                    {[r.term, r.academicYear].filter(Boolean).join(' ')}
                    {r.from?.groupNumber != null ? ` · group G${r.from.groupNumber}` : ''}
                    {r.to?.groupNumber != null ? ` → wanted G${r.to.groupNumber}` : ''}
                  </p>
                  <p className="swap-muted">
                    {`Submitted ${fmtDate(r.submittedAt || r.createdAt)}`}
                    {r.reviewedAt ? ` · Reviewed ${fmtDate(r.reviewedAt)}` : ''}
                  </p>
                  <p className="swap-muted">Your reason: {r.reason || '—'}</p>
                  {r.responseNote && <p className="swap-muted">Advisor response: {r.responseNote}</p>}
                </div>
                {r.status === 'pending' && (
                  <button type="button" className="swap-btn swap-btn-danger" disabled={busy === `w${r._id}`} onClick={() => withdraw(r)}>
                    Withdraw
                  </button>
                )}
              </header>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}