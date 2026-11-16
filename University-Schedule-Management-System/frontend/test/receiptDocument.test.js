import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createReceiptPdf, receiptRows } from '../src/receiptDocument.js';

const paid = {
  type: 'paid-receipt', title: 'Payment receipt', status: 'Paid',
  studentName: 'Test Student', studentId: '64-10002', requestId: 'request-123',
  courses: ['CSEN 102'], term: { season: 'Winter', academicYear: '2026-2027' },
  currency: 'EGP', amount: 1600, date: '2026-11-10T23:30:00Z',
  paymentMethod: 'wallet', transactionReference: 'EH-WALLET-123-0', notice: null
};
const deferred = {
  ...paid, type: 'deferred-confirmation', title: 'Deferred-payment confirmation',
  status: 'Not Paid – Deferred', installment: 'Next installment',
  paymentMethod: null, transactionReference: null, deferredChargeReference: 'DEF-123-0',
  notice: 'This document confirms that the charge has been added to the next installment. It does not constitute proof of payment.'
};

// A PNG stands in for the browser-rendered receipt in these Node tests.
// Browser checks exercise the actual DOM capture and downloaded PDF.
const capture = async () => ({
  width: 760, height: 850,
  toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
});

describe('Payment document display and PDF', () => {
  it('shows paid amounts, payment methods, transaction references and the Cairo payment date', () => {
    const rows = Object.fromEntries(receiptRows(paid));
    assert.match(rows['Amount paid'], /1,600/);
    assert.equal(rows['Payment method'], 'Wallet');
    assert.equal(rows['Transaction reference'], paid.transactionReference);
    assert.equal(rows['Payment date'], 'November 11, 2026');
    assert.equal(rows['Amount due'], undefined);
    assert.equal(Object.fromEntries(receiptRows({ ...paid, paymentMethod: 'gateway' }))['Payment method'], 'Stripe');
  });

  it('shows deferral details without presenting the amount as paid', () => {
    const rows = Object.fromEntries(receiptRows(deferred));
    assert.equal(rows.Installment, 'Next installment');
    assert.match(rows['Amount due'], /1,600/);
    assert.equal(rows['Confirmation date'], 'November 11, 2026');
    assert.equal(rows['Payment status'], 'Not Paid – Deferred');
    assert.equal(rows['Deferred-charge reference'], 'DEF-123-0');
    for (const label of ['Amount paid', 'Payment date', 'Payment method', 'Transaction reference']) {
      assert.equal(rows[label], undefined);
    }
  });

  it('creates a real paid PDF containing the payment method and transaction reference', async () => {
    const pdf = await createReceiptPdf(paid, null, capture);
    const content = pdf.output();
    assert.ok(content.startsWith('%PDF-'));
    assert.match(content, /\/Subtype \/Image/);
    for (const value of ['Payment receipt', 'Amount paid', 'Wallet', paid.transactionReference]) {
      assert.ok(content.includes(value), value);
    }
    assert.ok(!content.includes('Deferred-payment confirmation'));
  });

  it('creates a deferred PDF with its original details and no proof-of-payment label', async () => {
    const pdf = await createReceiptPdf(deferred, null, capture);
    const content = pdf.output();
    for (const value of ['Deferred-payment confirmation', 'Next installment', 'Amount due', 'Confirmation date', 'Not Paid - Deferred', deferred.deferredChargeReference]) {
      assert.ok(content.includes(value), value);
    }
    // PDF text operators split wrapped paragraphs across lines.
    const text = [...content.matchAll(/\(([^\n]*)\) Tj/g)].map(match => match[1]).join(' ');
    assert.ok(text.includes('does not constitute proof of payment.'));
    for (const value of ['Payment receipt', 'Amount paid', 'Transaction reference']) {
      assert.ok(!content.includes(value), value);
    }
  });

  it('exports the supplied receipt element and paginates long content', async () => {
    const element = { getBoundingClientRect: () => ({ width: 760, top: 0 }), querySelectorAll: () => [] };
    const pdf = await createReceiptPdf(paid, element, async actual => {
      assert.equal(actual, element);
      return { ...await capture(), height: 2500 };
    });
    assert.equal(pdf.getNumberOfPages(), 3);
    assert.match(pdf.output(), /3 Tr/); // Searchable text is invisible; the image supplies the visual layout.
  });

  it('propagates capture failures instead of producing a different-looking PDF', async () => {
    await assert.rejects(createReceiptPdf(paid, null, async () => { throw Error('Capture failed'); }), /Capture failed/);
  });
});
