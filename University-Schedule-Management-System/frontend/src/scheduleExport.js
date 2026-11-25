import './schedule-export.css';
import {requiredSlotHeight} from './timetableLayout.js';

const EXPORT_WIDTH = 1440;
const MAX_EXPORT_WIDTH = 2600;
const MIN_SLOT_HEIGHT = 14;
const TEXT_SCALES = [1.4, 1.3, 1.2, 1.1, 1];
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
    // Icons are drawn as separate images, so currentColor must be written on each one.
    if (element.tagName.toLowerCase() === 'svg') element.style.color = computed.color;
    for (let index = 0; index < computed.length; index += 1) {
      const property = computed[index];
      const value = computed.getPropertyValue(property);
      if (/color\(/i.test(value)) element.style.setProperty(property, normalizeValue(value));
    }
  });
}

// Shapes the copy to the page: the largest text that fits an A4 landscape sheet is used and the rows grow
// to fill it, or the sheet widens (and is scaled down) when the week needs more room. Nothing is cut.
function fitToPage(surface, ratio) {
  const grid = surface.querySelector('.weekly-timetable-grid');
  const slots = grid ? Number(grid.style.getPropertyValue('--weekly-slot-count')) : 0;
  let width = EXPORT_WIDTH;
  let slot = MIN_SLOT_HEIGHT;
  const layout = () => {
    surface.style.width = `${width}px`;
    if (grid) {
      slot = Math.max(MIN_SLOT_HEIGHT, requiredSlotHeight(grid));
      grid.style.setProperty('--weekly-slot-height', `${slot}px`);
    }
    return Math.ceil(surface.offsetHeight / ratio);
  };
  for (const scale of TEXT_SCALES) {
    surface.style.setProperty('--sheet-scale', scale);
    if (layout() <= width) break;
  }
  for (let pass = 0; pass < 8; pass += 1) {
    const needed = layout();
    if (needed <= width || width >= MAX_EXPORT_WIDTH) break;
    width = Math.min(MAX_EXPORT_WIDTH, needed);
  }
  const spare = width * ratio - surface.offsetHeight;
  if (grid && slots && spare > slots) {
    grid.style.setProperty('--weekly-slot-height', `${Math.floor((slot + (spare - 2) / slots) * 10) / 10}px`);
  }
  return {width, height: Math.ceil(surface.offsetHeight)};
}

function createSurface(source, ratio) {
  if (!source) throw new Error('The weekly timetable is unavailable.');
  const host = document.createElement('div');
  host.className = 'schedule-export-staging';
  host.setAttribute('aria-hidden', 'true');
  const isScheduleDocument = source.matches?.('.schedule-document');
  const surface = isScheduleDocument ? source.cloneNode(false) : source.cloneNode(true);
  surface.classList.add('schedule-export-surface');
  if (isScheduleDocument) {
    const printableSections = [
      source.querySelector('.schedule-banner'),
      source.querySelector('.schedule-print-student-details') || source.querySelector('.schedule-student'),
      source.querySelector('.schedule-timetable'),
      source.querySelector('.schedule-footer')
    ];
    printableSections.filter(Boolean).forEach(section => surface.append(section.cloneNode(true)));
  }
  surface.querySelectorAll('.is-dim, .is-today').forEach(element => element.classList.remove('is-dim', 'is-today'));
  surface.querySelectorAll('button, [data-export-ignore]').forEach(element => element.remove());
  surface.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  host.append(surface);
  document.body.append(host);
  return {host, surface, ...fitToPage(surface, ratio)};
}

function createPrintSheet(source, { offscreen = false } = {}) {
  // A small height allowance avoids an extra page from fractional printer pixels.
  const pageWidth = (PAGE_WIDTH_MM - 2 * MARGIN_MM) * PIXELS_PER_MM;
  const pageHeight = (PAGE_HEIGHT_MM - 2 * MARGIN_MM - 1) * PIXELS_PER_MM;
  const {host, surface, width, height} = createSurface(source, pageHeight / pageWidth);
  const sheet = document.createElement('div');
  sheet.className = 'student-schedule-print-sheet';
  sheet.setAttribute('aria-hidden', 'true');
  const scale = Math.min(pageWidth / width, pageHeight / Math.max(1, height));
  surface.style.transform = `scale(${scale})`;
  surface.style.transformOrigin = 'top left';
  surface.style.marginLeft = `${Math.max(0, (pageWidth - width * scale) / 2)}px`;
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
