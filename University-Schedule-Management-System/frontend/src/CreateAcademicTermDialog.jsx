import AcademicTermForm from './AcademicTermForm.jsx';
import EditorDialog from './EditorDialog.jsx';

// Add an academic term, or edit the one passed as `term`.
export default function CreateAcademicTermDialog({ term, busy, onRequestSave, onClose, onChange }) {
  return <EditorDialog kicker="Academic Terms" icon={term ? term.season : 'calendar'} title={term ? `Edit ${term.season} ${term.academicYear}` : 'Add an academic term'} closeLabel={term ? 'Close edit academic term' : 'Close add academic term'} busy={busy} onClose={onClose}>
    <AcademicTermForm term={term} busy={busy} onRequestSave={onRequestSave} onCancel={onClose} onChange={onChange}/>
  </EditorDialog>;
}
