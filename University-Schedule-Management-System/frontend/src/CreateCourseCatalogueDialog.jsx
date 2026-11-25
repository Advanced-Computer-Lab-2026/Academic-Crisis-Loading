import CourseCatalogueForm from './CourseCatalogueForm.jsx';
import EditorDialog from './EditorDialog.jsx';

// Add a course catalogue, or edit the one passed as `course`.
export default function CreateCourseCatalogueDialog({ course, courses, busy, onChange, onClose, onRequestSave, extra }) {
  return <EditorDialog kicker="Course Catalogues" icon="book" title={course ? `Edit ${course.code}` : 'Add a new course catalogue'} closeLabel={course ? 'Close edit course catalogue' : 'Close add course catalogue'} busy={busy} onClose={onClose}>
    <CourseCatalogueForm course={course} courses={courses} busy={busy} onChange={onChange} onCancel={onClose} onRequestSave={onRequestSave} extra={extra}/>
  </EditorDialog>;
}
