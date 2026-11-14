import ErrorToast from './ErrorToast.jsx';

export default function OfferingErrorToast({ message, children, onDismiss }) {
  return <ErrorToast className="offering-error-toast" message={message} onDismiss={onDismiss} dismissLabel="Dismiss offering error">{children}</ErrorToast>;
}
