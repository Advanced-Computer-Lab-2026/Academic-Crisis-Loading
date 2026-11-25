import { useRef, useState } from 'react';
import SemesterPaymentWindow from './SemesterPaymentWindow.jsx';
import CardCheckoutPage from './CardCheckoutPage.jsx';
import PaymentLinkPage from './PaymentLinkPage.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { money, settleSemester, termLabel } from './semesterPayment.js';

const QUESTIONS = { wallet: ['pay', ' from your wallet'], card: ['continue to card checkout to pay', ''], defer: ['add', ' to your next installment'] };

// The payment window of one semester with its confirmation and errors.
export default function SemesterPaymentFlow({ base, token, user, payment, onClose, onSettled, onNotice }) {
  const [method, setMethod] = useState(null); // waiting for "are you sure?"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checkout, setCheckout] = useState(null); // the opened card payment
  const [paying, setPaying] = useState(false); // past the order page, on our own card page
  const submitting = useRef(false);
  const amount = money(payment.duePiasters / 100, payment.currency);
  const term = termLabel(payment.term);

  async function settle(chosen) {
    if (submitting.current) return;
    submitting.current = true;
    setMethod(null);
    setBusy(true);
    try {
      const { checkout: opened, message } = await settleSemester({ base, token, payment, method: chosen, inPage: true });
      if (opened) { setCheckout(opened); return; }
      onSettled(message);
    } catch (problem) {
      setError(problem.message || 'The semester payment could not be completed.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const cancelled = message => { onNotice(message); onClose(); };
  if (checkout && paying) return <CardCheckoutPage base={base} token={token} payment={payment} checkout={checkout} onPaid={onSettled} onClose={onClose} onCancelled={cancelled}/>;
  if (checkout) return <PaymentLinkPage base={base} token={token} user={user} payment={payment} checkout={checkout} onPaid={onSettled} onCancelled={cancelled}
    onPay={() => { if (checkout.checkoutUrl) window.location.assign(checkout.checkoutUrl); else setPaying(true); }}/>;
  return <>
    <SemesterPaymentWindow term={term} courses={payment.courses.length} amount={amount} busy={busy} onClose={onClose} onChoose={setMethod}/>
    {method && <AccountStatusConfirmation dismissLabel="Close confirmation" onCancel={() => setMethod(null)} onConfirm={() => settle(method)}
      message={`Are you sure you want to ${QUESTIONS[method][0]} ${amount} for ${term}${QUESTIONS[method][1]}?`}/>}
    {error && <ErrorDialog message={error} onClose={() => setError('')}/>}
  </>;
}
