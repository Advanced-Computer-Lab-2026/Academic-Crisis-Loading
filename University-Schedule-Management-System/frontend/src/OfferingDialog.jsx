import EditorDialog from './EditorDialog.jsx';

export default function OfferingDialog({ title, busy, onClose, children }) {
  return <EditorDialog kicker="Course Offerings" icon="layers" title={title} closeLabel="Close offering window" busy={busy} onClose={onClose}>{children}</EditorDialog>;
}
