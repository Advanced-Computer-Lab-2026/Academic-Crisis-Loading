import test from 'node:test';
import assert from 'node:assert/strict';
import { isCalendarDateInPast, isClubApplicationDeadlinePassed, isPastTerm } from '../src/utils/clubTermStatus.js';

test('a term is past after its final calendar day', () => {
  assert.equal(isPastTerm(
    { termEnd: '2026-12-04T00:00:00.000Z' },
    new Date(2026, 11, 5, 0, 11)
  ), true);
});

test('a term ending today remains available through that calendar day', () => {
  assert.equal(isPastTerm(
    { termEnd: '2026-12-05T00:00:00.000Z' },
    new Date(2026, 11, 5, 23, 59)
  ), false);
});

test('a future term is not past', () => {
  assert.equal(isPastTerm(
    { termEnd: '2026-12-06T00:00:00.000Z' },
    new Date(2026, 11, 5, 12)
  ), false);
});

test('applications remain open through the deadline date', () => {
  assert.equal(isClubApplicationDeadlinePassed('2026-12-05', new Date(2026, 11, 5, 23, 59)), false);
});

test('applications close after the deadline date', () => {
  assert.equal(isClubApplicationDeadlinePassed('2026-12-05', new Date(2026, 11, 6, 0, 1)), true);
});

test('no application deadline leaves applications open', () => {
  assert.equal(isClubApplicationDeadlinePassed('', new Date(2026, 11, 6)), false);
});

test('event dates before today are in the past', () => {
  assert.equal(isCalendarDateInPast('2026-12-04', new Date(2026, 11, 5)), true);
});

test('event dates today or later are allowed', () => {
  const now = new Date(2026, 11, 5, 23, 59);
  assert.equal(isCalendarDateInPast('2026-12-05', now), false);
  assert.equal(isCalendarDateInPast('2026-12-06', now), false);
});
