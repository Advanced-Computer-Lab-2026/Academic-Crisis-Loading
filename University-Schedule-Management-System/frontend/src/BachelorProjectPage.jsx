import {
  DetailHead,
  DetailSection,
  Directory,
  PageHead,
  useEnhanced,
} from './Enhanced.jsx';

import SearchBar from './SearchBar.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './bachelor-project-page.css';

// The two terms accepted by bachelorProjectController.js.
const TERMS = [
  ['Winter', 'The project runs in the winter term.'],
  ['Spring', 'The project runs in the spring term.'],
];

const RULES = [
  'The project is added as extra hours, on top of the student’s allowance.',
  'Alongside it the student may take at most 4 other courses: 2 core and 2 humanities.',
  'If the student has a draft schedule for that term, the project is added to it as well.',
];

const SORTS = [
  ['name', 'Sort: Name'],
  ['id', 'Sort: Student ID'],
  ['semester', 'Sort: Semester'],
];

const Check = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

const Info = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);

export default function BachelorProjectPage({
  base,
  token,
  role,
  studentId = '',
}) {
  const enhanced = useEnhanced();
  const [search, setSearch] = useState(studentId || '');
  const [students, setStudents] = useState([]);
  const [addedIds, setAddedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [student, setStudent] = useState(null);
  const [term, setTerm] = useState('');
  const [confirmation, setConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [addErrorToast, setAddErrorToast] = useState('');
  const [sort, setSort] = useState('name');
  const [result, setResult] = useState(null);

  const requestId = useRef(0);
  const autoOpenedStudentId = useRef('');
  const normalizedBase = String(base || '').replace(/\/$/, '');

  const load = useCallback(
    async (query = search) => {
      const request = ++requestId.current;
      setLoading(true);
      setError('');

      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('search', query.trim());

        const response = await fetch(
          `${normalizedBase}/api/advising-summary?${params.toString()}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          },
        );

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(data.message || 'Could not load eligible students.');
        }

        if (request !== requestId.current) return;

        const rows = (data.students || []).filter(
          item =>
            item.bachelorProject?.eligible &&
            !addedIds.includes(String(item.id)) &&
            (!studentId || String(item.studentId) === String(studentId)),
        );

        setStudents(rows);
      } catch (err) {
        if (request === requestId.current) {
          setError(err.message || 'Could not load eligible students.');
        }
      } finally {
        if (request === requestId.current) setLoading(false);
      }
    },
    [addedIds, normalizedBase, search, token, studentId],
  );

  // When opened from a student-specific hub link, prefill the search field.
  useEffect(() => {
    setSearch(studentId || '');
  }, [studentId]);

  useEffect(() => {
    const timer = window.setTimeout(() => load(search), search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [search, load]);

  // Automatically open the student passed by the parent, once loaded.
  useEffect(() => {
    const id = String(studentId || '');

    if (!id) {
      autoOpenedStudentId.current = '';
      return;
    }

    if (loading || autoOpenedStudentId.current === id) return;

    const match = students.find(
      item => String(item.studentId) === id,
    );

    if (!match) return;

    autoOpenedStudentId.current = id;
    setStudent(match);
    setTerm('');
    setConfirmation(false);
    setResult(null);
  }, [loading, studentId, students]);

  function openTermPanel(target) {
    setStudent(target);
    setTerm('');
    setConfirmation(false);
    setError('');
    setAddErrorToast('');
    setResult(null);
  }

  function closeDetails() {
    if (busy) return;
    setStudent(null);
    setResult(null);
    setAddErrorToast('');
  }

  function closeTermPanel() {
    if (busy) return;
    setStudent(null);
    setTerm('');
    setConfirmation(false);
    setResult(null);
  }

  async function addProject() {
    if (!student || !term || busy) return;

    setBusy(true);
    setError('');
    setAddErrorToast('');

    try {
      const response = await fetch(
        `${normalizedBase}/api/schedule-draft/${encodeURIComponent(
          student.studentId,
        )}/bachelor-project`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ season: term }),
        },
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || 'Could not add the bachelor project.');
      }

      setConfirmation(false);
      setAddedIds(current => [...current, String(student.id)]);
      setStudents(current =>
        current.filter(item => String(item.id) !== String(student.id)),
      );

      const message =
        data.message ||
        `Bachelor project added for ${student.fullName} in ${term}.`;

      setToast(message);

      if (enhanced) {
        setResult({ ...data, message, term });
      } else {
        setStudent(null);
        setTerm('');
      }
    } catch (err) {
      setConfirmation(false);
      setAddErrorToast(
        err.message || 'Could not add the bachelor project.',
      );
    } finally {
      setBusy(false);
    }
  }

  const sorted = useMemo(
    () =>
      [...students].sort((a, b) => {
        if (sort === 'semester') {
          const difference =
            (Number(a.currentSemester) || 0) -
            (Number(b.currentSemester) || 0);
          if (difference) return difference;
        }

        const key = item =>
          String(
            sort === 'id'
              ? item.studentId || ''
              : item.fullName || '',
          );

        return key(a).localeCompare(key(b), undefined, {
          numeric: true,
        });
      }),
    [students, sort],
  );

  const termPanel = student && (
    <section
      className="bachelor-term-panel"
      aria-labelledby="bachelor-term-title"
    >
      <header>
        <div>
          <span>ADD BACHELOR PROJECT</span>
          <h2 id="bachelor-term-title">Choose a term</h2>
          <p>
            {student.fullName} · {student.studentId}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close"
          disabled={busy}
          onClick={closeTermPanel}
        >
          ×
        </button>
      </header>

      {confirmation ? (
        <div
          className="bachelor-project-confirm-step"
          role="group"
          aria-label="Confirm bachelor project"
        >
          <p>
            Are you sure you want to add the bachelor project to{' '}
            <b>{student.fullName}</b> for <b>{term}</b>?
          </p>
          <footer>
            <button
              type="button"
              className="quiet-button"
              disabled={busy}
              onClick={() => setConfirmation(false)}
            >
              Back
            </button>
            <button
              type="button"
              className="action-submit"
              disabled={busy}
              onClick={addProject}
            >
              {busy ? 'Adding…' : 'Add bachelor project'}
            </button>
          </footer>
        </div>
      ) : (
        <form
          onSubmit={event => {
            event.preventDefault();
            if (term) setConfirmation(true);
          }}
        >
          <label className="form-field">
            <span>
              Term <i className="required-mark">Required</i>
            </span>
            <select
              required
              value={term}
              onChange={event => setTerm(event.target.value)}
            >
              <option value="">Choose a term</option>
              <option value="Winter">Winter</option>
              <option value="Spring">Spring</option>
            </select>
          </label>
          <footer>
            <button
              type="button"
              className="quiet-button"
              disabled={busy}
              onClick={closeTermPanel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="action-submit"
              disabled={busy || !term}
            >
              Continue
            </button>
          </footer>
        </form>
      )}
    </section>
  );

  // Enhanced directory layout.
  if (enhanced) {
    const eligibility = student?.bachelorProject || {};
    const failedCourses = Array.isArray(eligibility.failedCourses)
      ? eligibility.failedCourses.length
      : 0;

    const detail = student ? (
      <>
        <DetailHead
          name={student.fullName}
          kicker="BACHELOR PROJECT"
          sub={student.email || 'No university email'}
          onClose={closeDetails}
          closeLabel="Close student details"
        />

        <div className="admin-directory-content">
          {result ? (
            <section
              className="admin-directory-info-section bp-done"
              role="status"
            >
              <span className="bp-done-icon">
                <Check />
              </span>
              <h3>Bachelor project added</h3>
              <p>{result.message}</p>
              <dl>
                <div>
                  <dt>Course</dt>
                  <dd>
                    {result.project
                      ? `${result.project.code} · ${result.project.name}`
                      : 'Bachelor project'}
                  </dd>
                </div>
                <div>
                  <dt>Term</dt>
                  <dd>
                    {result.project
                      ? `${result.project.term} ${result.project.academicYear}`
                      : result.term}
                  </dd>
                </div>
                <div>
                  <dt>Draft schedule</dt>
                  <dd>
                    {result.addedToDraft
                      ? 'Updated too'
                      : 'No draft for this term'}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                className="secondary-button"
                onClick={closeDetails}
              >
                Done
              </button>
            </section>
          ) : (
            <section className="admin-directory-info-section bp-add">
              <h3>Add the bachelor project</h3>
              <form
                onSubmit={event => {
                  event.preventDefault();
                  if (term) setConfirmation(true);
                }}
              >
                <fieldset className="bp-terms" disabled={busy}>
                  <legend>1. Choose the term</legend>
                  {TERMS.map(([value, note]) => (
                    <label
                      key={value}
                      className={`bp-term${
                        term === value ? ' is-selected' : ''
                      }`}
                    >
                      <input
                        type="radio"
                        name="bachelor-term"
                        value={value}
                        checked={term === value}
                        onChange={() => setTerm(value)}
                      />
                      <span className="bp-term-mark" aria-hidden="true">
                        {value[0]}
                      </span>
                      <span>
                        <b>{value}</b>
                        <small>{note}</small>
                      </span>
                      <span className="bp-term-tick" aria-hidden="true">
                        <Check />
                      </span>
                    </label>
                  ))}
                </fieldset>

                <div className="bp-rules">
                  <span>
                    <Info />
                  </span>
                  <div>
                    <b>2. Check the rules</b>
                    <ul>
                      {RULES.map(rule => (
                        <li key={rule}>{rule}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {addErrorToast && (
                  <p className="bp-error" role="alert">
                    {addErrorToast}
                  </p>
                )}

                {confirmation && (
                  <p className="bp-confirm-text" role="status">
                    Confirm adding the bachelor project for {term}?
                  </p>
                )}

                <div className="bp-actions">
                  {confirmation ? (
                    <>
                      <button
                        type="button"
                        className="action-submit"
                        disabled={busy}
                        onClick={addProject}
                      >
                        {busy ? 'Adding…' : 'Confirm and add'}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy}
                        onClick={() => setConfirmation(false)}
                      >
                        Back
                      </button>
                    </>
                  ) : (
                    <button
                      type="submit"
                      className="action-submit"
                      disabled={busy || !term}
                    >
                      {term ? `Continue with ${term}` : 'Choose a term first'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={closeDetails}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </section>
          )}

          <DetailSection
            title="Student information"
            fields={[
              ['Student ID', student.studentId],
              ['Major', student.major],
              ['Current semester', student.currentSemester],
              ['GPA', student.gpa],
              ['Academic standing', student.academicStanding],
              ['Advising reason', student.advisingReason],
            ]}
          />

          <DetailSection
            title="Eligibility"
            aside={
              <span className="admin-directory-badge green">Eligible</span>
            }
          >
            <ul className="bp-checks">
              <li>
                <Check />
                <span>
                  <b>English courses</b>
                  All completed
                </span>
              </li>
              <li>
                <Check />
                <span>
                  <b>Semesters 1–6</b>
                  Every course taken
                </span>
              </li>
              <li>
                <Check />
                <span>
                  <b>Failed courses (semesters 1–6)</b>
                  {failedCourses} of at most 2
                </span>
              </li>
            </ul>
          </DetailSection>
        </div>
      </>
    ) : null;

    return (
      <section className="eh-page bachelor-project-page">
        {toast && (
          <LoginSuccessToast
            key={toast}
            topLayer
            message={toast}
            onDismiss={() => setToast('')}
            dismissLabel="Dismiss bachelor project confirmation"
          />
        )}

        {addErrorToast && (
          <ErrorToast
            key={addErrorToast}
            message={addErrorToast}
            onDismiss={() => setAddErrorToast('')}
          />
        )}

        <PageHead title="Add bachelor project" />

        <SearchBar
          value={search}
          onChange={setSearch}
          onSubmit={value => load(value)}
          disabled={false}
          ariaLabel="Search eligible students"
          placeholder="Search by student name, GUC email or ID"
        />

        <Directory
          label="Eligible students"
          detailLabel="Student details"
          className="bp-directory"
          head={`${students.length} eligible ${
            students.length === 1 ? 'student' : 'students'
          }`}
          actions={
            students.length > 1 && (
              <label>
                <span className="admin-directory-sr">Sort students</span>
                <select
                  data-native-select
                  value={sort}
                  onChange={event => setSort(event.target.value)}
                >
                  {SORTS.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )
          }
          loading={loading}
          loadingLabel="Loading eligible students…"
          error={error && !student ? error : ''}
          onRetry={() => load(search)}
          empty={
            <>
              <b>No eligible students found.</b>{' '}
              {search
                ? 'Try a different name, email, or student ID.'
                : role === 'advisor'
                  ? 'There are currently no eligible students assigned to your advising list.'
                  : 'There are currently no students who meet the bachelor-project requirements.'}
            </>
          }
          columns={['Student', 'Student ID', 'Major', 'Semester', 'Status']}
          template="minmax(230px, 1.6fr) minmax(120px, .8fr) minmax(130px, .9fr) minmax(80px, .55fr) minmax(150px, 1fr)"
          rows={sorted.map(item => ({
            id: item.id,
            name: item.fullName,
            sub: item.studentId,
            label: `Show ${item.fullName}`,
            cells: [
              item.studentId || '—',
              item.major || '—',
              item.currentSemester ?? '—',
            ],
            badge: ['Eligible', 'green'],
          }))}
          selectedId={student?.id}
          onSelect={row => {
            const next = students.find(
              item => String(item.id) === String(row.id),
            );
            if (next && String(next.id) !== String(student?.id)) {
              openTermPanel(next);
            }
          }}
          detail={detail}
        />
      </section>
    );
  }

  // Classic layout.
  return (
    <section className="feature-view bachelor-project-page">
      {toast && (
        <LoginSuccessToast
          key={toast}
          message={toast}
          onDismiss={() => setToast('')}
          dismissLabel="Dismiss bachelor project confirmation"
        />
      )}

      {addErrorToast && (
        <ErrorToast
          key={addErrorToast}
          message={addErrorToast}
          onDismiss={() => setAddErrorToast('')}
          dismissLabel="Dismiss bachelor project error"
        />
      )}

      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">
            University services › Add bachelor project
          </div>
          <h1>Add bachelor project</h1>
        </div>
        <span className="status-chip">Available</span>
      </div>

      <div className="ssl-search gp-form sb-host">
        <SearchBar
          value={search}
          onChange={setSearch}
          onSubmit={value => load(value)}
          disabled={false}
          ariaLabel="Search eligible students"
          placeholder="Search by student name, GUC email or ID"
        />
      </div>

      <div
        className={`bachelor-inline-layout${student ? ' has-detail' : ''}`}
      >
        <article className="action-card bachelor-project-browser">
          <div className="transcript-staff-search-head">
            <div>
              <h2>Eligible students</h2>
            </div>
            <span>
              {students.length}{' '}
              {students.length === 1 ? 'student' : 'students'}
            </span>
          </div>

          {error && !student && (
            <div
              className="notice error-notice bachelor-page-notice"
              role="alert"
            >
              <span className="notice-icon">!</span>
              <div>{error}</div>
            </div>
          )}

          {loading && !students.length && (
            <div className="workflow-state">
              Loading eligible students…
            </div>
          )}

          {!loading && !error && !students.length && (
            <div className="empty-feature bachelor-empty">
              <div className="empty-icon">i</div>
              <div>
                <b>No eligible students found</b>
                <p>
                  {search
                    ? 'Try a different name, email, or student ID.'
                    : role === 'advisor'
                      ? 'There are currently no eligible students assigned to your advising list.'
                      : 'There are currently no students who meet the bachelor-project requirements.'}
                </p>
              </div>
            </div>
          )}

          {!!students.length && (
            <div className="bachelor-eligible-list">
              {sorted.map(item => (
                <article
                  className="bachelor-eligible-row"
                  key={item.id}
                >
                  <div
                    className="bachelor-eligible-avatar"
                    aria-hidden="true"
                  >
                    {String(item.fullName || 'S')
                      .split(/\s+/)
                      .slice(0, 2)
                      .map(part => part[0])
                      .join('')
                      .toUpperCase()}
                  </div>

                  <div className="bachelor-eligible-info">
                    <strong>{item.fullName}</strong>
                    <span>
                      {item.studentId} ·{' '}
                      {item.email || 'No university email'}
                    </span>
                    <small>
                      {item.advisingReason || 'No advising reason recorded'}
                      {item.major ? ` · ${item.major}` : ''}
                    </small>
                  </div>

                  <span className="bachelor-eligible-badge">
                    Eligible
                  </span>

                  <button
                    type="button"
                    className="action-submit bachelor-add-button"
                    onClick={() => openTermPanel(item)}
                  >
                    Add bachelor project
                  </button>
                </article>
              ))}
            </div>
          )}
        </article>

        {termPanel && (
          <aside
            className="bachelor-term-side-panel"
            aria-label="Add bachelor project"
          >
            {termPanel}
          </aside>
        )}
      </div>
    </section>
  );
}
