import { CHECKOUT_STYLE_VERSION, appearanceParams, checkoutLines, checkoutPictures } from './stripeCheckoutAppearance.js';

export class StripeCheckoutError extends Error {
  constructor(status, message, type) {
    super(message);
    this.status = status;
    this.type = type;
  }
}

function stripeKey() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !key.startsWith('sk_test_')) {
    throw new StripeCheckoutError(503, 'Stripe test mode is not configured. Set STRIPE_SECRET_KEY to a Stripe test secret key.');
  }
  return key;
}

// The card fields can be shown on our own payment page once the (public) test key is set; otherwise Stripe's page is used.
const IN_PAGE_VERSION = '2026-11-18.endive';
export function inPageCheckoutKey() {
  const key = process.env.STRIPE_PUBLISHABLE_KEY;
  return key?.startsWith('pk_test_') ? key : null;
}

async function stripeRequest(path, { method = 'GET', body, idempotencyKey, version } = {}) {
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    signal: AbortSignal.timeout(20000),
    method,
    headers: {
      Authorization: `Bearer ${stripeKey()}`,
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      ...(version ? { 'Stripe-Version': version } : {}),
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {})
    },
    ...(body ? { body: body.toString() } : {})
  });
  const result = await response.json();
  if (!response.ok) {
    throw new StripeCheckoutError(502, result.error?.message || 'Stripe could not process the checkout request.', result.error?.type);
  }
  return result;
}

const refused = error => ['invalid_request_error', 'idempotency_error'].includes(error.type);

// Opens a checkout with one line per course and the look of the system. If Stripe refuses the look, the same charge opens without it.
async function openCheckout({ lines, params, idempotencyKey, inPage }) {
  const charge = { mode: 'payment', ...params };
  lines.forEach((line, index) => {
    const item = `line_items[${index}]`;
    charge[`${item}[price_data][currency]`] = 'egp';
    charge[`${item}[price_data][unit_amount]`] = String(line.amountPiasters);
    charge[`${item}[price_data][product_data][name]`] = line.name;
    if (line.description) charge[`${item}[price_data][product_data][description]`] = line.description;
    charge[`${item}[quantity]`] = '1';
  });
  if (inPage) {
    const { success_url: returnUrl, cancel_url: _cancel, ...own } = charge;
    try {
      return await stripeRequest('/checkout/sessions', { method: 'POST', idempotencyKey: `${idempotencyKey}-page`, version: IN_PAGE_VERSION,
        body: new URLSearchParams({ ...own, ui_mode: 'elements', return_url: returnUrl, 'payment_method_types[0]': 'card' }) });
    } catch (error) {
      if (!refused(error)) throw error;
      console.warn('Stripe refused the in-page checkout:', error.message);
    }
  }
  const pictures = await checkoutPictures(stripeKey());
  try {
    return await stripeRequest('/checkout/sessions', { method: 'POST', idempotencyKey, version: CHECKOUT_STYLE_VERSION,
      body: new URLSearchParams({ ...charge, ...appearanceParams(lines, pictures) }) });
  } catch (error) {
    if (!refused(error)) throw error;
    console.warn('Stripe refused the checkout appearance:', error.message);
    return stripeRequest('/checkout/sessions', { method: 'POST', idempotencyKey: idempotencyKey && `${idempotencyKey}-plain`, body: new URLSearchParams(charge) });
  }
}

export async function createStripeCheckoutSession({ requestId, courseIndex, studentId, course, amountPiasters }) {
  const frontend = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const lines = checkoutLines([{ code: course.code, kind: course.kind, hours: Number(course.hours), pricePerHourPiasters: Math.round(Number(course.ratePerHour) * 100), amountPiasters }]);
  const params = {
    client_reference_id: `${requestId}:${courseIndex}`,
    'metadata[requestId]': requestId,
    'metadata[courseIndex]': String(courseIndex),
    'metadata[studentId]': studentId,
    success_url: `${frontend}/?extraHoursPayment=success&requestId=${encodeURIComponent(requestId)}&courseIndex=${courseIndex}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${frontend}/?extraHoursPayment=cancelled&requestId=${encodeURIComponent(requestId)}&courseIndex=${courseIndex}`
  };
  return openCheckout({ lines, params });
}

export async function getStripeCheckoutSession(sessionId) {
  return stripeRequest(`/checkout/sessions/${encodeURIComponent(sessionId)}`);
}

export async function createSemesterStripeCheckoutSession(payment, { inPage = false } = {}) {
  const frontend = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const paymentId = String(payment._id);
  const courses = checkoutLines(payment.allocations, payment.term);
  // The lines must add up to the charged amount.
  const lines = courses.reduce((sum, line) => sum + line.amountPiasters, 0) === payment.amountPiasters ? courses
    : [{ name: `Extra hours: ${payment.term.season} ${payment.term.academicYear}`, picture: 'new-course', amountPiasters: payment.amountPiasters }];
  const params = {
    client_reference_id: paymentId,
    'metadata[semesterPaymentId]': paymentId,
    'metadata[studentId]': payment.studentId,
    success_url: `${frontend}/?extraHoursPayment=success&semesterPaymentId=${paymentId}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${frontend}/?extraHoursPayment=cancelled&semesterPaymentId=${paymentId}`
  };
  return openCheckout({ lines, params, inPage, idempotencyKey: `extra-hours-semester-${paymentId}` });
}

export async function expireStripeCheckoutSession(sessionId) {
  return stripeRequest(`/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, { method: 'POST' });
}
