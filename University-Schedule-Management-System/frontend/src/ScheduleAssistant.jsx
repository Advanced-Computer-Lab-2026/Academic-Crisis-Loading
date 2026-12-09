import { useEffect, useRef, useState } from 'react';

const AGENT_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGENT_URL) || 'http://localhost:5174';
const LABELS = {
  get_draft: 'Read the draft', list_mandatory_courses: 'Checked mandatory courses', add_all_mandatory_courses: 'Added mandatory courses',
  list_eligible_courses: 'Checked eligible courses', add_course: 'Added', remove_course: 'Removed', get_course_slots: 'Checked groups for',
  assign_slot: 'Saved group for', remove_slot: 'Removed group of', validate_draft: 'Validated the schedule',
  ai_choose_courses: 'AI chose the courses', ai_choose_groups: 'AI chose the groups', ai_fix_groups: 'AI fixed rejected groups', ai_summary: 'AI wrote the summary'
};
const stepText = s => [LABELS[s.tool] || s.tool, s.input?.courseCode, s.input?.type, s.input?.group != null ? `group ${s.input.group}` : '', s.note ? `— ${s.note}` : ''].filter(Boolean).join(' ');
const logTime = value => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

// Advisor assistant: builds the open draft from plain instructions. It only edits the draft; you review and publish.
export default function ScheduleAssistant({ base, token, student, draft, onDone }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [logs, setLogs] = useState([]);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function poll(jobId) {
    try {
      const res = await fetch(`${AGENT_URL}/agent/jobs/${jobId}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok) throw Error(data.message || 'Lost the connection to the assistant.');
      setLogs(data.logs || []);
      if (!data.done) {
        timer.current = setTimeout(() => poll(jobId), 1000);
        return;
      }
      setBusy(false);
      if (data.error) setError(data.error);
      else if (data.result) { setResult(data.result); onDone?.(); }
      else setError('The assistant finished without returning a result.');
    } catch (e) {
      setBusy(false);
      setError(e.message);
    }
  }

  async function run() {
    setBusy(true); setError(''); setResult(null); setLogs([]);
    try {
      const res = await fetch(`${AGENT_URL}/agent/build-schedule-job`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ studentId: student.id, draftId: draft.id, instructions: text })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Error(data.message || 'The assistant could not run.');
      poll(data.jobId);
    } catch (e) {
      setBusy(false);
      setError(e.message === 'Failed to fetch' ? 'The assistant is not running. Start it with: cd agent && npm start' : e.message);
    }
  }

  return (
    <section className="sa-box" aria-label="Schedule assistant">
      <style>{`.sa-box{margin:0 0 14px}
.sa-open{all:unset;cursor:pointer;padding:9px 16px;border-radius:999px;background:var(--md-primary-c);color:var(--md-on-primary-c);font-weight:600;font-size:.9rem}
.sa-open:hover,.sa-open:focus-visible{outline:2px solid var(--md-primary)}
.sa-panel{margin-top:10px;padding:14px;border-radius:var(--md-radius-card);background:var(--md-surface-c);border:1px solid var(--md-outline-v);display:grid;gap:10px}
.sa-panel textarea{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid var(--md-outline-v);background:var(--md-surface);color:var(--md-on-surface);min-height:64px;resize:vertical}
.sa-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.sa-run{all:unset;cursor:pointer;padding:9px 18px;border-radius:999px;background:var(--md-primary);color:var(--md-on-primary);font-weight:600}
.sa-run[disabled]{opacity:.6;cursor:progress}
.sa-note,.sa-steps{color:var(--md-on-surface-v);font-size:.85rem}
.sa-error{color:var(--md-error);font-size:.9rem}
.sa-summary{white-space:pre-wrap;padding:10px 12px;border-radius:10px;background:var(--md-surface-ch);color:var(--md-on-surface)}
.sa-steps{margin:0;padding-left:18px;max-height:160px;overflow:auto}
.sa-live-log{max-height:200px;overflow:auto;padding:10px 12px;border-radius:10px;background:var(--md-surface-ch);font:.78rem/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--md-on-surface-v)}
.sa-live-line{display:flex;flex-wrap:wrap;gap:7px;overflow-wrap:anywhere}
.sa-live-line time{color:var(--md-outline)}
.sa-steps .bad{color:var(--md-error)}`}</style>
      <button type="button" className="sa-open" aria-expanded={open} onClick={() => setOpen(v => !v)}>✦ Build with assistant</button>
      {open && (
        <div className="sa-panel">
          <label htmlFor="sa-text"><b>What should the schedule look like?</b></label>
          <textarea id="sa-text" value={text} onChange={e => setText(e.target.value)} placeholder="e.g. 18 credit hours, mandatory courses first, no Thursday classes" disabled={busy} />
          <div className="sa-row">
            <button type="button" className="sa-run" disabled={busy} onClick={run}>{busy ? 'Building…' : 'Build schedule'}</button>
            <span className="sa-note">It only edits this draft. You review it and publish it yourself.</span>
          </div>
          {error && <div className="sa-error" role="alert">{error}</div>}
          {logs.length > 0 && <div className="sa-live-log" role="log" aria-label="Live schedule build activity" aria-live="polite" aria-relevant="additions text">
            {logs.slice(-100).map((entry, index) => <div className="sa-live-line" key={`${entry.at}-${index}`}><time>{logTime(entry.at)}</time><span>{entry.message}</span></div>)}
          </div>}
          {result && <>
            <div className="sa-summary" role="status">{result.summary}</div>
            {(result.blockers || []).length > 0 && <ul className="sa-steps">{result.blockers.map((b, i) => <li key={i} className="bad"><b>{b.what}:</b> {b.why}{b.fix ? ` Fix: ${b.fix}` : ''}</li>)}</ul>}
            {result.ai && <div className="sa-note">Assisted by the AI model {result.ai.model} ({result.ai.calls} calls). The scheduler also checks seats and time conflicts, and can rearrange groups to find a valid combination.</div>}
            <details><summary className="sa-note">What it did ({result.steps.length} steps)</summary>
              <ol className="sa-steps">{result.steps.map((s, i) => <li key={i} className={s.ok ? '' : 'bad'}>{stepText(s)}{s.ok ? '' : ` — ${s.error}`}</li>)}</ol>
            </details>
          </>}
        </div>
      )}
    </section>
  );
}