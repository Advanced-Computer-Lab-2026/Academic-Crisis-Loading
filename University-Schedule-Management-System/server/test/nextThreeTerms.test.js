import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextThreeTerms } from '../src/services/academicYear.js';

const term = (season, academicYear, termStart, termEnd) => ({ season, academicYear, termStart: new Date(termStart), termEnd: new Date(termEnd) });
const terms = [
  term('Winter', '2026-2027', '2026-10-04', '2027-02-18'),
  term('Spring', '2026-2027', '2027-02-21', '2027-06-17'),
  term('Summer', '2026-2027', '2027-06-20', '2027-08-19'),
  term('Winter', '2027-2028', '2027-10-04', '2028-02-18'),
  term('Spring', '2027-2028', '2028-02-20', '2028-06-15'),
  // Entered with the wrong dates: by start date it would come before Spring 2026-2027.
  term('Summer', '2027-2028', '2027-02-10', '2027-06-17')
];
const names = (list) => list.map((t) => `${t.season} ${t.academicYear}`);

describe('next Winter, Spring and Summer terms (requirements 103, 108, 113)', () => {
  it('follows the academic order after the term in progress, whatever the dates say', () => {
    assert.deepEqual(names(nextThreeTerms(terms, new Date('2026-11-27'))), ['Spring 2026-2027', 'Summer 2026-2027', 'Winter 2027-2028']);
  });
  it('moves on as terms start', () => {
    assert.deepEqual(names(nextThreeTerms(terms, new Date('2027-03-01'))), ['Summer 2026-2027', 'Winter 2027-2028', 'Spring 2027-2028']);
  });
  it('uses the last finished term between two terms', () => {
    assert.deepEqual(names(nextThreeTerms(terms, new Date('2027-09-01'))), ['Winter 2027-2028', 'Spring 2027-2028', 'Summer 2027-2028']);
  });
});
