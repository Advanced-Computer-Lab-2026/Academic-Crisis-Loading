import { Directory, DetailHead, FieldError, Loading, PageHead, initialsOf, useEnhanced } from './Enhanced.jsx';

import SearchBar from './SearchBar.jsx';

import ErrorDialog from './ErrorDialog.jsx';

import { Icon } from './CourseHubParts.jsx';

import { AcBanner, AcEmpty, AcError, AcTiles, gradeTone } from './AcademicParts.jsx';

import { useEffect, useMemo, useRef, useState } from 'react';



async function getData(url, token) {

  const response = await fetch(url, {

    headers: token ? { Authorization: `Bearer ${token}` } : {}

  });

  const data = await response.json();

  if (!response.ok) {

    throw Error(data.message || 'We couldn’t load the transcript. Check the student ID and try again.');

  }

  return data;

}



async function downloadRenderedTranscript(element, filename) {

  await document.fonts?.ready;

  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([

    import('html2canvas'),

    import('jspdf')

  ]);

  const canvas = await html2canvas(element, {

    backgroundColor: '#ffffff',

    scale: 2,

    useCORS: true,

    logging: false,

    width: element.scrollWidth,

    height: element.scrollHeight

  });

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });

  const margin = 8;

  const pageWidth = pdf.internal.pageSize.getWidth() - margin * 2;

  const pageHeight = pdf.internal.pageSize.getHeight() - margin * 2;

  const renderedHeight = canvas.height * pageWidth / canvas.width;

  const sourcePageHeight = Math.floor(canvas.height * pageHeight / renderedHeight);

  let sourceY = 0;

  let page = 0;

  while (sourceY < canvas.height) {

    const sliceHeight = Math.min(sourcePageHeight, canvas.height - sourceY);

    const pageCanvas = document.createElement('canvas');

    pageCanvas.width = canvas.width;

    pageCanvas.height = sliceHeight;

    pageCanvas.getContext('2d').drawImage(canvas, 0, sourceY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);

    if (page > 0) pdf.addPage();

    pdf.addImage(pageCanvas.toDataURL('image/png'), 'PNG', margin, margin, pageWidth, sliceHeight * pageWidth / canvas.width);

    sourceY += sliceHeight;

    page += 1;

  }

  pdf.save(filename);

}



function TranscriptDocument({ transcript, student, studentId, action }) {

  const enhanced = useEnhanced();

  const courses = useMemo(

    () => transcript?.terms?.flatMap(term =>

      (term.results || []).map(result => ({ ...result, term: term.term }))

    ) || [],

    [transcript]

  );

  const totalCredits = courses.reduce((sum, course) => sum + (Number(course.credits) || 0), 0);

  const name = student?.name || student?.fullName || 'Student';

  const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();



  if (enhanced) return <article className="transcript-document tx-doc">

    <AcBanner icon="file" kicker="UNIVERSITY RECORD" title="Academic Transcript">

      <div className="transcript-year-badge"><span>ACADEMIC YEAR</span><b>{transcript.academicYear}</b></div>

      {action}

    </AcBanner>

    <section className="tx-student">

      <span aria-hidden="true">{initialsOf(name)}</span>

      <div><small>STUDENT</small><b>{name}</b></div>

      <div><small>STUDENT ID</small><b>{student?.studentId || studentId}</b></div>

      <div><small>UNIVERSITY EMAIL</small><b>{student?.email || '—'}</b></div>

    </section>

    <AcTiles items={[['calendar', 'Terms recorded', transcript.terms?.length || 0, 'violet'], ['book', 'Courses completed', courses.length, 'blue'], ['cap', 'Credits earned', totalCredits, 'green']]}/>

    <div className="tx-terms">{(transcript.terms || []).map((term, index) => <section className="tx-term" key={`${term.term}-${index}`}>

      <header><span className="tx-index">{String(index + 1).padStart(2, '0')}</span><h3>{term.term}</h3><span>{term.results?.length || 0} {(term.results?.length || 0) === 1 ? 'course' : 'courses'}</span></header>

      {term.results?.length ? <div className="tx-table"><table>

        <thead><tr><th scope="col">Course</th><th scope="col">Course title</th><th scope="col">Credits</th><th scope="col">Grade</th></tr></thead>

        <tbody>{term.results.map((result, row) => <tr key={`${result.courseCode}-${row}`}><td><span className="ac-code">{result.courseCode}</span></td><td>{result.courseName}</td><td data-label="Credits">{result.credits}</td><td><span className={`ac-grade is-${gradeTone(result.grade)}`}>{result.grade}</span></td></tr>)}</tbody>

      </table></div> : <p className="tx-none">No course results recorded for this term.</p>}

    </section>)}</div>

    <div className="tx-foot"><span>Academic records</span><span>{transcript.academicYear} · {student?.studentId || studentId}</span></div>

  </article>;



  return (

    <article className="transcript-document">

      <header className="transcript-banner">

        <div>

          <div className="transcript-kicker">UNIVERSITY RECORD</div>

          <h2>Academic Transcript</h2>



        </div>

        <div className="transcript-year-badge">

          <span>ACADEMIC YEAR</span>

          <b>{transcript.academicYear}</b>

        </div>

      </header>

      <section className="transcript-student">

        <div className="transcript-student-mark">{initials || '?'}</div>

        <div className="transcript-student-name">

          <span>STUDENT</span>

          <h3>{name}</h3>

        </div>

        <div className="transcript-student-id">

          <span>STUDENT ID</span>

          <b>{student?.studentId || studentId}</b>

        </div>

        <div className="transcript-student-email">

          <span>UNIVERSITY EMAIL</span>

          <b>{student?.email || '—'}</b>

        </div>

      </section>

      <section className="transcript-summary">

        <div><span>Terms recorded</span><b>{transcript.terms?.length || 0}</b></div>

        <div><span>Courses completed</span><b>{courses.length}</b></div>

        <div><span>Credits earned</span><b>{totalCredits}</b></div>

      </section>

      <div className="transcript-terms">

        {(transcript.terms || []).map((term, index) => (

          <section className="transcript-term" key={`${term.term}-${index}`}>

            <header>

              <div>

                <span className="term-index">{String(index + 1).padStart(2, '0')}</span>

                <h3>{term.term}</h3>

              </div>

              <span>{term.results?.length || 0} {(term.results?.length || 0) === 1 ? 'course' : 'courses'}</span>

            </header>

            {term.results?.length ? (

              <div className="transcript-table-wrap">

                <table className="transcript-table">

                  <thead><tr><th>Course</th><th>Course title</th><th>Credits</th><th>Grade</th></tr></thead>

                  <tbody>

                    {term.results.map((result, rowIndex) => (

                      <tr key={`${result.courseCode}-${rowIndex}`}>

                        <td><span className="course-code">{result.courseCode}</span></td>

                        <td>{result.courseName}</td>

                        <td>{result.credits}</td>

                        <td><span className="grade-pill">{result.grade}</span></td>

                      </tr>

                    ))}

                  </tbody>

                </table>

              </div>

            ) : <p className="transcript-empty-term">No course results recorded for this term.</p>}

          </section>

        ))}

      </div>

      <footer className="transcript-footer">

        <span>Academic records</span>

        <span>{transcript.academicYear} · {student?.studentId || studentId}</span>

      </footer>

    </article>

  );

}



function TranscriptOverview({ student, overview, loading, error, onViewYear, onDownload, downloading }) {

  if (loading) return <Loading rows={3} label="Loading transcript overview…"/>;

  if (error) return <AcError>{error}</AcError>;

  if (!overview?.years?.length) return <AcEmpty icon="file" title="No academic years to show."/>;

  const maxCredits = Math.max(...overview.years.map(year => year.credits), 1);

  return <div className="tx-overview">

    <AcTiles items={[

      ['calendar', 'Academic years', overview.years.length, 'violet'],

      ['chart', 'Cumulative GPA', overview.gpa ?? '—', 'blue'],

      ['cap', 'Credits earned', overview.totalCredits, 'green']

    ]}/>

    <div className="tx-overview-heading"><h2>Academic years</h2><button type="button" className="tx-overview-download" onClick={onDownload} disabled={downloading || !overview.fullTranscript}>

      <Icon name="download" size={19}/>{downloading ? 'Preparing PDF…' : 'Full transcript (PDF)'}

    </button></div>

    {overview.years.map((year, index) => <article className={`tx-overview-year${index === 0 ? ' is-current' : ''}`} key={year.academicYear}>

      <span className="tx-overview-year-icon"><Icon name="calendar" size={25}/></span>

      <div className="tx-overview-year-copy"><div className="tx-overview-year-title"><h3>{year.academicYear}</h3>{index === 0 && <span>Current year</span>}</div>

        <p>{year.terms.length} {year.terms.length === 1 ? 'term' : 'terms'} · {year.courseCount} courses · {year.credits} credits{year.seasons.length ? ` · ${year.seasons.join(' · ')}` : ''}</p>

      </div>

      <button type="button" className="tx-overview-view" onClick={() => onViewYear(student, year.academicYear)}>View transcript<Icon name="arrow" size={19}/></button>

    </article>)}

    <section className="tx-overview-chart" aria-label="Credits earned per year">

      <h3>Credits earned per year</h3>

      {overview.years.map(year => <div className="tx-overview-bar-row" key={year.academicYear}>

        <b>{year.academicYear}</b><span className="tx-overview-track"><i style={{ width: `${year.credits / maxCredits * 100}%` }}/></span><strong>{year.credits} credits</strong>

      </div>)}

      <p>Total {overview.totalCredits} credits across {overview.courseCount} completed courses</p>

    </section>

    {overview.fullTranscript && <div className="tx-overview-print" aria-hidden="true"><TranscriptDocument transcript={overview.fullTranscript} student={student} studentId={student.studentId}/></div>}

  </div>;

}



function StaffTranscriptBrowser({ base, token, user, studentId = '' }) {

  const enhanced = useEnhanced();

  const [openId, setOpenId] = useState(null); // student whose years are listed (enhanced layout)

  const [students, setStudents] = useState([]);

  const [studentsLoading, setStudentsLoading] = useState(true);

  const [studentsError, setStudentsError] = useState('');

  const [search, setSearch] = useState('');

  const [expanded, setExpanded] = useState({});

  const [yearsByStudent, setYearsByStudent] = useState({});

  const [yearsLoading, setYearsLoading] = useState({});

  const [overviewByStudent, setOverviewByStudent] = useState({});

  const [overviewLoading, setOverviewLoading] = useState({});

  const [overviewErrors, setOverviewErrors] = useState({});

  const [modal, setModal] = useState(null);

  const [downloading, setDownloading] = useState(false);

  const [downloadingFull, setDownloadingFull] = useState(false);

  const [downloadError, setDownloadError] = useState('');

  const modalRequest = useRef(0);

  const transcriptDocumentRef = useRef(null);

  const root = base.replace(/\/$/, '');

  const selectedStudent = students.find(student =>

    String(student.studentId) === String(studentId) ||

    String(student.id || student._id || '') === String(studentId)

  );



  useEffect(() => {

    modalRequest.current += 1;

    setModal(null);

    setDownloadError('');

  }, [studentId]);



  useEffect(() => {

    let cancelled = false;

    async function loadStudents() {

      setStudentsLoading(true);

      setStudentsError('');

      try {

        const data = await getData(`${root}/api/students?studentType=advising`, token);

        if (!cancelled) setStudents((data.students || []).filter(student => student.studentId && student.accountStatus !== 'inactive'));

      } catch (requestError) {

        if (!cancelled) setStudentsError(requestError.message);

      } finally {

        if (!cancelled) setStudentsLoading(false);

      }

    }

    loadStudents();

    return () => { cancelled = true; };

  }, [root, token]);



  useEffect(() => {

    if (!studentId || studentsLoading || !selectedStudent) return undefined;

    const id = String(selectedStudent.studentId);

    setSearch(id);

    setOpenId(id);

    setExpanded(current => ({ ...current, [id]: true }));

    if (Object.hasOwn(yearsByStudent, id)) return undefined;



    let active = true;

    setYearsLoading(current => ({ ...current, [id]: true }));

    getData(`${root}/api/transcripts/years?studentId=${encodeURIComponent(id)}`, token)

      .then(data => {

        if (active) setYearsByStudent(current => ({ ...current, [id]: data.academicYears || [] }));

      })

      .catch(requestError => {

        if (active) setYearsByStudent(current => ({ ...current, [id]: { error: requestError.message } }));

      })

      .finally(() => {

        if (active) setYearsLoading(current => ({ ...current, [id]: false }));

      });

    return () => { active = false; };

  }, [studentId, studentsLoading, selectedStudent, root, token, yearsByStudent]);



  const filteredStudents = useMemo(() => {

    const query = search.trim().toLocaleLowerCase();

    if (studentId) {

      return selectedStudent ? [selectedStudent] : [];

    }

    if (!query) return students;

    return students.filter(student => [student.fullName, student.name, student.email, student.studentId]

      .some(value => String(value || '').toLocaleLowerCase().includes(query)));

  }, [students, search, studentId, selectedStudent]);



  async function toggleStudent(student) {

    const id = student.studentId;

    const opening = !expanded[id];

    setExpanded(current => ({ ...current, [id]: opening }));

    if (!opening || Object.hasOwn(overviewByStudent, id)) return;

    setYearsLoading(current => ({ ...current, [id]: true }));

    setOverviewLoading(current => ({ ...current, [id]: true }));

    setOverviewErrors(current => ({ ...current, [id]: '' }));

    try {

      const data = await getData(`${root}/api/transcripts/years?studentId=${encodeURIComponent(id)}`, token);

      const academicYears = data.academicYears || [];

      setYearsByStudent(current => ({ ...current, [id]: academicYears }));

      if (!academicYears.length) {

        setOverviewByStudent(current => ({ ...current, [id]: { years: [], totalCredits: 0, courseCount: 0, gpa: student.gpa ?? null } }));

        return;

      }

      const [transcriptResults, historyResult] = await Promise.all([

        Promise.allSettled(academicYears.map(academicYear => getData(`${root}/api/transcripts?studentId=${encodeURIComponent(id)}&academicYear=${encodeURIComponent(academicYear)}`, token))),

        getData(`${root}/api/users/${encodeURIComponent(id)}/academic-history`, token).catch(() => null)

      ]);

      const years = academicYears.map((academicYear, index) => {

        const result = transcriptResults[index];

        const transcript = result.status === 'fulfilled' ? (result.value.transcript || result.value) : null;

        const terms = transcript?.terms || [];

        const results = terms.flatMap(term => term.results || []);

        return {

          academicYear,

          transcript,

          terms,

          courseCount: results.length,

          credits: results.reduce((sum, course) => sum + (Number(course.credits) || 0), 0),

          seasons: [...new Set(terms.map(term => String(term.term || '').trim()).filter(Boolean))]

        };

      });

      const totalCredits = years.reduce((sum, year) => sum + year.credits, 0);

      const courseCount = years.reduce((sum, year) => sum + year.courseCount, 0);

      const allTerms = years.flatMap(year => year.terms.map(term => ({ ...term, term: `${term.term} · ${year.academicYear}` })));

      const history = historyResult?.academicHistory;

      setOverviewByStudent(current => ({ ...current, [id]: {

        years,

        totalCredits,

        courseCount,

        gpa: history?.gpa ?? student.gpa ?? null,

        fullTranscript: { academicYear: 'Full transcript', terms: allTerms, student: data.student }

      } }));

    } catch (requestError) {

      setYearsByStudent(current => ({ ...current, [id]: { error: requestError.message } }));

      setOverviewErrors(current => ({ ...current, [id]: requestError.message }));

    } finally {

      setYearsLoading(current => ({ ...current, [id]: false }));

      setOverviewLoading(current => ({ ...current, [id]: false }));

    }

  }



  async function openTranscript(student, academicYear) {

    const requestId = ++modalRequest.current;

    setDownloadError('');

    setModal({ student, academicYear, transcript: null, loading: true, error: '' });

    try {

      const data = await getData(`${root}/api/transcripts?studentId=${encodeURIComponent(student.studentId)}&academicYear=${encodeURIComponent(academicYear)}`, token);

      if (modalRequest.current === requestId) setModal({ student: data.transcript?.student || student, academicYear, transcript: data.transcript || data, loading: false, error: '' });

    } catch (requestError) {

      if (modalRequest.current === requestId) setModal({ student, academicYear, transcript: null, loading: false, error: requestError.message });

    }

  }



  function closeModal() {

    modalRequest.current += 1;

    setModal(null);

    setDownloadError('');

  }

  const backToTranscriptList = enhanced && <button type="button" className="ac-glass" aria-label="Back to transcript list" title="Back to transcript list" onClick={closeModal}>

    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>

  </button>;



  async function downloadTranscript() {

    const documentElement = transcriptDocumentRef.current;

    if (!modal || !documentElement) return;

    setDownloading(true);

    setDownloadError('');

    try {

      const safeStudentId = String(modal.student.studentId || 'student').replace(/[^A-Za-z0-9-]/g, '-');

      const safeYear = String(modal.academicYear).replace(/[^A-Za-z0-9-]/g, '-');

      await downloadRenderedTranscript(documentElement, `transcript-${safeStudentId}-${safeYear}.pdf`);

    } catch (requestError) {

      setDownloadError(requestError.message);

    } finally {

      setDownloading(false);

    }

  }



  async function downloadFullTranscript(student) {

    const overview = overviewByStudent[student.studentId];

    const documentElement = document.querySelector('.tx-overview-print .transcript-document');

    if (!overview?.fullTranscript || !documentElement) return;

    setDownloadingFull(true);

    setDownloadError('');

    try {

      const safeStudentId = String(student.studentId || 'student').replace(/[^A-Za-z0-9-]/g, '-');

      await downloadRenderedTranscript(documentElement, `transcript-${safeStudentId}-full.pdf`);

    } catch (requestError) {

      setDownloadError(requestError.message);

    } finally {

      setDownloadingFull(false);

    }

  }



  useEffect(() => {

    if (!modal) return undefined;

    const onKeyDown = event => { if (event.key === 'Escape') closeModal(); };

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);

  }, [modal]);

  if (studentId) {

    const academicYears = selectedStudent && yearsByStudent[selectedStudent.studentId];

    return <section className={`transcript-page transcript-staff-page transcript-full-page${enhanced ? ' eh-page' : ''}`}>

      <header className="feature-view-head">

        <div>

          <div className="breadcrumb">University services <span>›</span> Academic records</div>

          <h1>Academic transcript</h1>

        </div>

      </header>



      <section className="transcript-year-picker" aria-labelledby="transcript-year-picker-title">

        <h2 id="transcript-year-picker-title">Select an academic year</h2>

        {studentsLoading

          ? <div className="transcript-student-state" role="status"><span className="transcript-spinner" />Loading academic years…</div>

          : studentsError

            ? <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{studentsError}</div></div>

            : !selectedStudent

              ? <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>The selected advising student could not be found.</div></div>

              : yearsLoading[selectedStudent.studentId]

                ? <div className="transcript-student-state" role="status"><span className="transcript-spinner" />Loading academic years…</div>

                : academicYears?.error

                  ? <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{academicYears.error}</div></div>

                  : academicYears?.length

                    ? <div className="transcript-inline-years" role="group" aria-label="Available academic years">

                        {academicYears.map(academicYear => {

                          const isSelected = modal?.academicYear === academicYear;

                          return <button key={academicYear} type="button" className={isSelected ? 'primary-button' : 'quiet-button'}

                            aria-pressed={isSelected} aria-label={`Show transcript for ${academicYear}`}

                            onClick={() => openTranscript(selectedStudent, academicYear)}>{academicYear}</button>;

                        })}

                      </div>

                    : <div className="transcript-student-state">No transcripts are available for this student.</div>}

      </section>



      {modal && selectedStudent && <section className="transcript-inline-view" aria-live="polite">

        {modal.transcript && <header className="feature-view-head">

          <h2>{modal.academicYear} transcript</h2>

          <button className="action-submit" type="button" onClick={downloadTranscript} disabled={downloading}>

            {downloading ? 'Preparing PDF…' : 'Download as PDF'}

          </button>

        </header>}

        {downloadError && <div className="transcript-download-error" role="alert">{downloadError}</div>}

        {modal.loading

          ? <div className="transcript-student-state" role="status"><span className="transcript-spinner" />Loading transcript…</div>

          : modal.error

            ? <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{modal.error}</div></div>

            : <div ref={transcriptDocumentRef} className="transcript-full-page-document">

                <TranscriptDocument transcript={modal.transcript} student={modal.student} studentId={modal.student.studentId} action={backToTranscriptList}/>

              </div>}

      </section>}

    </section>;

  }



  if (modal) return <section className={`transcript-page transcript-staff-page transcript-full-page${enhanced ? ' eh-page' : ''}`}>

    <header className="feature-view-head">

      <div>

        <div className="breadcrumb">University services <span>›</span> Academic records</div>

        <h1>Academic transcript · {modal.academicYear}</h1>

      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>

        <button type="button" className="secondary-button" onClick={closeModal}>Back to academic years</button>

        <button className="action-submit" type="button" onClick={downloadTranscript} disabled={!modal.transcript || downloading}>

          {downloading ? 'Preparing PDF…' : 'Download as PDF'}

        </button>

      </div>

    </header>

    {/* Inside a section's tabs the page header above is hidden, so the way back is shown here. */}
    {enhanced && <button type="button" className="tx-back" onClick={closeModal}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>Back to academic years</button>}

    {downloadError && <div className="transcript-download-error" role="alert">{downloadError}</div>}

    {modal.loading

      ? <div className="transcript-student-state" role="status"><span className="transcript-spinner" />Loading transcript…</div>

      : modal.error

        ? <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{modal.error}</div></div>

        : <div ref={transcriptDocumentRef} className="transcript-full-page-document">

            <TranscriptDocument transcript={modal.transcript} student={modal.student} studentId={modal.student.studentId}
              action={enhanced && <button className="ac-glass" type="button" data-html2canvas-ignore onClick={downloadTranscript} disabled={downloading}><Icon name="download" size={18}/>{downloading ? 'Preparing PDF…' : 'Download PDF'}</button>}/>

          </div>}

  </section>;



  if (enhanced) {

    const open = filteredStudents.find(student => String(student.studentId) === String(openId));

    const openOverview = open && overviewByStudent[open.studentId];

    return <section className="transcript-page transcript-staff-page eh-page">

      <SearchBar value={search} onChange={setSearch} ariaLabel="Search students" placeholder="Search by student name, GUC email or ID"/>

      <Directory label="Student transcripts" head={`${filteredStudents.length} ${filteredStudents.length === 1 ? 'student' : 'students'}`} loading={studentsLoading} loadingLabel="Loading students…" error={studentsError}

        empty={search ? 'No students match your search.' : 'No advising students are available.'} columns={['Student', 'Student ID', 'GUC email']} template="minmax(240px, 1.3fr) minmax(120px, .7fr) minmax(220px, 1.3fr)"

        rows={filteredStudents.map(student => ({ id: String(student.studentId), student, name: student.fullName || student.name || 'Student', sub: student.studentId, cells: [student.studentId, student.email || '—'] }))}

        selectedId={openId} onSelect={row => { if (openId === row.id) { setOpenId(null); return; } setOpenId(row.id); if (!expanded[row.id]) toggleStudent(row.student); }} detailLabel="Transcripts of the student"

        detail={open && <>

          <DetailHead name={open.fullName || open.name || 'Student'} kicker="ACADEMIC TRANSCRIPT" sub={`${open.studentId}${open.email ? ` · ${open.email}` : ''}`} onClose={() => setOpenId(null)}/>

          <div className="admin-directory-content">

            {downloadError && !modal && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{downloadError}</div></div>}

            <TranscriptOverview student={open} overview={openOverview} loading={overviewLoading[open.studentId]} error={overviewErrors[open.studentId]}

              onViewYear={openTranscript} onDownload={() => downloadFullTranscript(open)} downloading={downloadingFull}/>

          </div>

        </>}/>

    </section>;

  }



  return (

    <section className="transcript-page transcript-staff-page">

      <div className="feature-view-head">

        <div><div className="breadcrumb">University services <span>›</span> Academic records</div><h1>Academic transcript</h1></div>

        <span className="status-chip">Academic records</span>

      </div>



      <div className="ssl-search gp-form sb-host">

        <SearchBar value={search} onChange={setSearch} ariaLabel="Search students" placeholder="Search by student name, GUC email or ID" />

      </div>



      <section className="transcript-search-card transcript-staff-browser">

        <div className="transcript-staff-search-head"><div><h2>Student transcripts</h2><p>Search for a student, expand their record, then choose an academic year.</p></div><span>{filteredStudents.length} {filteredStudents.length === 1 ? 'student' : 'students'}</span></div>

        {studentsError && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{studentsError}</div></div>}

        <div className="transcript-student-list">

          {studentsLoading ? <div className="transcript-student-state"><span className="transcript-spinner" />Loading students…</div>

            : filteredStudents.length ? filteredStudents.map(student => {

              const id = student.studentId;

              const studentYears = yearsByStudent[id];

              const initials = (student.fullName || student.name || 'Student').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

              return <article className={`transcript-student-row${expanded[id] ? ' is-expanded' : ''}`} key={student.id || id}>

                <button className="transcript-student-toggle" type="button" aria-expanded={Boolean(expanded[id])} onClick={() => toggleStudent(student)}>

                  <span className="transcript-student-avatar">{initials}</span>

                  <span className="transcript-student-primary"><b>{student.fullName || student.name || 'Student'}</b><small>{student.studentId}{student.email ? ` · ${student.email}` : ''}</small></span>

                  <span className={`transcript-student-chevron${expanded[id] ? ' is-open' : ''}`} aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></span>

                </button>

                {expanded[id] && <div className="transcript-student-years">

                  {yearsLoading[id] ? <div className="transcript-student-state"><span className="transcript-spinner" />Loading academic years…</div>

                    : studentYears?.error ? <div className="transcript-student-state transcript-student-error">{studentYears.error}</div>

                      : studentYears?.length ? studentYears.map(academicYear => <div className="transcript-academic-year" key={academicYear}><span>{academicYear}</span><button className="action-submit" type="button" onClick={() => openTranscript(student, academicYear)}>View transcript</button></div>)

                        : <div className="transcript-student-state">{studentYears ? 'No transcripts are available for this student.' : 'No academic years to show.'}</div>}

                </div>}

              </article>;

            }) : <div className="transcript-student-state">{search ? 'No students match your search.' : 'No advising students are available.'}</div>}

        </div>

      </section>



    </section>

  );

}



function TranscriptPageContent({ base, token, user, selfView = false, studentId: initialStudentId = '' }) {

  const enhanced = useEnhanced();

  const isStaff = ['advisor', 'coordinator'].includes(String(user?.role || '').replace(/_/g, '-'));

  const [mode, setMode] = useState('single');

  const [attempts, setAttempts] = useState(0);

  const [studentId, setStudentId] = useState(initialStudentId);

  const [students, setStudents] = useState([]);

  const [studentsLoading, setStudentsLoading] = useState(false);

  const [studentsError, setStudentsError] = useState('');



  // Staff pick from the advising students stored in the database.

  useEffect(() => {

    if (selfView) return undefined;

    let cancelled = false;

    async function loadStudents() {

      setStudentsLoading(true);

      setStudentsError('');

      try {

        const response = await fetch(

          `${base.replace(/\/$/, '')}/api/students?studentType=advising`,

          { headers: token ? { Authorization: `Bearer ${token}` } : {} }

        );

        const data = await response.json();

        if (!response.ok) throw new Error(data.message || 'Could not load the advising students.');

        if (!cancelled) {

          setStudents((data.students || []).filter((s) => s.studentId && s.accountStatus !== 'inactive'));

        }

      } catch (requestError) {

        if (!cancelled) setStudentsError(requestError.message);

      } finally {

        if (!cancelled) setStudentsLoading(false);

      }

    }

    loadStudents();

    return () => { cancelled = true; };

  }, [selfView, base, token]);



  const [student, setStudent] = useState(null);

  const [years, setYears] = useState([]);

  const [year, setYear] = useState('');

  const [transcript, setTranscript] = useState(null);

  const [bulkYears, setBulkYears] = useState([]);

  const [bulkYear, setBulkYear] = useState('');

  const [bulkTranscripts, setBulkTranscripts] = useState([]);

  const [bulkLoaded, setBulkLoaded] = useState(false);

  const [loadingYears, setLoadingYears] = useState(false);

  const [loadingTranscript, setLoadingTranscript] = useState(false);

  const [loadingBulkYears, setLoadingBulkYears] = useState(false);

  const [loadingBulk, setLoadingBulk] = useState(false);

  const [downloadingBulk, setDownloadingBulk] = useState(false);

  const [savingTranscript, setSavingTranscript] = useState(false);

  const [error, setError] = useState('');

  const root = base.replace(/\/$/, '');



  useEffect(() => {

    if (!selfView && initialStudentId) {

      setStudentId(initialStudentId);

      loadYears(initialStudentId);

    }

  }, [selfView, initialStudentId, root, token]);



  async function loadYears(id) {

    setLoadingYears(true);

    setError('');

    setStudent(null);

    setYears([]);

    setYear('');

    setTranscript(null);

    setStudentId(id);

    try {

      const data = await getData(

        `${root}/api/transcripts/years?studentId=${encodeURIComponent(id.trim())}`,

        token

      );

      setStudent(data.student);

      const availableYears = data.academicYears || [];

      setYears(availableYears);

      const latest = availableYears[0] || '';

      setYear(selfView ? '' : latest);

      if (!latest) {

        setError('No transcript years are available for this student.');

      }

    } catch (requestError) {

      setError(requestError.message);

    } finally {

      setLoadingYears(false);

      setLoadingTranscript(false);

    }

  }



  async function viewTranscript(event, selectedYear = year) {

    event?.preventDefault();

    if (!studentId.trim() || !selectedYear) {

      setError('This field is required');

      setAttempts(count => count + 1);

      return;

    }

    setLoadingTranscript(true);

    setError('');

    setTranscript(null);

    try {

      const data = await getData(

        `${root}/api/transcripts?studentId=${encodeURIComponent(studentId.trim())}&academicYear=${encodeURIComponent(selectedYear)}`,

        token

      );

      setTranscript(data.transcript || data);

      setStudent(data.transcript?.student || student);

    } catch (requestError) {

      setError(requestError.message);

    } finally {

      setLoadingTranscript(false);

    }

  }



  async function loadAllTranscripts(event) {

    event.preventDefault();

    if (!bulkYear) return;

    setLoadingBulk(true);

    setBulkTranscripts([]);

    setBulkLoaded(false);

    setError('');

    try {

      const data = await getData(

        `${root}/api/transcripts/all?academicYear=${encodeURIComponent(bulkYear)}`,

        token

      );

      setBulkTranscripts(data.transcripts || []);

      setBulkLoaded(true);

    } catch (requestError) {

      setError(requestError.message);

    } finally {

      setLoadingBulk(false);

    }

  }



  async function downloadAllTranscripts() {

    if (!bulkYear) return;

    setDownloadingBulk(true);

    setError('');

    try {

      const response = await fetch(

        `${root}/api/transcripts/all/pdf?academicYear=${encodeURIComponent(bulkYear)}`,

        { headers: token ? { Authorization: `Bearer ${token}` } : {} }

      );

      if (!response.ok) {

        const data = await response.json();

        throw Error(data.message || 'We couldn’t create the combined transcript PDF.');

      }

      const blob = await response.blob();

      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');

      link.href = url;

      link.download = `transcripts-${bulkYear}.pdf`;

      link.click();

      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    } catch (requestError) {

      setError(requestError.message);

    } finally {

      setDownloadingBulk(false);

    }

  }



  async function saveTranscriptPdf() {

    const documentElement = document.querySelector('.transcript-page-self .transcript-document');

    if (!transcript || !documentElement) return;

    setSavingTranscript(true);

    setError('');

    try {

      const safeStudentId = String(student?.studentId || studentId || 'student').replace(/[^A-Za-z0-9-]/g, '-');

      const safeYear = String(transcript.academicYear || year).replace(/[^A-Za-z0-9-]/g, '-');

      await downloadRenderedTranscript(documentElement, `transcript-${safeStudentId}-${safeYear}.pdf`);

    } catch (requestError) {

      setError(requestError.message || 'Could not save this transcript as a PDF.');

    } finally {

      setSavingTranscript(false);

    }

  }



  useEffect(() => {

    const ref = user?.studentId || user?.id;

    if (selfView && ref) loadYears(ref);

    else if (selfView) {

      setError('Your account ID is not available. Sign out and sign in again to load your transcript.');

    }

  }, [selfView, user?.studentId, user?.id, root, token]);



  useEffect(() => {

    if (!isStaff) return;

    let active = true;

    setLoadingBulkYears(true);

    getData(`${root}/api/transcripts/all/years`, token)

      .then(data => {

        if (!active) return;

        const availableYears = data.academicYears || [];

        setBulkYears(availableYears);

        setBulkYear(availableYears[0] || '');

      })

      .catch(requestError => {

        if (active) setError(requestError.message);

      })

      .finally(() => {

        if (active) setLoadingBulkYears(false);

      });

    return () => { active = false; };

  }, [isStaff, root, token]);



  const transcriptName = student?.name || student?.fullName || 'Student';



  // The student's own transcript on the enhanced page.

  if (enhanced && selfView) {

    const missing = error === 'This field is required';

    const ref = user?.studentId || user?.id;

    return <section className="transcript-page transcript-page-self eh-page">

      {loadingYears && <Loading rows={2} label="Loading your academic record…"/>}

      {years.length > 0 && <form className="ac-page" onSubmit={viewTranscript} noValidate>

        <section className="ac-panel ac-years">

          <span className="ac-years-icon" aria-hidden="true"><Icon name="calendar" size={22}/></span>

          <label className="form-field">

            <span>Academic year</span>

            <select required aria-invalid={missing && !year || undefined} value={year} disabled={loadingTranscript}

              onChange={event => { const value = event.target.value; setYear(value); setTranscript(null); setError(''); if (value) viewTranscript(null, value); }}>

              <option value="">Choose an academic year</option>

              {years.map(value => <option key={value} value={value}>{value}</option>)}

            </select>

            {missing && <FieldError key={attempts}>{error}</FieldError>}

          </label>

          <button className="primary-button" disabled={loadingTranscript}>{loadingTranscript ? 'Loading transcript…' : 'View transcript'}</button>

        </section>

      </form>}

      {error && !missing && (transcript ? <ErrorDialog message={error} onClose={() => setError('')}/> : <AcError onRetry={!ref ? undefined : year ? () => viewTranscript(null, year) : () => loadYears(ref)}>{error}</AcError>)}

      {loadingTranscript && <Loading rows={4} label="Loading transcript…"/>}

      {!transcript && !loadingTranscript && !loadingYears && years.length > 0 && (!error || missing) && <AcEmpty icon="file" title="Choose an academic year"/>}

      {transcript && <div className="ac-page"><TranscriptDocument transcript={transcript} student={student} studentId={studentId}

        action={<button className="ac-glass" type="button" data-html2canvas-ignore onClick={saveTranscriptPdf} disabled={savingTranscript}><Icon name="download" size={18}/>{savingTranscript ? 'Creating PDF…' : 'Download PDF'}</button>}/></div>}

    </section>;

  }



  return (

    <section className={`transcript-page${selfView ? ' transcript-page-self' : ''}`}>

      {!enhanced && <div className="feature-view-head">

        <div>

          <div className="breadcrumb">University services <span>›</span> Academic records</div>

          <h1>{selfView ? 'My transcript' : 'Academic transcript'}</h1>



        </div>

        {!selfView && <span className="status-chip">Academic records</span>}

      </div>}



      {isStaff && (

        <nav className="transcript-mode-tabs" aria-label="Transcript view">

          <button

            type="button"

            className={mode === 'single' ? 'active' : ''}

            aria-pressed={mode === 'single'}

            onClick={() => { setMode('single'); setError(''); }}

          >

            One student

          </button>

          <button

            type="button"

            className={mode === 'all' ? 'active' : ''}

            aria-pressed={mode === 'all'}

            onClick={() => { setMode('all'); setError(''); }}

          >

            All students by year

          </button>

        </nav>

      )}



      {(!isStaff || mode === 'single') && (

        <section className="transcript-search-card">

          {!selfView && (

            <>

              <div className="transcript-step">

                <span>1</span>

                <div><h2>Find a student</h2></div>

              </div>

              <form onSubmit={event => { event.preventDefault(); loadYears(studentId.trim()); }} className="transcript-search-form">

                <label className="form-field">

                  <span>University student ID<i className="required-mark">Required</i></span>

                  <select

              required

              value={studentId}

              onChange={(event) => setStudentId(event.target.value)}

              disabled={studentsLoading || Boolean(initialStudentId)}

            >

              <option value="">{studentsLoading ? 'Loading students…' : 'Select an advising student'}</option>

              {students.map((student) => (

                <option key={student.id || student.studentId} value={student.studentId}>

                  {student.studentId} — {student.fullName}

                </option>

              ))}

            </select>

                </label>

                <button className="action-submit" disabled={loadingYears}>

                  {loadingYears ? 'Searching…' : 'Find transcripts'}

                </button>

              </form>

            </>

          )}

          {selfView && loadingYears && <Loading rows={2} label="Loading your academic record…"><div className="self-transcript-status"><span className="transcript-spinner" />Loading your academic record…</div></Loading>}

          {!selfView && student && (

            <div className="student-found">

              <span className="student-avatar">{transcriptName.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>

              <div><b>{transcriptName}</b><small>{student.studentId || studentId} {student.email ? `· ${student.email}` : ''}</small></div>

              <span className="found-check">✓</span>

            </div>

          )}

          {years.length > 0 && (

            <form onSubmit={viewTranscript} className="transcript-year-form" noValidate>

              <label className="form-field">

                <span>Academic year<i className="required-mark">Required</i></span>

                <select

                  required

                  aria-invalid={Boolean(error && !year)}

                  value={year}

                  onChange={event => {

                    const selectedYear = event.target.value;

                    setYear(selectedYear);

                    setTranscript(null);

                    setError('');

                    if (selfView && selectedYear) viewTranscript(null, selectedYear);

                  }}

                >

                  {selfView && <option value="">Choose an academic year</option>}

                  {years.map(value => <option key={value} value={value}>{value}</option>)}

                </select>

                {error === 'This field is required' && <FieldError key={attempts}>{error}</FieldError>}

              </label>

              <button className="action-submit" disabled={loadingTranscript}>

                {loadingTranscript ? 'Loading transcript…' : 'View transcript'}

              </button>

            </form>

          )}

          {error && error !== 'This field is required' && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}

        </section>

      )}



      {isStaff && mode === 'all' && (

        <section className="transcript-search-card">

          <div className="transcript-step">

            <span>1</span>

            <div><h2>Choose an academic year</h2></div>

          </div>

          <form onSubmit={loadAllTranscripts} className="transcript-year-form transcript-bulk-form">

            <label className="form-field">

              <span>Academic year<i className="required-mark">Required</i></span>

              <select

                required

                value={bulkYear}

                onChange={event => {

                  setBulkYear(event.target.value);

                  setBulkTranscripts([]);

                  setBulkLoaded(false);

                }}

                disabled={loadingBulkYears || !bulkYears.length}

              >

                {bulkYears.length

                  ? bulkYears.map(value => <option key={value} value={value}>{value}</option>)

                  : <option value="">{loadingBulkYears ? 'Loading academic years…' : 'No transcript years available'}</option>}

              </select>

            </label>

            <button className="action-submit" disabled={loadingBulkYears || loadingBulk || !bulkYear}>

              {loadingBulk ? 'Loading transcripts…' : 'View all transcripts'}

            </button>

          </form>

          {bulkTranscripts.length > 0 && (

            <div className="transcript-bulk-actions">

              <span>{bulkTranscripts.length} student {bulkTranscripts.length === 1 ? 'transcript' : 'transcripts'} for {bulkYear}</span>

              <button className="action-submit" onClick={downloadAllTranscripts} disabled={downloadingBulk}>

                {downloadingBulk ? 'Preparing PDF…' : 'Download all as PDF'}

              </button>

            </div>

          )}

          {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}

        </section>

      )}



      {transcript && mode === 'single' && (

        <>

          {selfView && <div className="transcript-save-actions"><button className="quiet-button" type="button" onClick={saveTranscriptPdf} disabled={savingTranscript}>{savingTranscript ? 'Preparing PDF…' : 'Save as PDF'}</button></div>}

          <TranscriptDocument transcript={transcript} student={student} studentId={studentId} />

        </>

      )}

      {isStaff && mode === 'all' && bulkTranscripts.length > 0 && (

        <div className="transcript-bulk-results">

          {bulkTranscripts.map((item, index) => (

            <TranscriptDocument

              key={`${item.student?.id || item.student?.studentId || index}-${item.academicYear}`}

              transcript={item}

              student={item.student}

            />

          ))}

        </div>

      )}

      {isStaff && mode === 'all' && !loadingBulk && bulkYear && bulkTranscripts.length === 0 && !error && (

        <div className="transcript-bulk-empty">

          {bulkLoaded

            ? `No transcripts are available for ${bulkYear}.`

            : 'Choose a year and select “View all transcripts” to see its student records.'}

        </div>

      )}

    </section>

  );

}



export default function TranscriptPage(props) {

  const role = String(props.user?.role || '').replace(/_/g, '-');

  if (['advisor', 'coordinator'].includes(role)) {

    return <StaffTranscriptBrowser base={props.base} token={props.token} user={props.user} studentId={props.studentId} />;

  }

  return <TranscriptPageContent {...props} />;

}
