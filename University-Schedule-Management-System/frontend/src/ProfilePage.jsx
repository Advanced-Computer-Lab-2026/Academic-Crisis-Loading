import {useCallback, useEffect, useState} from 'react';
import {normalizeRole, roleNames} from './features.js';

const HIDDEN = new Set([
  'password', 'resetOtp', 'resetOtpExpires', '__v', 'schedule',
  'academicHistory', 'completedCourses', 'currentCourses', 'remainingCourses',
  'schedulingPreferences', 'advisorHistory'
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
  workflowStatus: 'Workflow status',
  blockingStep: 'Blocking step',
  scheduleStatus: 'Schedule status',
  createdAt: 'Created',
  updatedAt: 'Last updated'
};

const PRIORITY = [
  'name', 'fullName', 'email', 'studentId', 'role', 'isActive',
  'isAdvisingAdvisor', 'faculty', 'department', 'phoneNumber', 'major', 'gpa',
  'currentSemester', 'studentType', 'academicStanding', 'enrollmentStatus',
  'completedHours', 'assignedAdvisor', 'workflowStatus', 'blockingStep',
  'scheduleStatus', 'createdAt', 'updatedAt'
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

function profileFields(profile) {
  if (!profile || typeof profile !== 'object') return [];
  const seen = new Set();
  const keys = [
    ...PRIORITY.filter((key) => profile[key] !== undefined && profile[key] !== null && profile[key] !== ''),
    ...Object.keys(profile).filter((key) => !PRIORITY.includes(key) && !HIDDEN.has(key) && key !== '_id' && key !== 'id')
  ];
  return keys.filter((key) => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((key) => {
    let value = profile[key];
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

  return (
    <section className="profile-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Account</div>
          <h1>My profile</h1>
          <p>Your account details for this university workspace.</p>
        </div>
        <span className="status-chip">Account</span>
      </div>

      {loading ? (
        <div className="advisor-profile-loading" role="status">
          <span className="transcript-spinner" />
          Loading your profile…
        </div>
      ) : error ? (
        <div className="notice error-notice advisor-profile-notice" role="alert">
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
        <article className="my-profile-card">
          <div className="my-profile-top">
            <span className="my-profile-avatar">{initials(name)}</span>
            <div>
              <span className="assigned-advisor-eyebrow">SIGNED IN</span>
              <h2>{name}</h2>
              <p>{display.email}</p>
            </div>
            <button type="button" className="quiet-button" onClick={() => setReload((value) => value + 1)}>
              Refresh
            </button>
          </div>
          <div className="my-profile-grid">
            {fields.map((field) => (
              <div className="data-card data-pair" key={field.key}>
                <span>{field.label}</span>
                <b>{field.value}</b>
              </div>
            ))}
          </div>
        </article>
      )}
    </section>
  );
}
