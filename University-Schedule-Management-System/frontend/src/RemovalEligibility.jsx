import './AdvisingScheduleBuilder.css';
import './removal-eligibility.css';

export function removalReasons(eligibility, courseCode, termId, draft) {
  const key = value => String(value || '').replace(/\s+/g, '').toUpperCase();
  const course = eligibility?.courses?.find(course => key(course.code) === key(courseCode));
  const term = course?.terms.find(term => termId ? term.termId === String(termId)
    : term.season === draft?.term && term.academicYear?.replace('-', '/') === draft?.academicYear?.replace('-', '/'));
  return term?.reasons || [];
}

export function RemovalBasisSelect({ eligibility, courseCode, termId, draft, value, onChange, error, disabled }) {
  const reasons = removalReasons(eligibility, courseCode, termId, draft);
  return <label className="form-field removal-basis-field">
    <span>Removal basis</span>
    <select name="reasonType" value={value} onChange={event => onChange(event.target.value)}
      disabled={disabled || !reasons.length} required aria-invalid={Boolean(error)}>
      <option value="">Choose a removal basis</option>
      {reasons.map(reason => <option key={reason.value} value={reason.value} disabled={!reason.eligible} title={reason.explanation}>
        {reason.label}{reason.eligible ? '' : ' (not applicable)'}
      </option>)}
    </select>
    {error && <span className="advising-field-error" role="alert">{error}</span>}
    {!reasons.length ? <small className="removal-basis-hint">Choose a course and term to see the applicable removal reasons.</small>
      : reasons.some(reason => !reason.eligible) && <span className="removal-basis-explanations">
        {reasons.filter(reason => !reason.eligible).map(reason => <small key={reason.value}>{reason.label}: {reason.explanation}</small>)}
      </span>}
  </label>;
}

export function StudentRemovalFacts({ eligibility }) {
  return <details className="assigned-advisor-card asb-prefs advisor-academic-details">
    <summary><b>Academic details</b><span className="asb-summary-end"><span className="asb-chevron" aria-hidden="true" /></span></summary>
    <dl className="asb-pref-list">
      <div><dt>Failed courses</dt><dd>{eligibility?.failedCourseCount ?? 'Not recorded'}</dd></div>
      <div><dt>Completed credit hours</dt><dd>{eligibility?.completedHours ?? 'Not recorded'}</dd></div>
      <div><dt>First makeup</dt><dd>Available for every failed course</dd></div>
      <div><dt>Second makeup</dt><dd>{eligibility?.secondMakeupEligible ? 'Eligible (one or two failed courses)' : 'Not eligible (requires one or two failed courses)'}</dd></div>
      <div className="advisor-academic-pairs"><dt>Restricted course pairs</dt><dd>
        {eligibility?.restrictedCoursePairs?.length ? <ul>{eligibility.restrictedCoursePairs.map(pair => <li key={pair.join('|')}>{pair.join(' + ')}</li>)}</ul> : 'No restricted pairs configured'}
      </dd></div>
    </dl>
  </details>;
}
