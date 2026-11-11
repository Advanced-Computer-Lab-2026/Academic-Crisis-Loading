import { useCallback, useEffect, useRef, useState } from 'react';
import './ApprovedExtraHoursPage.css';
import ExtraHoursReceiptDialog from './ExtraHoursReceiptDialog.jsx';

const money = (value, currency = 'EGP') =>
  new Intl.NumberFormat('en-EG', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2
  }).format(Number(value) || 0);

const date = value => {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium' }).format(parsed);
};

const courseKind = value => ({
  new: 'New course',
  repeated: 'Repeated course'
}[value] || 'Extra-hours course');

export default function ApprovedExtraHoursPage({ base, token }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [paymentCourse, setPaymentCourse] = useState(null);
  const [paymentMethodChoice, setPaymentMethodChoice] = useState(false);
  const [confirmCourse, setConfirmCourse] = useState(null);
  const [settling, setSettling] = useState(false);
  const [settlementError, setSettlementError] = useState('');
  const [paymentNotice, setPaymentNotice] = useState('');
  const [receiptCourse, setReceiptCourse] = useState(null);
  const handledStripeReturn = useRef(false);

  const authHeaders = () => token ? { Authorization: 'Bearer ' + token } : {};

  const payFromWallet = async () => {
    if (!paymentCourse || settling) return;
    setSettling(true);
    setSettlementError('');
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/extra-hours-requests/${paymentCourse.requestId}/courses/${paymentCourse.courseIndex}/pay-wallet`,
        { method: 'POST', headers: authHeaders() }
      );
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'Wallet payment could not be completed.');
      setPaymentCourse(null);
      setPaymentMethodChoice(false);
      setReload(value => value + 1);
      setPaymentNotice(body.alreadyPaid ? 'This course was already paid.' : 'Payment completed from your wallet.');
    } catch (err) {
      setSettlementError(err.message || 'Wallet payment could not be completed.');
    } finally {
      setSettling(false);
    }
  };

  const payByStripe = async () => {
    if (!paymentCourse || settling) return;
    setSettling(true);
    setSettlementError('');
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/extra-hours-requests/${paymentCourse.requestId}/courses/${paymentCourse.courseIndex}/stripe-checkout`,
        { method: 'POST', headers: authHeaders() }
      );
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'Could not start Stripe test checkout.');
      if (!body.checkoutUrl) throw Error('Stripe did not return a checkout link.');
      window.location.assign(body.checkoutUrl);
    } catch (err) {
      setSettlementError(err.message || 'Could not start Stripe test checkout.');
      setSettling(false);
    }
  };

  const deferCourse = async () => {
    if (!confirmCourse || settling) return;
    setSettling(true);
    setSettlementError('');
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/extra-hours-requests/${confirmCourse.requestId}/courses/${confirmCourse.courseIndex}/next-installment`,
        {
          method: 'POST',
          headers: authHeaders()
        }
      );
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'Could not add this course to your next installment.');
      setConfirmCourse(null);
      setPaymentCourse(null);
      setPaymentMethodChoice(false);
      setReload(value => value + 1);
      setPaymentNotice('This course was added to your next installment.');
    } catch (err) {
      setSettlementError(err.message || 'Could not add this course to your next installment.');
    } finally {
      setSettling(false);
    }
  };

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${base.replace(/\/$/, '')}/api/extra-hours-requests/me`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'Could not load approved extra-hours requests.');
      setRequests(body.requests || []);
    } catch (err) {
      setRequests([]);
      setError(err.message || 'Could not load approved extra-hours requests.');
    } finally {
      setLoading(false);
    }
  }, [base, token]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests, reload]);

  useEffect(() => {
    if (handledStripeReturn.current) return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('extraHoursPayment');
    if (!result) return;

    handledStripeReturn.current = true;
    const requestId = params.get('requestId');
    const courseIndex = params.get('courseIndex');
    const sessionId = params.get('session_id');
    const endpoint = result === 'success' && sessionId
      ? 'stripe-confirm'
      : result === 'cancelled' ? 'stripe-cancel' : null;

    const finishStripeReturn = async () => {
      let verified = false;
      try {
        if (!endpoint || !requestId || !/^\d+$/.test(courseIndex || '')) {
          throw Error('The payment return link is incomplete. Check your course payment status before retrying.');
        }
        const response = await fetch(
          `${base.replace(/\/$/, '')}/api/extra-hours-requests/${requestId}/courses/${courseIndex}/${endpoint}`,
          {
            method: 'POST',
            headers: {
              ...authHeaders(),
              ...(endpoint === 'stripe-confirm' ? { 'Content-Type': 'application/json' } : {})
            },
            ...(endpoint === 'stripe-confirm' ? { body: JSON.stringify({ sessionId }) } : {})
          }
        );
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not verify the Stripe payment result.');
        verified = true;
        if (body.paid || result === 'success') {
          setPaymentNotice('Stripe confirmed your payment. The approved course and hours are now active.');
        } else {
          setPaymentNotice('Stripe checkout was cancelled. No payment was taken.');
        }
        if (body.paid || result === 'success') setReload(value => value + 1);
      } catch (err) {
        setPaymentNotice(`${err.message || 'Could not verify the Stripe payment result.'} Refresh this page to retry verification.`);
      } finally {
        if (verified) {
          params.delete('extraHoursPayment');
          params.delete('requestId');
          params.delete('courseIndex');
          params.delete('session_id');
          const query = params.toString();
          window.history.replaceState(
            null,
            '',
            `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
          );
        } else {
          handledStripeReturn.current = false;
        }
      }
    };

    finishStripeReturn();
  }, [base, token]);

  return (
    <section className="approved-extra-hours-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Extra hours</div>
          <h1>Extra hours</h1>
          <p>Review approved courses, credit hours, price per hour, subtotals and total cost.</p>
        </div>
        <span className="status-chip">Approved charges</span>
      </div>

      {error && (
        <div className="notice error-notice approved-extra-hours-error" role="alert">
          <span className="notice-icon">!</span>
          <div>
            <b>We couldn’t load your approved requests</b>
            <p>{error}</p>
            <button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button>
          </div>
        </div>
      )}
      {paymentNotice && (
        <div className="notice success-notice approved-extra-hours-payment-notice" role="status">
          {paymentNotice}
          <button type="button" className="quiet-button" onClick={() => setPaymentNotice('')}>Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="wallet-loading" role="status">
          <span className="transcript-spinner" />
          <span>Loading approved extra-hours requests…</span>
        </div>
      ) : !error && requests.length === 0 ? (
        <div className="approved-extra-hours-empty">
          <span>EGP</span>
          <b>No approved extra-hours requests yet</b>
          <p>Coordinator-approved requests will appear here with their course-by-course cost breakdown.</p>
        </div>
      ) : !error && (
        <div className="approved-extra-hours-list">
          {requests.map(request => (
            <article className="approved-extra-hours-card" key={request.id}>
              <header className="approved-extra-hours-header" dir="ltr">
                <div>
                  <span className="approved-extra-hours-eyebrow">COORDINATOR APPROVED</span>
                  <h2>{request.term?.season || 'Academic term'} {request.term?.academicYear || ''}</h2>
                  <p>Approved {date(request.approvedAt)}</p>
                </div>
                <span className="approved-extra-hours-badge">Approved</span>
              </header>

              <div className="approved-extra-hours-table-wrap">
                <table className="approved-extra-hours-table">
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Course type</th>
                      <th>Credit hours</th>
                      <th>Price per hour</th>
                      <th>Subtotal</th>
                      <th>Receipt</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {request.courses.map((course, index) => (
                      <tr key={`${request.id}-${course.code || index}`}>
                        <td>
                          <b>{course.code || 'Course'}</b>
                          {course.name && <small>{course.name}</small>}
                        </td>
                        <td>{courseKind(course.kind)}</td>
                        <td>{course.hours}</td>
                        <td>{money(course.pricePerHour, request.currency)} / hour</td>
                        <td><b>{money(course.subtotal, request.currency)}</b></td>
                        <td>
                          {['paid', 'deferred'].includes(course.settlement?.status) ? (
                            <button
                              type="button"
                              className="approved-extra-hours-pay-link"
                              aria-label={`View receipt for ${course.code || 'course'}`}
                              onClick={() => setReceiptCourse({ requestId: request.id, courseIndex: index })}
                            >
                              View receipt
                            </button>
                          ) : <span className="approved-extra-hours-awaiting">Awaiting</span>}
                        </td>
                        <td>
                          {course.settlement?.status === 'paid' ? (
                            <span className="approved-extra-hours-settlement-badge">Paid</span>
                          ) : course.settlement?.option === 'next-installment' &&
                            course.settlement?.status === 'deferred' ? (
                            <span className="approved-extra-hours-settlement-badge">
                              Added to next installment
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="approved-extra-hours-pay-link"
                              aria-label={`Choose payment for ${course.code || 'course'}`}
                              onClick={() => {
                                setPaymentMethodChoice(false);
                                setSettlementError('');
                                setPaymentCourse({
                                  requestId: request.id,
                                  courseIndex: index,
                                  course,
                                  currency: request.currency
                                });
                              }}
                            >
                              Pay
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4}>Total cost</td>
                      <td>{money(request.totalCost, request.currency)}</td>
                      <td />
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>

              {request.response && (
                <div className="approved-extra-hours-response" dir="ltr">
                  <b>Coordinator response</b>
                  <p>{request.response}</p>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {receiptCourse && (
        <ExtraHoursReceiptDialog
          base={base}
          token={token}
          selection={receiptCourse}
          onClose={() => setReceiptCourse(null)}
        />
      )}

      {paymentCourse && (
        <div
          className="approved-extra-hours-payment-backdrop"
          onClick={() => setPaymentCourse(null)}
        >
          <section
            className="approved-extra-hours-payment-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="approved-extra-hours-payment-title"
            onClick={event => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              aria-label="Close payment options"
              onClick={() => {
                setPaymentCourse(null);
                setPaymentMethodChoice(false);
                setSettlementError('');
              }}
            >
              ×
            </button>
            <h2 id="approved-extra-hours-payment-title">
              {paymentMethodChoice ? 'Choose payment method' : 'Choose how to pay'}
            </h2>
            <p>
              {paymentCourse.course.code}
              {paymentCourse.course.name ? ` · ${paymentCourse.course.name}` : ''}
              {' — '}
              {money(paymentCourse.course.subtotal, paymentCourse.currency)}
            </p>
            {settlementError && <p className="approved-extra-hours-settlement-error" role="alert">{settlementError}</p>}
            <div className="approved-extra-hours-payment-actions">
              {paymentMethodChoice ? (
                <>
                  <button type="button" className="action-submit" disabled={settling} onClick={payFromWallet}>
                    {settling ? 'Processing…' : 'Pay from wallet'}
                  </button>
                  <button type="button" className="quiet-button" disabled={settling} onClick={payByStripe}>
                    {settling ? 'Opening Stripe…' : 'Pay by Stripe (test mode)'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="action-submit"
                    onClick={() => {
                      setSettlementError('');
                      setPaymentMethodChoice(true);
                    }}
                  >
                    Pay now
                  </button>
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => {
                      setSettlementError('');
                      setConfirmCourse(paymentCourse);
                    }}
                  >
                    Add it to next installment
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {confirmCourse && (
        <div
          className="approved-extra-hours-payment-backdrop"
          onClick={() => !settling && setConfirmCourse(null)}
        >
          <section
            className="approved-extra-hours-payment-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="approved-extra-hours-confirm-title"
            onClick={event => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              aria-label="Close confirmation"
              disabled={settling}
              onClick={() => setConfirmCourse(null)}
            >
              ×
            </button>
            <h2 id="approved-extra-hours-confirm-title">Confirm payment method</h2>
            <p>
              Are you sure you want to add this course to your next installments?
              <br />
              <b>{confirmCourse.course.code}</b> — {money(confirmCourse.course.subtotal, confirmCourse.currency)}
            </p>
            {settlementError && <p className="approved-extra-hours-settlement-error" role="alert">{settlementError}</p>}
            <div className="approved-extra-hours-payment-actions">
              <button type="button" className="action-submit" disabled={settling} onClick={deferCourse}>
                {settling ? 'Saving…' : 'Yes'}
              </button>
              <button
                type="button"
                className="quiet-button"
                disabled={settling}
                onClick={() => setConfirmCourse(null)}
              >
                No
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
