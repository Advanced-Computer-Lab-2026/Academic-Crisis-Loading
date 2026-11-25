import TabHub from './TabHub.jsx';
import AcademicTermsPage from './AcademicTermsPage.jsx';
import CourseCataloguePage from './CourseCataloguePage.jsx';
import CourseOfferingsPage from './CourseOfferingsPage.jsx';

// Feature id of each tab. The sidebar links and the tabs stay in sync; "Import course catalogue CSV" (128)
// opens the Course Catalogues tab with the import window.
const FEATURE = { terms: '16', catalogues: '19', offerings: '23' };
const IMPORT = '128';

export default function CoursesTermsPage({ base, token, active, onNavigate, onBackToDashboard }) {
  const importing = String(active) === IMPORT;
  const tab = importing ? 'catalogues' : Object.keys(FEATURE).find(key => FEATURE[key] === String(active)) || 'terms';
  return <TabHub title="Courses & terms" hideBreadcrumb onBackToDashboard={onBackToDashboard} activeTab={tab} onTabChange={key => onNavigate(FEATURE[key])}
    help={<ol>
      <li><b>Academic Terms:</b> Create terms and edit their dates.</li>
      <li><b>Course Catalogues:</b> Manage courses, or import them from a CSV file.</li>
      <li><b>Course Offerings:</b> Manage offerings, and publish or duplicate a whole term.</li>
    </ol>}
    tabs={[
      ['terms', 'Academic Terms', () => <AcademicTermsPage base={base} token={token} />],
      ['catalogues', 'Course Catalogues', () => <CourseCataloguePage base={base} token={token} importRequested={importing} onImportClosed={() => { if (importing) onNavigate(FEATURE.catalogues); }} />],
      ['offerings', 'Course Offerings', () => <CourseOfferingsPage base={base} token={token} />]
    ]} />;
}
