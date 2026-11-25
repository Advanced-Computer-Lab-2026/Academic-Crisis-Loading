import { Icon } from './CourseHubParts.jsx';
import { initialsOf } from './Enhanced.jsx';
import './academics.css';

// Pieces shared by the pages of Academics, so the four of them look and behave alike.

const GRADE_TONES = { A: 'green', B: 'blue', C: 'violet', D: 'amber', F: 'red' };
export const gradeTone = grade => GRADE_TONES[String(grade || '').trim().charAt(0).toUpperCase()] || 'neutral';

// Violet heading of a record. icon is a name of CourseHubParts, or pass a mark (initials, a course code).
export function AcBanner({ icon, mark, kicker, title, sub, children }) {
  return <header className="ac-banner">
    <span className="ac-banner-mark" aria-hidden="true">{mark || <Icon name={icon} size={28}/>}</span>
    <div className="ac-banner-copy"><span>{kicker}</span><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
    {children && <div className="ac-banner-side">{children}</div>}
  </header>;
}

// A person inside a banner (advisor).
export const AcPerson = ({ label, name, email }) => <div className="ac-person">
  <span aria-hidden="true">{initialsOf(name)}</span>
  <div><small>{label}</small><b>{name}</b>{email && <em>{email}</em>}</div>
</div>;

// items: [[icon, label, value, tone]]
export const AcTiles = ({ items, label }) => <dl className="ac-tiles" aria-label={label}>{items.map(([icon, name, value, tone]) => <div key={name} className={`is-${tone}`}>
  <span aria-hidden="true"><Icon name={icon} size={21}/></span><div><dt>{name}</dt><dd>{value}</dd></div>
</div>)}</dl>;

// One course: its code, its name, what is known about it and, when there is one, its grade.
export function AcCourse({ code, name, credits, grade, facts = [] }) {
  return <article className="ac-course">
    <span className="ac-code">{code}</span>
    <div className="ac-course-copy">
      <h4>{name}</h4>
      <div className="ac-course-facts">
        <span><Icon name="clock" size={14}/>{credits}</span>
        {facts.map(([icon, label, value]) => <span key={label}><Icon name={icon} size={14}/>{label}: <b>{value}</b></span>)}
      </div>
    </div>
    {grade !== undefined && <span className={`ac-grade is-${gradeTone(grade)}`}><small>Grade</small>{grade || '—'}</span>}
  </article>;
}

export const AcNote = ({ icon = 'note', tone = 'violet', title, children }) => <section className={`ac-note is-${tone}`}>
  <span aria-hidden="true"><Icon name={icon} size={20}/></span><div><h3>{title}</h3>{children}</div>
</section>;

export const AcEmpty = ({ icon = 'file', title, children }) => <div className="ac-empty" role="status">
  <span aria-hidden="true"><Icon name={icon} size={30}/></span><h2>{title}</h2>{children && <p>{children}</p>}
</div>;

export const AcError = ({ title, children, onRetry }) => <div className="ac-error" role="alert">
  <Icon name="alert" size={22}/><div>{title && <b>{title}</b>}<p>{children}</p></div>
  {onRetry && <button type="button" onClick={onRetry}>Try again</button>}
</div>;
