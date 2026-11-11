const money = document => new Intl.NumberFormat('en-EG', {
  style: 'currency', currency: document.currency, minimumFractionDigits: 2
}).format(document.amount);

export function receiptRows(document) {
  const deferred = document.type === 'deferred-confirmation';
  const rows = [
    ['Student', document.studentName || '—'],
    ['Student ID', document.studentId],
    ['Course', document.courses.join(', ')],
    ['Academic term', [document.term?.season, document.term?.academicYear].filter(Boolean).join(' ') || '—']
  ];
  if (document.installment) rows.push(['Installment', document.installment]);
  rows.push(
    [deferred ? 'Amount due' : 'Amount paid', money(document)],
    [deferred ? 'Confirmation date' : 'Payment date', new Intl.DateTimeFormat('en-EG', {
      dateStyle: 'long', timeZone: 'Africa/Cairo'
    }).format(new Date(document.date))],
    ['Payment status', document.status]
  );
  if (deferred) {
    rows.push(['Deferred-charge reference', document.deferredChargeReference]);
  } else {
    rows.push(
      ['Payment method', ({ wallet: 'Wallet', gateway: 'Stripe' })[document.paymentMethod] || document.paymentMethod],
      ['Transaction reference', document.transactionReference]
    );
  }
  rows.push(['Request reference', document.requestId]);
  return rows;
}

export async function createReceiptPdf(document) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'), import('jspdf-autotable')
  ]);
  const pdf = new jsPDF();
  const ascii = value => String(value ?? '').replace(/[–—]/g, '-');
  pdf.setProperties({ title: document.title, subject: document.status });
  pdf.setFontSize(18);
  pdf.text(document.title, 14, 22);
  pdf.setFontSize(11);
  pdf.text(document.type === 'deferred-confirmation' ? 'DEFERRED' : 'PAID', 14, 32);
  autoTable(pdf, {
    startY: 40,
    body: receiptRows(document).map(row => row.map(ascii)),
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 4, overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 55, fontStyle: 'bold' } },
    margin: { bottom: 35 }
  });
  if (document.notice) {
    const lines = pdf.splitTextToSize(ascii(document.notice), 180);
    let y = pdf.lastAutoTable.finalY + 12;
    if (y + lines.length * 6 > 280) {
      pdf.addPage();
      y = 20;
    }
    pdf.text(lines, 14, y);
  }
  return pdf;
}
