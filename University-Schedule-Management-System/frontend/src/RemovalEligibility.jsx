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
  const failed = eligibility?.failedCourseCount;
  const pill = (tone, text) => <span className={`academic-pill is-${tone}`}>{text}</span>;
  return <details className="assigned-advisor-card asb-prefs advisor-academic-details">
    <summary>
      <span className="academic-summary-title">
        <span className="academic-summary-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/></svg></span>
        <b>Academic details</b>
      </span>
      <span className="asb-summary-end">
        <span className="academic-summary-chips" aria-hidden="true">
          <span>{failed ?? '—'} failed</span><span>{eligibility?.completedHours ?? '—'} credit hours</span>
        </span>
        <span className="asb-chevron" aria-hidden="true" />
      </span>
    </summary>
    <dl className="asb-pref-list">
      <div><dt>Failed courses</dt><dd>{failed == null ? 'Not recorded' : pill(failed ? 'amber' : 'green', failed)}</dd></div>
      <div><dt>Completed credit hours</dt><dd><b>{eligibility?.completedHours ?? 'Not recorded'}</b></dd></div>
      <div><dt>First makeup</dt><dd>{pill('green', 'Available')}<span className="academic-note">for every failed course</span></dd></div>
      <div><dt>Second makeup</dt><dd>{eligibility?.secondMakeupEligible ? pill('green', 'Eligible') : pill('neutral', 'Not eligible')}<span className="academic-note">requires one or two failed courses</span></dd></div>
      <div className="advisor-academic-pairs"><dt>Restricted course pairs</dt><dd>
        {eligibility?.restrictedCoursePairs?.length ? <ul>{eligibility.restrictedCoursePairs.map(pair => <li key={pair.join('|')}>{pair.join(' + ')}</li>)}</ul> : <span className="academic-note is-plain">None configured</span>}
      </dd></div>
    </dl>
  </details>;
}
