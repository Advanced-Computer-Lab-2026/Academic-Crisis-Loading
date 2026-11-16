export class StripeCheckoutError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function stripeKey() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !key.startsWith('sk_test_')) {
    throw new StripeCheckoutError(503, 'Stripe test mode is not configured. Set STRIPE_SECRET_KEY to a Stripe test secret key.');
  }
  return key;
}

async function stripeRequest(path, { method = 'GET', body, idempotencyKey } = {}) {
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    signal: AbortSignal.timeout(20000),
    method,
    headers: {
      Authorization: `Bearer ${stripeKey()}`,
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {})
    },
    ...(body ? { body: body.toString() } : {})
  });
  const result = await response.json();
  if (!response.ok) {
    throw new StripeCheckoutError(502, result.error?.message || 'Stripe could not process the checkout request.');
  }
  return result;
}

export async function createStripeCheckoutSession({ requestId, courseIndex, studentId, course, amountPiasters }) {
  const frontend = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const params = new URLSearchParams({
    mode: 'payment',
    'line_items[0][price_data][currency]': 'egp',
    'line_items[0][price_data][unit_amount]': String(amountPiasters),
    'line_items[0][price_data][product_data][name]': `Extra hours: ${course.code}`,
    'line_items[0][quantity]': '1',
    client_reference_id: `${requestId}:${courseIndex}`,
    'metadata[requestId]': requestId,
    'metadata[courseIndex]': String(courseIndex),
    'metadata[studentId]': studentId,
    success_url: `${frontend}/?extraHoursPayment=success&requestId=${encodeURIComponent(requestId)}&courseIndex=${courseIndex}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${frontend}/?extraHoursPayment=cancelled&requestId=${encodeURIComponent(requestId)}&courseIndex=${courseIndex}`
  });
  return stripeRequest('/checkout/sessions', { method: 'POST', body: params });
}

export async function getStripeCheckoutSession(sessionId) {
  return stripeRequest(`/checkout/sessions/${encodeURIComponent(sessionId)}`);
}

export async function createSemesterStripeCheckoutSession(payment) {
  const frontend = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const paymentId = String(payment._id);
  const params = new URLSearchParams({
    mode: 'payment',
    'line_items[0][price_data][currency]': 'egp',
    'line_items[0][price_data][unit_amount]': String(payment.amountPiasters),
    'line_items[0][price_data][product_data][name]': `Extra hours: ${payment.term.season} ${payment.term.academicYear}`,
    'line_items[0][quantity]': '1',
    client_reference_id: paymentId,
    'metadata[semesterPaymentId]': paymentId,
    'metadata[studentId]': payment.studentId,
    success_url: `${frontend}/?extraHoursPayment=success&semesterPaymentId=${paymentId}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${frontend}/?extraHoursPayment=cancelled&semesterPaymentId=${paymentId}`
  });
  return stripeRequest('/checkout/sessions', { method: 'POST', body: params, idempotencyKey: `extra-hours-semester-${paymentId}` });
}

export async function expireStripeCheckoutSession(sessionId) {
  return stripeRequest(`/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, { method: 'POST' });
}
