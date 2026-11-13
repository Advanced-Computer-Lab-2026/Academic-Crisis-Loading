import {useCallback, useEffect, useState} from 'react';
import {normalizeRole, roleNames} from './features.js';
import './workspace-feedback.css';

const PROFILE_GROUPS = [
  {id: 'account', title: 'Account details', description: 'Your identity and contact information.', keys: ['name', 'fullName', 'email', 'studentId', 'role', 'isActive', 'phoneNumber']},
  {id: 'university', title: 'University information', description: 'Your faculty, department and academic details.', keys: ['faculty', 'department', 'major', 'gpa', 'currentSemester', 'studentType', 'academicStanding', 'enrollmentStatus', 'completedHours']},
  {id: 'advising', title: 'Advising & scheduling', description: 'Your advising and schedule information.', keys: ['isAdvisingAdvisor', 'assignedAdvisorName', 'assignedAdvisorEmail', 'scheduleStatus', 'workflowStatus', 'blockingStep']},
  {id: 'additional', title: 'Additional information', description: 'Other details associated with your account.'},
];
const GROUPED_KEYS = new Set(PROFILE_GROUPS.flatMap(group => group.keys || []));

function ProfileSectionIcon({ section }) {
  let path = <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></>;
  if (section === 'account') path = <><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>;
  else if (section === 'university') path = <><path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1ZM12 5v15"/></>;
  else if (section === 'advising') path = <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18m-13 5 3 3 5-5"/></>;
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
}

const HIDDEN = new Set([
  'password', 'resetOtp', 'resetOtpExpires', '__v', 'schedule',
  'academicHistory', 'completedCourses', 'currentCourses', 'remainingCourses',
  'schedulingPreferences', 'advisorHistory', 'advisor', 'probationWarning',
  'standardCreditHours', 'restrictedCoursePairs', 'createdAt', 'updatedAt'
]);

const LABELS = {
  name: 'Name',
  fullName: 'Full name',
  email: 'GUC email',
  studentId: 'Student ID',
  role: 'Role',
  isActive: 'Account status',
  isAdvisingAdvisor: 'In advising system',
  faculty: 'Faculty',
  department: 'Department',
  phoneNumber: 'Phone number',
  major: 'Major',
  gpa: 'GPA',
  currentSemester: 'Current semester',
  studentType: 'Student type',
  academicStanding: 'Academic standing',
  enrollmentStatus: 'Enrollment status',
  completedHours: 'Completed hours',
  assignedAdvisor: 'Assigned advisor',
  assignedAdvisorName: 'Assigned advisor',
  assignedAdvisorEmail: 'Assigned advisor email',
  workflowStatus: 'Workflow status',
  blockingStep: 'Blocking step',
  scheduleStatus: 'Schedule status'
};

const PRIORITY = [
  'name', 'fullName', 'email', 'studentId', 'role', 'isActive',
  'isAdvisingAdvisor', 'faculty', 'department', 'phoneNumber', 'major', 'gpa',
  'currentSemester', 'studentType', 'academicStanding', 'enrollmentStatus',
  'completedHours', 'assignedAdvisorName', 'assignedAdvisorEmail',
  'scheduleStatus', 'workflowStatus', 'blockingStep'
];

function titleCase(value) {
  return String(value)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function readable(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value instanceof Date || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value))) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
    }
  }
  if (Array.isArray(value)) return value.length ? value.map(readable).join(', ') : '—';
  if (typeof value === 'object') {
    const name = value.name || value.fullName;
    if (name || value.email) return [name, value.email].filter(Boolean).join(' · ');
    return Object.entries(value)
      .filter(([key]) => !HIDDEN.has(key) && key !== '_id' && key !== 'id')
      .map(([key, item]) => `${titleCase(key)}: ${readable(item)}`)
      .join(' · ') || '—';
  }
  return String(value);
}

function isStudentProfile(profile) {
  const role = normalizeRole(profile?.role);
  return role === 'normal-student' || role === 'advising-student';
}

function isAdvisingStudentProfile(profile) {
  return normalizeRole(profile?.role) === 'advising-student' || profile?.studentType === 'advising';
}

function preparedProfile(profile) {
  if (!profile || typeof profile !== 'object') return profile;
  const prepared = {...profile};
  const advisor = profile.assignedAdvisor;

  if (isAdvisingStudentProfile(prepared)) {
    prepared.assignedAdvisorName = advisor?.fullName || advisor?.name || profile.assignedAdvisorName || (advisor ? 'Name unavailable' : 'No advisor assigned');
    prepared.assignedAdvisorEmail = advisor?.email || profile.assignedAdvisorEmail || 'Not provided';
  }

  delete prepared.assignedAdvisor;
  delete prepared.advisor;

  if (isStudentProfile(prepared) && !prepared.scheduleStatus) {
    prepared.scheduleStatus = prepared.workflowStatus || (isAdvisingStudentProfile(prepared) ? 'Not Started' : 'Schedule Assigned');
  }

  return prepared;
}

function shouldShowField(profile, key) {
  if (HIDDEN.has(key) || key === '_id' || key === 'id') return false;
  if (key === 'faculty' && normalizeRole(profile?.role) === 'advisor') return false;
  if (key === 'isAdvisingAdvisor') return normalizeRole(profile?.role) === 'advisor';
  if (key === 'assignedAdvisorName' || key === 'assignedAdvisorEmail') return isAdvisingStudentProfile(profile);
  if (key === 'scheduleStatus') return isStudentProfile(profile);
  return true;
}

function profileFields(profile) {
  if (!profile || typeof profile !== 'object') return [];
  const displayProfile = preparedProfile(profile);
  const seen = new Set();
  const keys = [
    ...PRIORITY.filter((key) => displayProfile[key] !== undefined && displayProfile[key] !== null && displayProfile[key] !== ''),
    ...Object.keys(displayProfile).filter((key) => !PRIORITY.includes(key) && shouldShowField(displayProfile, key))
  ];
  return keys.filter((key) => {
    if (seen.has(key)) return false;
    seen.add(key);
    return shouldShowField(displayProfile, key);
  }).map((key) => {
    let value = displayProfile[key];
    if (key === 'role') value = roleNames[normalizeRole(value)] || value;
    if (key === 'isActive') value = value ? 'Active' : 'Deactivated';
    if (key === 'isAdvisingAdvisor') value = value ? 'Yes' : 'No';
    return {key, label: LABELS[key] || titleCase(key), value: readable(value)};
  });
}

function initials(name) {
  return (name || '?').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

export default function ProfilePage({base, token, user}) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${base.replace(/\/$/, '')}/api/auth/profile`, {
        headers: token ? {Authorization: `Bearer ${token}`} : {}
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || data.error || 'We couldn’t load your profile.');
      setProfile(data);
    } catch (err) {
      setProfile(null);
      setError(err.message || 'We couldn’t load your profile.');
    } finally {
      setLoading(false);
    }
  }, [base, token]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile, reload]);

  const display = profile || user || {};
  const name = display.name || display.fullName || 'Your profile';
  const fields = profileFields(profile);
  const profileRole = roleNames[normalizeRole(display.role || user?.role)] || 'University account';
  const statusField = fields.find(field => field.key === 'isActive');
  const isNormalStudent = normalizeRole(display.role || user?.role) === 'normal-student';
  const sections = PROFILE_GROUPS.map(group => ({
    ...group,
    ...(group.id === 'advising' && isNormalStudent ? {title: 'Scheduling', description: 'Your schedule information.'} : {}),
    fields: fields.filter(field => field.key !== 'isActive' && (group.keys ? group.keys.includes(field.key) : !GROUPED_KEYS.has(field.key)))
  })).filter(group => group.fields.length);

  return (
    <section className="profile-page" aria-labelledby="full-profile-title">
      <header className="overview-heading">
        <div className="eyebrow">YOUR ACCOUNT</div>
        <h1 id="full-profile-title">My profile</h1>
        <p>Your university account and profile information.</p>
      </header>

      {loading ? (
        <div className="profile-feedback profile-loading" role="status">
          <span className="transcript-spinner" />
          Loading your profile…
        </div>
      ) : error ? (
        <div className="notice error-notice profile-error-card" role="alert">
          <span className="notice-icon">!</span>
          <div>
            <b>We couldn’t load your profile</b>
            <p>{error}</p>
            <button type="button" className="quiet-button" onClick={() => setReload((value) => value + 1)}>
              Try again
            </button>
          </div>
        </div>
      ) : (
        <article className="my-profile-card full-profile-card">
          <header className="profile-hero">
            <span className="profile-hero-avatar" aria-hidden="true">{initials(name)}</span>
            <div className="profile-hero-identity">
              <span className="overview-profile-kicker">MY ACCOUNT</span>
              <h2>{name}</h2>
              <div className="profile-hero-badges">
                <span className="profile-role-badge">{profileRole}</span>
                {statusField && <span className={`profile-status-badge ${statusField.value === 'Active' ? 'active' : 'inactive'}`}>{statusField.value}</span>}
              </div>
            </div>
            <button type="button" className="profile-refresh" onClick={() => setReload((value) => value + 1)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5.5 7a7.5 7.5 0 0 1 12.4-2L20 8M4 16l2.1 3A7.5 7.5 0 0 0 18.5 17"/></svg>
              Refresh
            </button>
          </header>
          <div className="profile-sections">
            {sections.map(group => (
              <section className="profile-details-section" key={group.id} aria-labelledby={`profile-section-${group.id}`}>
                <header className="profile-section-heading">
                  <span className="profile-section-icon"><ProfileSectionIcon section={group.id}/></span>
                  <div>
                    <h3 id={`profile-section-${group.id}`}>{group.title}</h3>
                    <p>{group.description}</p>
                  </div>
                </header>
                <dl className="profile-field-grid">
                  {group.fields.map(field => (
                    <div className="profile-field" key={field.key}>
                      <dt>{field.label}</dt>
                      <dd>{field.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            {!sections.length && <p className="profile-empty">No additional account details are available.</p>}
          </div>
        </article>
      )}
    </section>
  );
}
