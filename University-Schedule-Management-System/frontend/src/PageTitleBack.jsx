import './page-title-back.css';

export default function PageTitleBack({ onBack, children, label = 'Back to dashboard' }) {
  return <div className="page-title-back-row">
    <button type="button" className="page-title-back-button" onClick={onBack} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </svg>
    </button>
    {children}
  </div>;
}
