export default function AdvisingSummaryDetailsDialog({selected, student, loading = false, error = '', onClose, inline = false}) {
  const project = selected?.bachelorProject || {};
  const allowance = selected?.allowance || {};
  const courseGroups = [
    {key: 'failedCourses', title: 'Failed courses', detail: 'Semesters 1–6', empty: 'No failed courses in semesters 1–6.'},
    {key: 'unattendedCourses', title: 'Not yet taken', detail: 'Semesters 1–6', empty: 'No outstanding courses in semesters 1–6.'},
    {key: 'missingEnglish', title: 'English courses missing', detail: 'Including RPW', empty: 'All required English courses are complete.'}
  ];

  return (
    <div className={inline ? 'advising-summary-inline' : 'advising-summary-modal-backdrop'} onMouseDown={event => { if (!inline && event.target === event.currentTarget) onClose(); }}>
      <section className={`advising-summary-modal${inline ? ' advising-summary-inline-panel' : ''}`} role={inline ? 'region' : 'dialog'} aria-modal={inline ? undefined : 'true'} aria-label={inline ? 'Advising summary' : undefined} aria-labelledby="advising-summary-modal-title" aria-busy={loading}>
        <header className="transcript-view-modal-header">
          <div><span>ADVISING STUDENT</span><h2 id="advising-summary-modal-title">{student?.fullName || selected?.fullName || 'Advising summary'}</h2></div>
          <button type="button" className="transcript-modal-x" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <div className="advising-summary-modal-content">
          {loading ? <div className="workflow-state" role="status">Loading advising summary…</div> : error ? <div className="notice error-notice" role="alert">{error}</div> : !selected ? <div className="empty-feature">No advising summary is available for this student.</div> : <>
            <div className="action-card-head">
              <span className="advising-summary-advisor-label">Advisor</span>
              <strong className="advising-summary-advisor-name">{selected.assignedAdvisor?.fullName || 'No assigned advisor'}</strong>
            </div>

            <div className="data-cards">
              <div className="data-card">
                <h3>Advising reason</h3>
                <div className="data-pair"><span>Reason</span><b>{selected.advisingReason || '—'}</b></div>
                <div className="data-pair"><span>GPA</span><b>{selected.gpa ?? '—'}</b></div>
                <div className="data-pair"><span>Academic standing</span><b>{selected.academicStanding || '—'}</b></div>
              </div>
              <div className="data-card advising-summary-allowance-card">
                <h3>Credit-hour allowance</h3>
                <div className="data-pair"><span>Allowed credit hours</span><b>{allowance.creditHourAllowance ?? 'Not available'}{allowance.creditHourAllowance != null ? ' hours' : ''}</b></div>
                <div className="data-pair"><span>Can receive extra hours</span><b className={allowance.canReceiveExtraHours ? 'allowance-yes' : 'allowance-no'}>{allowance.canReceiveExtraHours ? 'Yes' : 'No'}</b></div>
              </div>
              <div className="data-card">
                <h3>Schedule status</h3>
                <div className="data-pair"><span>Status</span><b>{selected.scheduleStatus || '—'}</b></div>
                <div className="data-pair"><span>Blocking step</span><b>{selected.blockingStep || 'None'}</b></div>
                <div className="data-pair"><span>Last update</span><b>{selected.lastUpdate ? new Date(selected.lastUpdate).toLocaleString() : '—'}</b></div>
              </div>
            </div>

            <div className={`result-panel bachelor-eligibility-panel ${project.eligible ? 'is-eligible' : 'is-ineligible'}`}>
              <div className="result-heading">
                <div><h3>Bachelor-project eligibility</h3><p>Semester 1–6 course progress and English requirements</p></div>
                <span className={`bachelor-status ${project.eligible ? 'is-eligible' : 'is-ineligible'}`}>
                  <i aria-hidden="true">{project.eligible ? '✓' : '!'}</i>
                  {project.eligible ? 'Eligible' : 'Not eligible'}
                </span>
              </div>
              {project.eligible ? (
                <div className="bachelor-summary-notice is-eligible"><b>Requirements met</b><span>English requirements are complete and no more than two semester 1–6 courses are failed or outstanding.</span></div>
              ) : (
                <div className="bachelor-summary-notice is-ineligible"><b>Requirements still to meet</b><ul>{(project.reasons || []).map(reason => <li key={reason}>{reason}</li>)}</ul></div>
              )}
              <div className="bachelor-course-grid">
                {courseGroups.map(({key, title, detail, empty}) => {
                  const courses = project[key] || [];
                  return <section className="bachelor-course-card" key={key}>
                    <header><div><h4>{title}</h4><span>{detail}</span></div><b>{courses.length}</b></header>
                    {courses.length ? <ul>{courses.map((course, index) => <li key={`${course.code}-${index}`}><strong>{course.code}</strong><span>{course.name || 'Course title unavailable'}</span></li>)}</ul> : <p className="bachelor-course-empty">{empty}</p>}
                  </section>;
                })}
              </div>
            </div>
          </>}
        </div>
        <footer className="transcript-view-modal-footer"><button type="button" className="quiet-button" onClick={onClose}>Close</button></footer>
      </section>
    </div>
  );
}
