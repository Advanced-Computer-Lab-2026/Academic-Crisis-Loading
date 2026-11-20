import {useCallback, useEffect, useId, useMemo, useState} from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './assign-group-form.css';

// "Assign/Reassign normal students to a schedule group".
// Everything is a dropdown filled from the data:
//   1. Student      - every normal student (GET /api/students?studentType=normal)
//   2. Term         - only terms that have a schedule group for THIS student's major and current semester
//   3. Academic year- only years that exist for the chosen student / term
//   4. Study group  - only groups that exist for the chosen student / term / year
//                     (a group's courses are listed so you can see what the student will register in)
// Picking one value narrows the others; a list with a single choice is filled in automatically.

const TERM_ORDER = ['Winter', 'Spring', 'Summer', 'Fall'];
const FIELDS = ['term', 'academicYear', 'studyGroup'];
const LABELS = {term: 'Term', academicYear: 'Academic year', studyGroup: 'Study group'};
const sameMajor = (a, b) => String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();

export default function AssignGroupForm({base, token, ResultPanel, showTitle = true}) {
  const root = base.replace(/\/$/, '');
  const id = useId();
  const [students, setStudents] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [studentKey, setStudentKey] = useState('');
  const [sel, setSel] = useState({});
  const [result, setResult] = useState(null);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [success, setSuccess] = useState('');
  const [successVersion, setSuccessVersion] = useState(0);
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  async function load() {
    setLoading(true);
    setLoadError('');
    try {
      const headers = token ? {Authorization: `Bearer ${token}`} : {};
      const [stu, tpl] = await Promise.all([
        fetch(`${root}/api/students?studentType=normal`, {headers}),
        fetch(`${root}/api/schedule-templates`, {headers})
      ]);
      if (!stu.ok) throw new Error('Could not load the normal students.');
      if (!tpl.ok) throw new Error('Could not load the schedule groups.');
      setStudents(((await stu.json()).students || []).filter((s) => s.accountStatus !== 'inactive'));
      setTemplates((await tpl.json()).templates || []);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, [root, token]);

  const student = students.find((s) => s.studentId === studentKey) || null;

  // Groups this student could be put in: same major + same current semester, and already built with sessions.
  const combos = useMemo(() => {
    if (!student) return [];
    return templates
      .filter((t) => sameMajor(t.major, student.major) && Number(t.semester) === Number(student.currentSemester) && (t.sessions || []).length)
      .map((t) => ({
        academicYear: t.academicYear,
        term: t.term,
        studyGroup: String(t.studyGroup),
        courses: [...new Set((t.sessions || []).map((s) => s.courseCode))]
      }));
  }, [student, templates]);

  const matches = (combo, picked) => Object.entries(picked).every(([key, value]) => combo[key] === value);

  function optionsFor(field, picked = sel) {
    const others = Object.fromEntries(FIELDS.filter((k) => k !== field && picked[k]).map((k) => [k, picked[k]]));
    const values = [...new Set(combos.filter((c) => matches(c, others)).map((c) => c[field]))];
    return values.sort((a, b) => {
      if (field === 'term') return TERM_ORDER.indexOf(a) - TERM_ORDER.indexOf(b);
      if (field === 'academicYear') return String(b).localeCompare(String(a));
      return String(a).localeCompare(String(b), undefined, {numeric: true});
    });
  }

  // Keep every other choice that is still possible together with the new one.
  function changeField(field, value) {
    const picked = {...sel, [field]: value};
    const next = {};
    if (picked[field]) next[field] = picked[field];
    for (const key of FIELDS) {
      if (key === field || !picked[key]) continue;
      if (combos.some((c) => matches(c, {...next, [key]: picked[key]}))) next[key] = picked[key];
    }
    setSel(next);
    setResult(null);
    setAttempted(false);
  }

  function changeStudent(value) {
    setStudentKey(value);
    setSel({});
    setResult(null);
    setAttempted(false);
  }

  // When a list has only one possible value, choose it for the person.
  useEffect(() => {
    if (!student || !combos.length) return;
    const next = {...sel};
    let changed = false;
    for (const key of FIELDS) {
      if (next[key]) continue;
      const options = optionsFor(key, next);
      if (options.length === 1) { next[key] = options[0]; changed = true; }
    }
    if (changed) setSel(next);
  }, [student, combos, sel]);

  const chosen = FIELDS.every((k) => sel[k]) ? combos.find((c) => matches(c, sel)) : null;

  async function submit(event) {
    event.preventDefault();
    setResult(null);
    setAttempted(true);
    const fail = (message) => setResult({ok: false, status: 0, data: message});
    if (!student) return fail('Please choose a student.');
    for (const key of FIELDS.filter((field) => field !== 'studyGroup')) {
      if (!sel[key]) return fail(`Please choose the ${LABELS[key].toLowerCase()}.`);
    }
    if (!sel.studyGroup) return;
    setConfirmation({student, selection: {...sel}});
  }

  async function save(target) {
    setBusy(true);
    try {
      const headers = {'Content-Type': 'application/json'};
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(`${root}/api/students/${encodeURIComponent(target.student.studentId)}/study-group`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({studyGroup: target.selection.studyGroup, academicYear: target.selection.academicYear, term: target.selection.term})
      });
      const type = response.headers.get('content-type') || '';
      const data = type.includes('application/json') ? await response.json() : await response.text();
      if (response.ok) {
        setSuccessVersion((value) => value + 1);
        setSuccess(`${target.student.fullName} was assigned to group ${target.selection.studyGroup}.`);
        await load();
        setSel({});
        setAttempted(false);
      } else {
        setResult({ok: false, status: response.status, data});
      }
    } catch (error) {
      setResult({ok: false, status: 0, data: error.message});
    } finally {
      setBusy(false);
    }
  }

  const studyGroupMissing = attempted && Boolean(student) && !sel.studyGroup;

  const select = (field) => {
    const showRequiredError = field === 'studyGroup' && studyGroupMissing;
    const errorId = `${id}-study-group-required`;
    return (
      <label className="form-field" key={field}>
        <span>{LABELS[field]}<i className="required-mark">Required</i></span>
        <select required value={sel[field] || ''} aria-invalid={showRequiredError || undefined}
          aria-describedby={showRequiredError ? errorId : undefined}
          onChange={(e) => changeField(field, e.target.value)} disabled={loading || !student || !combos.length}>
          <option value="">{!student ? 'Select a student first' : `Select ${LABELS[field].toLowerCase()}`}</option>
          {optionsFor(field).map((option) => <option key={option} value={option}>{field === 'studyGroup' ? `Group ${option}` : option}</option>)}
        </select>
        {showRequiredError && <small id={errorId} className="assign-group-field-error">This field is required</small>}
      </label>
    );
  };

  return (
    <>
    {showTitle && <div className="feature-view-head"><div><h1>Assign / reassign normal student</h1></div></div>}
    <article className="action-card assign-group-form">
      {success && <LoginSuccessToast key={successVersion} message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss student assignment notification"/>}
      {confirmation && <AccountStatusConfirmation
        message={`Are you sure you want to assign ${confirmation.student.fullName} to group ${confirmation.selection.studyGroup} for ${confirmation.selection.term} ${confirmation.selection.academicYear}?`}
        dismissLabel="Close student assignment confirmation"
        onCancel={() => setConfirmation(null)}
        onConfirm={() => { const target = confirmation; setConfirmation(null); save(target); }}
      />}

      {!loading && !loadError && !students.length && (
        <p className="muted">No normal students were found in the database.</p>
      )}
      {loadError && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div><b>{loadError}</b></div></div>}

      <form noValidate onSubmit={submit}>
        <div className="field-grid">
          <label className="form-field">
            <span>Student ID<i className="required-mark">Required</i></span>
            <select required value={studentKey} onChange={(e) => changeStudent(e.target.value)} disabled={loading}>
              <option value="">{loading ? 'Loading students…' : 'Select a student'}</option>
              {students.map((s) => <option key={s.id} value={s.studentId}>{s.studentId} — {s.fullName}</option>)}
            </select>
          </label>
          {select('term')}
          {select('academicYear')}
          {select('studyGroup')}
        </div>

        {student && (
          <p className="muted">
            {student.fullName} · {student.major} · semester {student.currentSemester} ·{' '}
            {student.studyGroup ? `currently in group ${student.studyGroup}` : 'not in a group yet'}
          </p>
        )}
        {student && !combos.length && !loading && (
          <p className="muted">No schedule group with sessions exists yet for {student.major} semester {student.currentSemester}. Create one first, then assign this student.</p>
        )}
        {chosen && <p className="muted">Courses in group {chosen.studyGroup}: {chosen.courses.join(', ')}</p>}

        <button className="action-submit" disabled={busy || loading}>{busy ? 'Please wait…' : 'Save changes'}</button>
      </form>
      <ResultPanel result={result} onPrint={null}/>
    </article>
    </>
  );
}