import './schedule-export.css';

const EXPORT_WIDTH = 1440;
const PAGE_WIDTH_MM = 297;
const PAGE_HEIGHT_MM = 210;
const MARGIN_MM = 8;
const PIXELS_PER_MM = 96 / 25.4;

function normalizeModernColors(clonedDocument) {
  const canvas = clonedDocument.createElement('canvas');
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) return;

  const normalizeValue = value => value.replace(/color\([^)]*\)/gi, modernColor => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = '#000000';
    context.fillStyle = modernColor;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
    return `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`;
  });

  // Newer browsers expose computed colors as color(srgb ...), which
  // html2canvas 1.x cannot parse. Convert only those declarations in the
  // export clone; the live page and browser print remain untouched.
  clonedDocument.querySelectorAll('*').forEach(element => {
    const computed = clonedDocument.defaultView.getComputedStyle(element);
    for (let index = 0; index < computed.length; index += 1) {
      const property = computed[index];
      const value = computed.getPropertyValue(property);
      if (/color\(/i.test(value)) element.style.setProperty(property, normalizeValue(value));
    }
  });
}

function createSurface(source) {
  if (!source) throw new Error('The weekly timetable is unavailable.');
  const host = document.createElement('div');
  host.className = 'schedule-export-staging';
  host.setAttribute('aria-hidden', 'true');
  const isScheduleDocument = source.matches?.('.schedule-document');
  const surface = isScheduleDocument ? source.cloneNode(false) : source.cloneNode(true);
  surface.classList.add('schedule-export-surface');
  surface.style.width = `${EXPORT_WIDTH}px`;
  if (isScheduleDocument) {
    const printableSections = [
      source.querySelector('.schedule-banner'),
      source.querySelector('.schedule-print-student-details') || source.querySelector('.schedule-student'),
      source.querySelector('.schedule-timetable'),
      source.querySelector('.schedule-footer')
    ];
    printableSections.filter(Boolean).forEach(section => surface.append(section.cloneNode(true)));
  }
  surface.querySelectorAll('button, [data-export-ignore]').forEach(element => element.remove());
  surface.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  host.append(surface);
  document.body.append(host);
  const height = Math.ceil(surface.getBoundingClientRect().height);
  return {host, surface, height};
}

function createPrintSheet(source, { offscreen = false } = {}) {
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
  sheet.style.display = 'block';
  sheet.style.width = `${PAGE_WIDTH_MM - 2 * MARGIN_MM}mm`;
  sheet.style.height = `${PAGE_HEIGHT_MM - 2 * MARGIN_MM - 1}mm`;
  sheet.style.overflow = 'hidden';
  sheet.style.margin = '0';
  sheet.style.padding = '0';
  if (offscreen) {
    sheet.style.position = 'fixed';
    sheet.style.left = '-100000px';
    sheet.style.top = '0';
  }
  sheet.append(surface);
  host.replaceWith(sheet);
  return sheet;
}

// Active while an exportable schedule is open. Also covers Ctrl+P.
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
  const sheet = createPrintSheet(source, {offscreen: true});
  try {
    // Let the browser finish layout and font substitution before rasterizing.
    // This matters for schedules opened immediately before pressing Download.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const width = sheet.offsetWidth;
    const height = sheet.offsetHeight;
    const canvasOptions = {
      backgroundColor: '#ffffff',
      width,
      height,
      windowWidth: Math.max(EXPORT_WIDTH, width),
      windowHeight: Math.max(900, height),
      scrollX: 0,
      scrollY: 0,
      logging: false,
      onclone(clonedDocument) {
        // Match the light palette used by the browser's print stylesheet,
        // even when the live app is currently in dark mode.
        clonedDocument.documentElement.setAttribute('data-theme', 'light');
        normalizeModernColors(clonedDocument);
        const clonedSheet = clonedDocument.querySelector('.student-schedule-print-sheet');
        if (clonedSheet) {
          clonedSheet.style.left = '0';
          clonedSheet.style.top = '0';
        }
      }
    };
    let canvas;
    try {
      canvas = await html2canvas(sheet, {...canvasOptions, scale: 2});
    } catch (renderError) {
      // Retry at standard resolution if a device cannot allocate the
      // high-resolution canvas. The printed layout and content stay identical.
      console.warn('High-resolution schedule PDF rendering failed; retrying at standard resolution.', renderError);
      canvas = await html2canvas(sheet, {...canvasOptions, scale: 1});
    }
    const pdf = new jsPDF({orientation: 'landscape', unit: 'mm', format: 'a4'});
    pdf.addImage(
      canvas,
      'PNG',
      MARGIN_MM,
      MARGIN_MM,
      PAGE_WIDTH_MM - 2 * MARGIN_MM,
      PAGE_HEIGHT_MM - 2 * MARGIN_MM - 1,
      undefined,
      'FAST'
    );
    pdf.save(fileName);
  } catch (error) {
    console.error('Could not download the schedule PDF.', error);
    throw error;
  } finally {
    sheet.remove();
  }
}
