import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableClubTerms, eventsPdfPath } from '../src/clubsApi.js';

test('excludes Summer terms from club term choices', () => {
  const terms = [
    { id: 'fall', season: 'Fall' },
    { id: 'summer', season: 'Summer' },
    { id: 'spring', season: 'Spring' }
  ];

  assert.deepEqual(availableClubTerms(terms).map((term) => term.id), ['fall', 'spring']);
});

test('adds the active theme color to the club events PDF request', () => {
  const previousDocument = globalThis.document;
  const previousGetComputedStyle = globalThis.getComputedStyle;
  globalThis.document = { documentElement: {} };
  globalThis.getComputedStyle = () => ({
    getPropertyValue: () => 'rgb(190, 69, 106)'
  });

  try {
    const url = new URL(eventsPdfPath('club/123', 'Fall 2026'), 'https://example.test');
    assert.equal(url.pathname, '/api/clubs/club%2F123/events/pdf');
    assert.equal(url.searchParams.get('term'), 'Fall 2026');
    assert.equal(url.searchParams.get('primaryColor'), '#be456a');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousGetComputedStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = previousGetComputedStyle;
  }
});
