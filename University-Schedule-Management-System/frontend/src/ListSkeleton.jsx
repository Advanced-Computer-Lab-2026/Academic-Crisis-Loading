import './list-skeleton.css';

// Placeholder of every list while it loads. Same look as the lists on the Overview page.
export default function ListSkeleton({ rows = 4, label = 'Loading…', inset = false }) {
  return <div className={`list-skeleton${inset ? ' is-inset' : ''}`} role="status">
    <span className="list-skeleton-label">{label}</span>
    {Array.from({ length: rows }, (_, index) => <i key={index} aria-hidden="true"/>)}
  </div>;
}
