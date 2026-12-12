import assert from 'node:assert/strict';
import test from 'node:test';
import { buildClubEventsPdf } from '../src/services/clubEventsPdf.js';

function pdfText(pdf) {
  return pdf.toString('latin1');
}

test('builds a styled PDF with events sorted by date', () => {
  const pdf = pdfText(buildClubEventsPdf({
    clubName: 'Arts & Culture',
    termName: 'Fall 2026',
    events: [
      { name: 'Closing celebration', date: '2026-11-20' },
      { name: 'Welcome meeting', date: '2026-09-10', startTime: '08:30', endTime: '10:00' }
    ]
  }));

  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.match(pdf, /IMPORTANT EVENTS/);
  assert.match(pdf, /Arts & Culture/);
  assert.ok(pdf.indexOf('Welcome meeting') < pdf.indexOf('Closing celebration'));
  assert.match(pdf, /8:30 AM to 10:00 AM/);
  assert.match(pdf, / re f/);
  assert.match(pdf, /PAGE 1 OF 1/);
});

test('adds a page when the event list does not fit', () => {
  const events = Array.from({ length: 15 }, (_, index) => ({
    name: `Club event ${index + 1}`,
    date: `2026-10-${String((index % 28) + 1).padStart(2, '0')}`
  }));
  const pdf = pdfText(buildClubEventsPdf({ clubName: 'Campus Club', events }));

  assert.equal((pdf.match(/\/Type \/Page /g) || []).length, 2);
  assert.match(pdf, /PAGE 1 OF 2/);
  assert.match(pdf, /PAGE 2 OF 2/);
});

test('renders a friendly empty-state when there are no events', () => {
  const pdf = pdfText(buildClubEventsPdf({ clubName: 'Campus Club', events: [] }));

  assert.match(pdf, /No events have been added yet\./);
  assert.match(pdf, /Td \(0\) Tj ET/);
  assert.match(pdf, /\(EVENTS\) Tj ET/);
});

test('uses the supplied theme color for PDF accents', () => {
  const pdf = pdfText(buildClubEventsPdf({
    clubName: 'Campus Club',
    events: [],
    primaryColor: '#be456a'
  }));

  assert.match(pdf, /0\.745 0\.271 0\.416 rg/);
});
