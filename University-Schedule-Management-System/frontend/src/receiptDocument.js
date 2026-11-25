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

const SCALE = 3;
const RECEIPT_FONT = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&display=swap'; // as in receipt.css

const dataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

// A drawn image cannot load fonts itself, so the receipt's font goes into it.
async function embeddedFonts() {
  const get = async url => {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw Error('The receipt font could not be loaded.');
    return response;
  };
  const sheet = await (await get(RECEIPT_FONT)).text();
  const faces = sheet.split('/* latin */').slice(1).map(part => part.slice(0, part.indexOf('}') + 1));
  return (await Promise.all(faces.map(async face => {
    const url = face.match(/url\((https:[^)]+)\)/)[1];
    return face.replace(url, await dataUrl(await (await get(url)).blob()));
  }))).join('\n');
}

// The lines a text is broken into on screen.
function linesOf(text) {
  const range = text.ownerDocument.createRange();
  const lines = [''];
  let previous = null;
  [...text.data].reduce((start, char) => {
    range.setStart(text, start);
    range.setEnd(text, start + char.length);
    const box = range.getClientRects()[0];
    if (box?.width) {
      if (previous && box.top - previous.top > box.height / 2) lines.push('');
      previous = box;
    }
    lines[lines.length - 1] += char;
    return start + char.length;
  }, 0);
  return lines.map(line => line.trim());
}

// Gives the copy of an element the exact look of the element on screen. Text can be a fraction wider in the drawn image,
// so widths are left open and lines are broken where the screen breaks them.
function copyLook(source, copy) {
  const owner = source.ownerDocument;
  const drawing = source.localName === 'svg'; // drawn by its own attributes
  const look = owner.defaultView.getComputedStyle(source);
  for (const name of look) if (drawing || !['width', 'inline-size'].includes(name)) copy.style.setProperty(name, look.getPropertyValue(name));
  copy.style.animation = 'none';
  copy.style.transition = 'none';
  if (drawing) return;
  copy.style.whiteSpace = 'nowrap';
  const copies = [...copy.childNodes];
  [...source.childNodes].forEach((child, index) => {
    if (child.nodeType === 1) copyLook(child, copies[index]);
    else if (child.nodeType === 3 && child.data.trim()) copies[index].replaceWith(...linesOf(child).flatMap((line, row) => row ? [owner.createElement('br'), line] : [line]));
  });
}

// The browser draws the receipt itself, so the PDF is the receipt on screen to the pixel.
async function drawReceipt(element) {
  const owner = element.ownerDocument;
  const fonts = await embeddedFonts();
  // Its own size, also when it is shown smaller to fit the screen.
  const bounds = element.getBoundingClientRect();
  const width = element.offsetWidth;
  const height = bounds.height * width / bounds.width;
  const copy = element.cloneNode(true);
  copyLook(element, copy);
  copy.style.width = `${width}px`;
  const style = owner.createElement('style');
  style.textContent = fonts;
  copy.prepend(style);
  copy.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="100%" height="100%">${new XMLSerializer().serializeToString(copy)}</foreignObject></svg>`;
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await image.decode();
  const canvas = owner.createElement('canvas');
  canvas.width = Math.round(width * SCALE);
  canvas.height = Math.round(height * SCALE);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  context.getImageData(0, 0, 1, 1); // some browsers do not allow reading such an image
  return canvas;
}

export async function captureReceiptCanvas(element) {
  if (!element?.isConnected) throw Error('The receipt is no longer open.');
  const owner = element.ownerDocument;
  await owner.fonts?.ready;
  try {
    return await drawReceipt(element);
  } catch (error) {
    console.warn('The receipt is drawn another way:', error.message);
  }
  const { default: html2canvas } = await import('html2canvas');
  const width = element.offsetWidth;
  // Copy only the receipt into an unclipped container. The dialog's scroll
  // position, close button, download toolbar and notifications are not exported.
  const copy = element.cloneNode(true);
  copy.classList.add('is-copy');
  copy.removeAttribute('id');
  // The drawn paper refers to its own colours by id.
  copy.querySelectorAll('[id]:not(svg [id])').forEach(node => node.removeAttribute('id'));
  Object.assign(copy.style, {
    position: 'absolute', left: '-10000px', top: '0', width: `${width}px`, minHeight: '0',
    maxHeight: 'none', overflow: 'visible', boxSizing: 'border-box'
  });
  owner.body.append(copy);
  try {
    return await html2canvas(copy, { scale: SCALE, backgroundColor: '#ffffff', logging: false, useCORS: true });
  } finally {
    copy.remove();
  }
}

export async function createReceiptPdf(document, element, capture = captureReceiptCanvas) {
  const [{ jsPDF }, canvas] = await Promise.all([import('jspdf'), capture(element)]);
  if (!canvas.width || !canvas.height) throw Error('The receipt could not be rendered.');
  // One page exactly as large as the receipt on screen, so both look the same.
  const width = (element?.offsetWidth || canvas.width) * 25.4 / 96;
  const height = width * canvas.height / canvas.width;
  const pdf = new jsPDF({ unit: 'mm', format: [width, height], orientation: width > height ? 'landscape' : 'portrait' });
  pdf.setProperties({ title: document.title, subject: document.status });
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, width, height, 'receipt', 'FAST');
  // Retain searchable receipt data underneath the exact visual export.
  pdf.setFontSize(8);
  const ascii = value => String(value ?? '').replace(/[–—]/g, '-');
  const text = [document.title, ...receiptRows(document).map(row => row.join(': ')), document.notice || ''].map(ascii);
  pdf.text(pdf.splitTextToSize(text.join('\n'), width - 20), 10, 10, { renderingMode: 'invisible' });
  return pdf;
}
