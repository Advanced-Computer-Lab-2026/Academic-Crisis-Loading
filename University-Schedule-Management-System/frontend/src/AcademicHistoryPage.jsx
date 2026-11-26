import { Directory, DetailHead, Loading, PageHead, initialsOf, useEnhanced } from './Enhanced.jsx';

import { useEffect, useMemo, useRef, useState } from 'react';

import SearchBar from './SearchBar.jsx';

import { Icon } from './CourseHubParts.jsx';

import { AcBanner, AcCourse, AcEmpty, AcError, AcTiles } from './AcademicParts.jsx';
import { MandatoryCourseCandidates } from './MandatoryCoursesPage.jsx';



const EMPTY_HISTORY = {

  completedCourses: [],

  currentCourses: [],

  remainingCourses: []

};



function courseTitle(course) {

  return course.name || course.title || 'Untitled course';

}



function courseCode(course) {

  return course.code || course.courseCode || 'Course code unavailable';

}



function courseCredits(course) {

  return course.creditHours ?? 0;

}



function CourseList({ courses, type }) {

  if (!courses.length) {

    return <div className="history-empty">No {type.toLowerCase()} courses to display.</div>;

  }



  return (

    <div className="history-course-list">

      {courses.map((course, index) => (

        <article

          className="history-course"

          key={`${course.code || course.courseCode || course.name || type}-${index}`}

        >

          <div className="history-course-main">

            <span className="history-course-code">{courseCode(course)}</span>

            <h3>{courseTitle(course)}</h3>

          </div>

          <div className="history-course-credit">

            <b>{courseCredits(course)}</b>

            <span>credits</span>

          </div>

          {type === 'Completed' && (

            <div className="history-course-grade">

              <span>Grade</span>

              <b>{course.grade || '—'}</b>

            </div>

          )}

          {type === 'Remaining' && (

            <div className="history-course-details">

              <div>

                <span>Prerequisites</span>

                <b>

                  {Array.isArray(course.prerequisites) && course.prerequisites.length

                    ? course.prerequisites.join(', ')

                    : 'None listed'}

                </b>

              </div>

              <div>

                <span>Offering season</span>

                <b>{course.offeringSeason || 'Not specified'}</b>

              </div>

            </div>

          )}

        </article>

      ))}

    </div>

  );

}



function HistorySection({ title, description, courses, type, collapsible = false }) {

  const [open, setOpen] = useState(!collapsible);

  const credits = courses.reduce(

    (sum, course) => sum + (Number(course.creditHours) || 0),

    0

  );



  return (

    <section className={`history-section history-${type.toLowerCase()}`}>

      <header className="history-section-heading">

        <div>

          <h2>{title}</h2>



        </div>

        <span>

          {courses.length} {courses.length === 1 ? 'course' : 'courses'}

          <i aria-hidden="true">·</i>

          {credits} credits

        </span>

        {collapsible && <button type="button" className="history-section-toggle" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${title}`} onClick={() => setOpen(value => !value)}><svg className={open ? 'is-open' : ''} width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>}

      </header>

      {open && <CourseList courses={courses} type={type} />}

    </section>

  );

}



// The record on the enhanced pages: who, the numbers, and one group of courses at a time.

function AcademicRecord({ history, selfView, base, token, mandatoryStudentCode }) {

  const groups = [

    ['Completed', 'Completed courses', history.completedCourses, 'check', 'green'],

    ['Current', 'Current courses', history.currentCourses, 'clock', 'blue'],

    ['Remaining', 'Remaining courses', history.remainingCourses, 'layers', 'amber'],

    ...(mandatoryStudentCode ? [['Mandatory', 'Mandatory courses', null, 'book', 'red']] : [])

  ];

  const [type, setType] = useState('Completed');

  const [courseQuery, setCourseQuery] = useState('');

  const [courseSort, setCourseSort] = useState('name');

  const count = courses => `${courses.length} ${courses.length === 1 ? 'course' : 'courses'} · ${courses.reduce((sum, course) => sum + (Number(course.creditHours) || 0), 0)} credits`;

  const [selectedType, title, selectedCourses] = groups.find(group => group[0] === type);

  const courses = selectedCourses || [];

  const isMandatory = selectedType === 'Mandatory';

  const advisor = history.advisor?.name || history.advisor?.fullName;

  const allCourses = [...history.completedCourses, ...history.currentCourses, ...history.remainingCourses];

  const completedCredits = history.completedCourses.reduce((sum, course) => sum + (Number(course.creditHours) || 0), 0);

  const currentCredits = history.currentCourses.reduce((sum, course) => sum + (Number(course.creditHours) || 0), 0);

  const remainingCredits = history.remainingCourses.reduce((sum, course) => sum + (Number(course.creditHours) || 0), 0);

  const totalCredits = Number(history.degreeCredits || history.totalDegreeCredits) || completedCredits + currentCredits + remainingCredits;

  const progress = totalCredits ? Math.round((completedCredits / totalCredits) * 100) : 0;

  const visibleCourses = courses.filter(course => !courseQuery.trim() || [course.code, course.courseCode, course.name, course.title, course.grade]

    .some(value => String(value || '').toLowerCase().includes(courseQuery.trim().toLowerCase())))

    .slice().sort((a, b) => {

      if (courseSort === 'name') return courseTitle(a).localeCompare(courseTitle(b));

      if (courseSort === 'credits') return (Number(b.creditHours) || 0) - (Number(a.creditHours) || 0);

      if (courseSort === 'grade') return String(a.grade || '').localeCompare(String(b.grade || ''));

      return courseCode(a).localeCompare(courseCode(b));

    });

  const person = history.advisor?.email && <a className="ac-glass" href={`mailto:${history.advisor.email}`} aria-label={`Email ${advisor || 'advisor'}`}>

    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>Email

  </a>;

  return <div className="ac-page">

    {selfView ? <AcBanner mark={initialsOf(history.student?.name || history.student?.fullName)} kicker="ADVISING STUDENT" title={history.student?.name || history.student?.fullName || 'Student'}

      sub={<>{history.student?.studentId || 'Student ID unavailable'}{history.student?.email ? ` · ${history.student.email}` : ''}</>}>{person}</AcBanner>

      : <AcBanner mark={initialsOf(advisor || 'Not assigned')} kicker="ADVISOR" title={advisor || 'Not assigned'} sub={history.advisor?.email}>{person}</AcBanner>}

    <AcTiles label="Academic summary" items={[['cap', 'Major', history.major || 'Not specified', 'violet'], ['chart', 'GPA', history.gpa ?? '—', 'blue'], ['clock', 'Completed hours', history.completedHours ?? 0, 'green'], ['calendar', 'Current semester', history.currentSemester || 'Not specified', 'amber']]}/>

      <section className="ac-progress" aria-label="Degree progress">
        <div className="ac-progress-head"><div><h3>Degree progress</h3><p>{completedCredits} of {totalCredits} credits · {allCourses.length} courses in total</p></div><strong>{progress}%</strong></div>
        <div className="ac-progress-bar" role="img" aria-label={`${progress}% complete`}>
          <span className="is-completed" style={{ flexBasis: `${totalCredits ? completedCredits / totalCredits * 100 : 0}%` }} />
          <span className="is-current" style={{ flexBasis: `${totalCredits ? currentCredits / totalCredits * 100 : 0}%` }} />
          <span className="is-remaining" style={{ flexBasis: `${totalCredits ? remainingCredits / totalCredits * 100 : 0}%` }} />
        </div>
        <div className="ac-progress-legend"><span className="is-completed">Completed {completedCredits}</span><span className="is-current">Current {currentCredits}</span><span className="is-remaining">Remaining {remainingCredits}</span></div>
      </section>
      <div className={`ac-choices${mandatoryStudentCode ? ' has-mandatory' : ''}`} role="group" aria-label="Courses">
        {groups.map(([key, name, list, icon, tone]) => (
          <button type="button" key={key} className={`ac-choice is-${tone}`} aria-pressed={type === key} onClick={() => setType(key)}>
            <span aria-hidden="true"><Icon name={icon} size={21} /></span>
            <div><b>{name}</b><small>{key === 'Mandatory' ? 'Mandatory course candidates' : count(list)}</small></div>
          </button>
        ))}
      </div>
      <section className="ac-panel" key={type} aria-label={title}>
        <header className="ac-panel-head"><h3>{title}</h3><span>{isMandatory ? 'Mandatory course candidates' : count(courses)}</span></header>
        {isMandatory ? (
          <MandatoryCourseCandidates base={base} token={token} studentCode={mandatoryStudentCode} />
        ) : (
          <>
            <div className="ac-course-controls">
              <label className="ac-course-search">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
                <input value={courseQuery} onChange={event => setCourseQuery(event.target.value)} placeholder="Search courses" aria-label="Search courses" />
              </label>
              <label className="ac-course-sort">
                <span className="sr-only">Sort courses</span>
                <select data-native-select value={courseSort} onChange={event => setCourseSort(event.target.value)} aria-label="Sort courses">
                  <option value="code">Sort: Code</option><option value="name">Sort: Name</option><option value="credits">Sort: Credits</option><option value="grade">Sort: Grade</option>
                </select>
                <svg className="ac-sort-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </label>
            </div>
            {visibleCourses.length ? (
              <div className="ac-courses">{visibleCourses.map((course, index) => (
                <AcCourse key={`${courseCode(course)}-${index}`} code={courseCode(course)} name={courseTitle(course)} credits={`${courseCredits(course)} credits`}
                  grade={type === 'Completed' ? course.grade || '' : undefined}
                  facts={type === 'Remaining' ? [['layers', 'Prerequisites', Array.isArray(course.prerequisites) && course.prerequisites.length ? course.prerequisites.join(', ') : 'None listed'], ['calendar', 'Offering season', course.offeringSeason || 'Not specified']] : []} />
              ))}</div>
            ) : <AcEmpty icon="book" title={courses.length ? 'No courses match your search.' : `No ${type.toLowerCase()} courses to display.`} />}
          </>
        )}
      </section>

    </div>;
}


export default function AcademicHistoryPage({ base, token, user, selfView = false, initialStudentId = null, studentId = '', initialStudent = null }) {

  const enhanced = useEnhanced();

  const root = String(base || '').replace(/\/$/, '');

  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const [history, setHistory] = useState(null);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState('');

  const [students, setStudents] = useState([]);

  const [query, setQuery] = useState('');

  const [selected, setSelected] = useState(null);

  const [studentsLoading, setStudentsLoading] = useState(!selfView);

  const [studentsError, setStudentsError] = useState('');

  const latest = useRef(0);

  const staffView = ['advisor', 'coordinator'].includes(String(user?.role || '').replace(/_/g, '-'));

  const selectedStudent = initialStudent || students.find((item) =>

    String(item.studentId) === String(studentId) ||

    String(item.id || item._id || '') === String(studentId)

  );

  const selectedStudentCode = selectedStudent?.studentId || '';



  // Staff pick from the advising students stored in the database.

  useEffect(() => {

    if (selfView) return undefined;

    let cancelled = false;

    fetch(`${root}/api/students?studentType=advising`, { headers })

      .then(async (response) => {

        const data = await response.json();

        if (!response.ok) throw new Error(data.message || 'Could not load the advising students.');

        if (!cancelled) setStudents((data.students || []).filter((s) => s.studentId && s.accountStatus !== 'inactive'));

      })

      .catch((e) => { if (!cancelled) setStudentsError(e.message); })

      .finally(() => { if (!cancelled) setStudentsLoading(false); });

    return () => { cancelled = true; };

  }, [selfView, base, token]);



  useEffect(() => {

    if (selfView || (!studentId && !initialStudent) || (!initialStudent && studentsLoading) || !selectedStudent) return;

    const id = String(selectedStudentCode);

    setQuery(id);

    if (String(selected?.studentId) !== id) openStudent(selectedStudent);

  }, [selfView, studentId, initialStudent, studentsLoading, selectedStudent, selectedStudentCode, selected]);



  async function loadHistory(reference) {

    const id = String(reference || '').trim();

    if (!id) {

      setError('Enter a student ID to view academic history.');

      return;

    }

    const n = ++latest.current;

    setLoading(true);

    setError('');

    setHistory(null);

    try {

      const response = await fetch(`${root}/api/users/${encodeURIComponent(id)}/academic-history`, { headers });

      const data = await response.json();

      if (!response.ok) throw new Error(data.message || 'We couldn’t load academic history. Please try again.');

      if (n === latest.current) setHistory({ ...EMPTY_HISTORY, ...data.academicHistory });

    } catch (requestError) {

      if (n === latest.current) setError(requestError.message);

    } finally {

      if (n === latest.current) setLoading(false);

    }

  }



  useEffect(() => {

    if (!selfView) return;

    if (user?.id) {

      loadHistory(user.id);

    } else {

      setError('Your account ID is unavailable. Sign out and sign in again to load your academic history.');

    }

  }, [selfView, user?.id, base, token]);



  const name = (s) => s.fullName || s.name || s.email || s.studentId || 'Student';

  const visible = useMemo(() => {

    const q = query.trim().toLowerCase();

    return students

      .filter((s) => studentId

        ? Boolean(selectedStudentCode) && String(s.studentId) === String(selectedStudentCode)

        : !q || [s.fullName, s.name, s.email, s.studentId].some((v) => String(v || '').toLowerCase().includes(q)))

      .sort((a, b) => name(a).localeCompare(name(b)));

  }, [query, students, studentId, selectedStudentCode]);



  function openStudent(s) { setSelected(s); loadHistory(s.studentId); }

  // Opened from another page for one student: show that student straight away.

  const openedFor = useRef(null);

  useEffect(() => {

    if (!initialStudentId || openedFor.current === initialStudentId || !students.length) return;

    const match = students.find((s) => String(s.studentId) === String(initialStudentId) || String(s.id) === String(initialStudentId));

    if (match) { openedFor.current = initialStudentId; openStudent(match); }

  }, [initialStudentId, students]);

  const hoverTimer = useRef(0);

  const leaveTimer = useRef(0);

  useEffect(() => () => { clearTimeout(hoverTimer.current); clearTimeout(leaveTimer.current); }, []);

  function closePanel() { latest.current++; setSelected(null); setHistory(null); setError(''); setLoading(false); }

  // The card opens when the mouse is over a row and closes when the mouse leaves the results and the card.

  function peek(s) {

    clearTimeout(leaveTimer.current);

    clearTimeout(hoverTimer.current);

    if (s.studentId !== selected?.studentId) hoverTimer.current = setTimeout(() => openStudent(s), 120);

  }

  const layoutHover = {

    onMouseEnter: () => clearTimeout(leaveTimer.current),

    onMouseLeave: () => { clearTimeout(hoverTimer.current); leaveTimer.current = setTimeout(closePanel, 250); }

  };



  const initials = (history?.student?.name || '?')

    .split(/\s+/)

    .slice(0, 2)

    .map((part) => part[0])

    .join('')

    .toUpperCase();



  const details = <>

    {loading && (

      <Loading label={`Loading ${selfView ? 'your ' : ''}academic history…`}><div className="history-loading" role="status">

        <span className="transcript-spinner" />

        Loading {selfView ? 'your ' : ''}academic history…

      </div></Loading>

    )}



    {error && (

      <div className="notice error-notice history-error" role="alert">

        <span className="notice-icon">!</span>

        <div>{error}</div>

      </div>

    )}



    {history && (

      <div className="history-record">

        <section className="history-profile">

          {selfView && (

            <div className="history-student">

              <span className="history-avatar">{initials}</span>

              <div>

                <span className="history-label">ADVISING STUDENT</span>

                <h2>{history.student?.name || history.student?.fullName || 'Student'}</h2>

                <p>

                  {history.student?.studentId || 'Student ID unavailable'}

                  {history.student?.email ? ` · ${history.student.email}` : ''}

                </p>

              </div>

            </div>

          )}

          <div className="history-advisor">

            <span className="history-label">ADVISOR</span>

            <b>{history.advisor?.name || history.advisor?.fullName || 'Not assigned'}</b>

            {history.advisor?.email && <small>{history.advisor.email}</small>}

          </div>

        </section>



        <section className="history-metrics" aria-label="Academic summary">

          <div><span>Major</span><b>{history.major || 'Not specified'}</b></div>

          <div><span>GPA</span><b>{history.gpa ?? '—'}</b></div>

          <div><span>Completed hours</span><b>{history.completedHours ?? 0}</b></div>

          <div><span>Current semester</span><b>{history.currentSemester || 'Not specified'}</b></div>

        </section>



        <HistorySection

          title="Completed courses"

          description="Courses completed and grades earned"

          courses={history.completedCourses}

          type="Completed"

          collapsible={staffView || selfView}

        />

        <HistorySection

          title="Current courses"

          description="Courses in progress this semester"

          courses={history.currentCourses}

          type="Current"

          collapsible={staffView || selfView}

        />

        <HistorySection

          title="Remaining courses"

          description="Courses still required to complete the degree"

          courses={history.remainingCourses}

          type="Remaining"

          collapsible={staffView || selfView}

        />

      </div>

    )}

  </>;



  const record = <>

    {loading && <Loading label={`Loading ${selfView ? 'your ' : ''}academic history…`}/>}

    {error && <AcError onRetry={selfView && user?.id ? () => loadHistory(user.id) : selected ? () => loadHistory(selected.studentId) : undefined}>{error}</AcError>}

    {history && <AcademicRecord history={history} selfView={selfView} base={base} token={token} mandatoryStudentCode={selfView ? '' : selectedStudentCode || history.student?.studentId || ''}/>}

  </>;

  if (enhanced && selfView) return <section className="academic-history-page eh-page">{record}</section>;

  if (enhanced && selectedStudentCode) return <section className="academic-history-page eh-page">

    <div className="admin-directory-content" aria-busy={loading}>

      {!selected && !loading && !history && !error ? <Loading label="Loading academic history…"/> : record}

    </div>

  </section>;

  if (enhanced) return (

    <section className="academic-history-page eh-page">

      <PageHead title="Academic history"/>

      <SearchBar value={query} onChange={setQuery} ariaLabel="Search students" placeholder="Search by student name, GUC email or ID"/>

      <Directory label="Students" head={`${visible.length} ${visible.length === 1 ? 'student' : 'students'}`} loading={studentsLoading} loadingLabel="Loading students…" error={studentsError}

        empty={students.length ? 'No students match your search.' : 'No advising students were found.'} columns={['Student', 'Student ID', 'GUC email']} template="minmax(240px, 1.3fr) minmax(120px, .7fr) minmax(220px, 1.3fr)"

        rows={visible.map(s => ({ id: s.studentId, student: s, name: name(s), sub: s.studentId, cells: [s.studentId, s.email || '—'], label: `View academic history of ${name(s)}` }))}

        selectedId={selected?.studentId} onSelect={row => openStudent(row.student)} onDeselect={closePanel} detailLabel="Academic history"

        detail={selected && <>

          <DetailHead name={name(selected)} kicker="ACADEMIC HISTORY" sub={`${selected.studentId} · ${selected.email || '—'}`} onClose={closePanel}/>

          <div className="admin-directory-content" aria-busy={loading}>{record}</div>

        </>}/>

    </section>

  );



  return (

    <section className="academic-history-page">

      <div className="feature-view-head">

        <div>

          <div className="breadcrumb">

            University services <span>›</span> Academic history

          </div>

          <h1>{selfView ? 'My academic history' : 'Academic history'}</h1>

        </div>

        <span className="status-chip">Academic records</span>

      </div>



      {selfView ? details : <>

        <div className="ssl-search gp-form sb-host">

          <SearchBar value={query} onChange={setQuery} ariaLabel="Search students" placeholder="Search by student name, GUC email or ID" />

        </div>



        <div className={`ssl-layout${selected ? ' has-panel' : ''}`} {...layoutHover}>

        <div className="ssl-results">

          {studentsError && <div className="notice error-notice history-error" role="alert"><span className="notice-icon">!</span><div>{studentsError}</div></div>}

          <div className="gp-summary">

            <b>Results</b>

            <span role="status">{studentsLoading ? 'Loading students…' : `${visible.length} ${visible.length === 1 ? 'student' : 'students'} · hover a row to open it`}</span>

          </div>

          {!studentsLoading && visible.length === 0 ? (

            <div className="gp-empty">{students.length ? 'No students match your search.' : 'No advising students were found.'}</div>

          ) : (

            <div className="data-table-wrap ssl-scroll">

              <table className="data-table gp-table">

                <thead><tr><th>Student</th><th className="ssl-extra">GUC email</th></tr></thead>

                <tbody>

                  {visible.map((s) => (

                    <tr key={s.id || s.studentId} className="ssl-tr" aria-selected={selected?.studentId === s.studentId}

                      onMouseEnter={() => peek(s)} onFocus={() => peek(s)} onClick={() => { clearTimeout(hoverTimer.current); if (selected?.studentId === s.studentId) closePanel(); else openStudent(s); }}>

                      <td><button type="button" className="ssl-name" aria-label={`View academic history of ${name(s)}`}>{name(s)}</button><small>{s.studentId}</small></td>

                      <td className="ssl-extra">{s.email || '—'}</td>

                    </tr>

                  ))}

                </tbody>

              </table>

            </div>

          )}

        </div>



        {selected && (

          <aside className="ssl-panel" aria-label={`Academic history of ${name(selected)}`} onKeyDown={(e) => { if (e.key === 'Escape') closePanel(); }}>

            <div className="ssl-panel-head">

              <div><h2>{name(selected)}</h2><p>{selected.studentId} · {selected.email || '—'}</p></div>

              <button type="button" className="ssl-close" onClick={closePanel} aria-label="Close details" title="Close">

                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>

              </button>

            </div>

            {details}

          </aside>

        )}

      </div>

      </>}

    </section>

  );

}
