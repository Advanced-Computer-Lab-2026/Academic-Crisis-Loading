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

export async function captureReceiptCanvas(element) {
  if (!element?.isConnected) throw Error('The receipt is no longer open.');
  const { default: html2canvas } = await import('html2canvas');
  const owner = element.ownerDocument;
  await owner.fonts?.ready;
  const width = element.getBoundingClientRect().width;
  const font = owner.defaultView.getComputedStyle(element).fontFamily;
  // Copy only the receipt into an unclipped container. The dialog's scroll
  // position, close button, download toolbar and notifications are not exported.
  const copy = element.cloneNode(true);
  copy.removeAttribute('id');
  copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
  Object.assign(copy.style, {
    position: 'absolute', left: '-10000px', top: '0', width: `${width}px`,
    maxHeight: 'none', overflow: 'visible', fontFamily: font, boxSizing: 'border-box'
  });
  owner.body.append(copy);
  try {
    return await html2canvas(copy, { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true });
  } finally {
    copy.remove();
  }
}

export async function createReceiptPdf(document, element, capture = captureReceiptCanvas) {
  const [{ jsPDF }, canvas] = await Promise.all([import('jspdf'), capture(element)]);
  if (!canvas.width || !canvas.height) throw Error('The receipt could not be rendered.');
  const pdf = new jsPDF();
  pdf.setProperties({ title: document.title, subject: document.status });
  const margin = 12;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  const height = pdf.internal.pageSize.getHeight() - margin * 2;
  const mmPerPixel = width / canvas.width;
  const pagePixels = height / mmPerPixel;
  const bounds = element?.getBoundingClientRect();
  const scale = bounds?.width ? canvas.width / bounds.width : 1;
  const breaks = bounds ? [...element.querySelectorAll('header, .extra-hours-receipt-amount, dl > div, .extra-hours-receipt-notice, .extra-hours-receipt-footnote')]
    .map(node => (node.getBoundingClientRect().bottom - bounds.top) * scale) : [];
  const image = canvas.toDataURL('image/png');
  let start = 0;
  while (start < canvas.height) {
    if (start) pdf.addPage();
    const limit = Math.min(canvas.height, start + pagePixels);
    // Keep a detail row together when the receipt spans multiple pages.
    const end = limit === canvas.height ? limit : breaks.filter(value => value > start + 1 && value <= limit).at(-1) || limit;
    pdf.saveGraphicsState();
    pdf.rect(margin, margin, width, (end - start) * mmPerPixel).clip().discardPath();
    pdf.addImage(image, 'PNG', margin, margin - start * mmPerPixel, width, canvas.height * mmPerPixel, 'receipt', 'FAST');
    pdf.restoreGraphicsState();
    start = end;
  }
  // Retain searchable receipt data underneath the exact visual export.
  pdf.setPage(1);
  pdf.setFontSize(8);
  const ascii = value => String(value ?? '').replace(/[–—]/g, '-');
  const text = [document.title, ...receiptRows(document).map(row => row.join(': ')), document.notice || ''].map(ascii);
  pdf.text(pdf.splitTextToSize(text.join('\n'), width), margin, margin, { renderingMode: 'invisible' });
  return pdf;
}
