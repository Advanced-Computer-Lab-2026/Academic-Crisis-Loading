import './schedule-export.css';

const EXPORT_WIDTH = 1440;
const PAGE_WIDTH_MM = 297;
const PAGE_HEIGHT_MM = 210;
const MARGIN_MM = 8;
const PIXELS_PER_MM = 96 / 25.4;

function createSurface(source) {
  if (!source) throw new Error('The weekly timetable is unavailable.');
  const host = document.createElement('div');
  host.className = 'schedule-export-staging';
  host.setAttribute('aria-hidden', 'true');
  const surface = source.cloneNode(true);
  surface.classList.add('schedule-export-surface');
  surface.style.width = `${EXPORT_WIDTH}px`;
  surface.querySelectorAll('button, [data-export-ignore]').forEach(element => element.remove());
  surface.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  host.append(surface);
  document.body.append(host);
  const height = Math.ceil(surface.getBoundingClientRect().height);
  return {host, surface, height};
}

function createPrintSheet(source) {
  const {host, surface, height} = createSurface(source);
  const sheet = document.createElement('div');
  sheet.className = 'student-schedule-print-sheet';
  sheet.setAttribute('aria-hidden', 'true');
  // A small height allowance avoids an extra page from fractional printer pixels.
  const width = (PAGE_WIDTH_MM - 2 * MARGIN_MM) * PIXELS_PER_MM;
  const pageHeight = (PAGE_HEIGHT_MM - 2 * MARGIN_MM - 1) * PIXELS_PER_MM;
  const scale = Math.min(width / EXPORT_WIDTH, pageHeight / Math.max(1, height));
  surface.style.transform = `scale(${scale})`;
  surface.style.transformOrigin = 'top left';
  sheet.append(surface);
  host.replaceWith(sheet);
  return sheet;
}

// Active only while a student is viewing an exportable schedule. Also covers Ctrl+P.
export function enableTimetablePrinting(getSource) {
  const pageStyle = document.createElement('style');
  pageStyle.dataset.studentSchedulePrint = '';
  pageStyle.textContent = '@page { size: A4 landscape; margin: 8mm; }';
  document.head.append(pageStyle);
  let sheet = null;

  function cleanupSheet() {
    sheet?.remove();
    sheet = null;
    document.body.classList.remove('student-schedule-printing');
  }
  function prepare() {
    cleanupSheet();
    const source = getSource();
    if (!source) return;
    sheet = createPrintSheet(source);
    document.body.classList.add('student-schedule-printing');
  }

  window.addEventListener('beforeprint', prepare);
  window.addEventListener('afterprint', cleanupSheet);
  return () => {
    window.removeEventListener('beforeprint', prepare);
    window.removeEventListener('afterprint', cleanupSheet);
    cleanupSheet();
    pageStyle.remove();
  };
}

export async function downloadTimetablePdf(source, fileName) {
  const [{default: html2canvas}, {jsPDF}] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
    document.fonts?.ready
  ]);
  const {host, surface, height} = createSurface(source);
  try {
    const canvas = await html2canvas(surface, {
      backgroundColor: '#ffffff',
      scale: 2,
      width: EXPORT_WIDTH,
      height,
      windowWidth: EXPORT_WIDTH,
      windowHeight: Math.max(900, height),
      scrollX: 0,
      scrollY: 0,
      logging: false,
      onclone(clonedDocument) {
        const staging = clonedDocument.querySelector('.schedule-export-staging');
        if (staging) staging.style.left = '0';
      }
    });
    const pdf = new jsPDF({orientation: 'landscape', unit: 'mm', format: 'a4'});
    const scale = Math.min(
      (PAGE_WIDTH_MM - 2 * MARGIN_MM) / canvas.width,
      (PAGE_HEIGHT_MM - 2 * MARGIN_MM) / canvas.height
    );
    pdf.addImage(canvas, 'PNG', MARGIN_MM, MARGIN_MM, canvas.width * scale, canvas.height * scale, undefined, 'FAST');
    pdf.save(fileName);
  } finally {
    host.remove();
  }
}
