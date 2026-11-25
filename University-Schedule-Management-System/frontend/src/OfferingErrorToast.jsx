import ErrorDialog from './ErrorDialog.jsx';

// Offering errors open as a window in the middle of the page and stay until closed.
export default function OfferingErrorToast({ message, children, onDismiss }) {
  return <ErrorDialog message={message} onClose={onDismiss}>{children}</ErrorDialog>;
}
