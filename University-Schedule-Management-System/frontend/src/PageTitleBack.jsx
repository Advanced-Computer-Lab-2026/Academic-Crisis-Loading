import './page-title-back.css';
import { HelpButton, useSectionHelp } from './sectionHelp.jsx';

// Page title with the back arrow. On a single page it also shows the section's ⓘ help at the end of
// the row; TabHub passes noHelp because it shows the ⓘ itself.
export default function PageTitleBack({ onBack, children, label = 'Back to previous section', noHelp = false }) {
  const help = useSectionHelp();
  return <div className={`page-title-back-row${!noHelp && help ? ' has-help' : ''}`}>
    <button type="button" className="page-title-back-button" onClick={onBack} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </svg>
    </button>
    {children}
    {!noHelp && <HelpButton text={help} />}
  </div>;
}
