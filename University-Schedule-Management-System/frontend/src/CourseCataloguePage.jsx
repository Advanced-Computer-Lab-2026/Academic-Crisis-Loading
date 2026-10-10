import { useEffect, useState } from 'react';

const COURSE_TYPES = ['core', 'elective', 'huma'];
const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];

const codeOf = (p) => (p && typeof p === 'object' ? p.code || p._id : p);
const listText = (arr) => (Array.isArray(arr) ? arr.map(codeOf).join(', ') : '');
const display = (value) => (value === null || value === undefined || value === '' ? '-' : value);
const objectText = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  return Object.entries(value)
    .map(([key, val]) => `${key}: ${val}`)
    .join(', ');
};
const toArray = (text) =>
  String(text || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function editFormFrom(course) {
  return {
    name: course.name ?? '',
    creditHours: course.creditHours ?? '',
    courseType: course.courseType ?? '',
    faculty: course.faculty ?? '',
    majors: listText(course.majors),
    recommendedSemester: course.recommendedSemester ?? '',
    offeringSeasons: listText(course.offeringSeasons),
    prerequisites: listText(course.prerequisites)
  };
}

export default function CourseCataloguePage({ base, token }) {
  const api = base.replace(/\/$/, '');
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const [filters, setFilters] = useState({
    q: '',
    courseType: '',
    faculty: '',
    major: '',
    semester: '',
    season: ''
  });
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null); // { ok, text }
  const [editingCode, setEditingCode] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  async function load(currentFilters = filters) {
    setLoading(true);
    try {
      const query = new URLSearchParams();
      Object.entries(currentFilters).forEach(([k, v]) => {
        if (v !== '') query.set(k, v);
      });
      const res = await fetch(`${api}/api/courses${query.size ? `?${query}` : ''}`, {
        headers: authHeaders
      });
      const data = await res.json();
      if (!res.ok) {
        setCourses([]);
        setNotice({ ok: false, text: data.message || 'Could not load courses.' });
      } else {
        setCourses(Array.isArray(data.courses) ? data.courses : Array.isArray(data) ? data : []);
      }
    } catch (err) {
      setNotice({ ok: false, text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSearch(e) {
    e.preventDefault();
    setNotice(null);
    load();
  }

  function startEdit(course) {
    setNotice(null);
    setEditingCode(course.code);
    setForm(editFormFrom(course));
  }

  function cancelEdit() {
    setEditingCode(null);
    setForm(null);
  }

  async function saveEdit(e) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const body = {};
      if (form.name !== '') body.name = form.name;
      if (form.creditHours !== '') body.creditHours = Number(form.creditHours);
      if (form.courseType !== '') body.courseType = form.courseType;
      if (form.faculty !== '') body.faculty = form.faculty;
      if (form.recommendedSemester !== '') body.recommendedSemester = Number(form.recommendedSemester);
      body.majors = toArray(form.majors);
      body.offeringSeasons = toArray(form.offeringSeasons);
      body.prerequisites = toArray(form.prerequisites);

      const res = await fetch(`${api}/api/courses/${encodeURIComponent(editingCode)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setNotice({ ok: false, text: data.message || 'Could not update the course.' });
      } else {
        setNotice({ ok: true, text: `Course ${editingCode} updated.` });
        if (selectedCourse?.code === editingCode) setSelectedCourse(data.course);
        cancelEdit();
        load();
      }
    } catch (err) {
      setNotice({ ok: false, text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function removeCourse(course) {
    if (!window.confirm(`Delete ${course.code} – ${course.name}? This cannot be undone.`)) return;
    setNotice(null);
    try {
      const res = await fetch(`${api}/api/courses/${encodeURIComponent(course.code)}`, {
        method: 'DELETE',
        headers: authHeaders
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setNotice({ ok: false, text: data.message || 'Could not delete the course.' });
      } else {
        setNotice({ ok: true, text: `Course ${course.code} deleted.` });
        if (editingCode === course.code) cancelEdit();
        if (selectedCourse?.code === course.code) setSelectedCourse(null);
        load();
      }
    } catch (err) {
      setNotice({ ok: false, text: err.message });
    }
  }

  async function openCourseDetails(course) {
    const identifier = course.code || course.id;
    if (!identifier) return;

    setNotice(null);
    setSelectedCourse(course);
    setDetailsLoading(true);
    try {
      const res = await fetch(`${api}/api/courses/${encodeURIComponent(identifier)}`, {
        headers: authHeaders
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setNotice({ ok: false, text: data.message || 'Could not load the course details.' });
      } else {
        setSelectedCourse(data.course || course);
      }
    } catch (err) {
      setNotice({ ok: false, text: err.message });
    } finally {
      setDetailsLoading(false);
    }
  }

  function openCourseFromKeyboard(e, course) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openCourseDetails(course);
    }
  }

  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <article className="action-card">
      <div className="action-card-head">
        <div className="action-symbol">⌕</div>
        <div>
          <h2>Course catalogue</h2>
          <p>Search the catalogue, then edit or delete a course directly from the list.</p>
        </div>
      </div>

      <form onSubmit={onSearch}>
        <div className="field-grid">
          <label className="form-field">
            <span>Search</span>
            <input value={filters.q} onChange={setFilter('q')} />
          </label>
          <label className="form-field">
            <span>Course type</span>
            <select value={filters.courseType} onChange={setFilter('courseType')}>
              <option value="">Any</option>
              {COURSE_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Faculty</span>
            <input value={filters.faculty} onChange={setFilter('faculty')} />
          </label>
          <label className="form-field">
            <span>Major</span>
            <input value={filters.major} onChange={setFilter('major')} />
          </label>
          <label className="form-field">
            <span>Semester</span>
            <input value={filters.semester} onChange={setFilter('semester')} />
          </label>
          <label className="form-field">
            <span>Season</span>
            <select value={filters.season} onChange={setFilter('season')}>
              <option value="">Any</option>
              {SEASONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <button className="action-submit" disabled={loading}>
          {loading ? 'Please wait…' : 'Search'}
        </button>
      </form>

      {notice && (
        <div
          className={`notice ${notice.ok ? 'success-notice' : 'error-notice'}`}
          role={notice.ok ? 'status' : 'alert'}
        >
          <span className="notice-icon">{notice.ok ? '✓' : '!'}</span>
          <div>{notice.text}</div>
        </div>
      )}

      <div className="result-heading">
        <h3>Results</h3>
        <span>
          {courses.length} {courses.length === 1 ? 'course' : 'courses'}
        </span>
      </div>

      {selectedCourse && (
        <section className="action-card" style={{ marginTop: 16 }}>
          <div className="action-card-head">
            <div className="action-symbol">i</div>
            <div>
              <h2>{display(selectedCourse.code)} - {display(selectedCourse.name)}</h2>
              <p>{detailsLoading ? 'Loading course details...' : 'Course details from the catalogue.'}</p>
            </div>
            <button
              type="button"
              className="secondary-button"
              style={{ marginLeft: 'auto' }}
              onClick={() => setSelectedCourse(null)}
            >
              Close
            </button>
          </div>
          <div className="data-cards">
            <div className="data-card data-pair">
              <span>Code</span>
              <b>{display(selectedCourse.code)}</b>
            </div>
            <div className="data-card data-pair">
              <span>Name</span>
              <b>{display(selectedCourse.name)}</b>
            </div>
            <div className="data-card data-pair">
              <span>Credit hours</span>
              <b>{display(selectedCourse.creditHours)}</b>
            </div>
            <div className="data-card data-pair">
              <span>Course type</span>
              <b>{display(selectedCourse.courseType)}</b>
            </div>
            <div className="data-card data-pair">
              <span>Faculty</span>
              <b>{display(selectedCourse.faculty)}</b>
            </div>
            <div className="data-card data-pair">
              <span>Majors</span>
              <b>{listText(selectedCourse.majors) || '-'}</b>
            </div>
            <div className="data-card data-pair">
              <span>Recommended semester</span>
              <b>{display(selectedCourse.recommendedSemester)}</b>
            </div>
            <div className="data-card data-pair">
              <span>Offering seasons</span>
              <b>{listText(selectedCourse.offeringSeasons) || '-'}</b>
            </div>
            <div className="data-card data-pair">
              <span>Prerequisites</span>
              <b>{listText(selectedCourse.prerequisites) || '-'}</b>
            </div>
            <div className="data-card data-pair">
              <span>Lecture hours</span>
              <b>{display(selectedCourse.lectureHours)}</b>
            </div>
            <div className="data-card data-pair">
              <span>Tutorial hours</span>
              <b>{display(selectedCourse.tutorialHours)}</b>
            </div>
            <div className="data-card data-pair">
              <span>Lab hours</span>
              <b>{display(selectedCourse.labHours)}</b>
            </div>
            {objectText(selectedCourse.recommendedSemesterByMajor) && (
              <div className="data-card data-pair">
                <span>Recommended semester by major</span>
                <b>{objectText(selectedCourse.recommendedSemesterByMajor)}</b>
              </div>
            )}
          </div>
        </section>
      )}

      {courses.length === 0 && !loading ? (
        <p className="muted">No courses match your search.</p>
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Credit hours</th>
                <th>Type</th>
                <th>Faculty</th>
                <th>Majors</th>
                <th>Semester</th>
                <th>Offering seasons</th>
                <th>Prerequisites</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((c) => (
                <tr
                  key={c._id || c.code}
                  tabIndex={0}
                  onClick={() => openCourseDetails(c)}
                  onKeyDown={(e) => openCourseFromKeyboard(e, c)}
                  style={{ cursor: 'pointer' }}
                >
                  <td>{c.code}</td>
                  <td>{c.name}</td>
                  <td>{c.creditHours ?? '—'}</td>
                  <td>{c.courseType ?? '—'}</td>
                  <td>{c.faculty ?? '—'}</td>
                  <td>{listText(c.majors) || '—'}</td>
                  <td>{c.recommendedSemester ?? '—'}</td>
                  <td>{listText(c.offeringSeasons) || '-'}</td>
                  <td>{listText(c.prerequisites) || '-'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startEdit(c);
                      }}
                    >
                      Edit
                    </button>{' '}
                    <button
                      type="button"
                      className="secondary-button danger-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeCourse(c);
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editingCode && form && (
        <form onSubmit={saveEdit} className="action-card" style={{ marginTop: 16 }}>
          <div className="action-card-head">
            <div className="action-symbol">＋</div>
            <div>
              <h2>Edit {editingCode}</h2>
              <p>The course code cannot be changed. Separate lists with commas.</p>
            </div>
          </div>

          <div className="field-grid">
            <label className="form-field">
              <span>Course name</span>
              <input value={form.name} onChange={setField('name')} />
            </label>
            <label className="form-field">
              <span>Credit hours</span>
              <input type="number" value={form.creditHours} onChange={setField('creditHours')} />
            </label>
            <label className="form-field">
              <span>Course type</span>
              <select value={form.courseType} onChange={setField('courseType')}>
                <option value="">Choose an option</option>
                {COURSE_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Faculty</span>
              <input value={form.faculty} onChange={setField('faculty')} />
            </label>
            <label className="form-field">
              <span>Majors</span>
              <input value={form.majors} onChange={setField('majors')} />
            </label>
            <label className="form-field">
              <span>Recommended semester</span>
              <input
                type="number"
                value={form.recommendedSemester}
                onChange={setField('recommendedSemester')}
              />
            </label>
            <label className="form-field">
              <span>Offering seasons</span>
              <input value={form.offeringSeasons} onChange={setField('offeringSeasons')} />
            </label>
            <label className="form-field">
              <span>Prerequisites</span>
              <input value={form.prerequisites} onChange={setField('prerequisites')} />
            </label>
          </div>

          <button className="action-submit" disabled={saving}>
            {saving ? 'Please wait…' : 'Save changes'}
          </button>{' '}
          <button type="button" className="secondary-button" onClick={cancelEdit}>
            Cancel
          </button>
        </form>
      )}
    </article>
  );
}
