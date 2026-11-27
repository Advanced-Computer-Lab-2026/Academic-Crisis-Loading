import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ineligibilityReasons, splitMandatoryBySeason, offeredInSeason } from '../src/services/advisingScheduleService.js';
import { bachelorLoadProblems } from '../src/services/advisingRules.js';

const course = (code, extra = {}) => ({ _id: code, code, majors: ['CSEN', 'DMET'], offeringSeasons: ['Winter', 'Summer'], prerequisites: [], recommendedSemester: 5, ...extra });
const ctx = (extra = {}) => ({
  semester: 6, major: 'CSEN', season: 'Winter', done: new Set(), candidates: new Map(), inDraft: new Set(),
  offeringByCourse: new Map([['CSEN 701', {}], ['CSEN 501', {}], ['DMET 702', {}], ['CSEN 901', {}], ['CSEN 502', {}]]), ...extra
});

describe('advising eligibility rules', () => {
  it('lets a student take courses up to one semester ahead (a semester-6 student in Winter takes semester-7 courses)', () => {
    assert.deepEqual(ineligibilityReasons(course('CSEN 701', { recommendedSemester: 7 }), ctx()), []);
    assert.match(ineligibilityReasons(course('CSEN 901', { recommendedSemester: 9 }), ctx()).join(), /more than one semester ahead/);
  });

  it('gives a student with an undeclared major only the courses both majors share', () => {
    const undeclared = ctx({ major: 'UNDECLARED' });
    assert.deepEqual(ineligibilityReasons(course('CSEN 501'), undeclared), []);
    assert.match(ineligibilityReasons(course('CSEN 502', { majors: ['CSEN'] }), undeclared).join(), /not common to CSEN and DMET/);
  });

  it('keeps a declared major restricted to its own courses', () => {
    assert.match(ineligibilityReasons(course('DMET 702', { majors: ['DMET'], recommendedSemester: 7 }), ctx()).join(), /does not belong to CSEN/);
  });

  it('never offers the bachelor project as an ordinary course', () => {
    const project = course('BP 1001', { name: 'Bachelor Project', recommendedSemester: 9, offeringSeasons: ['Winter', 'Spring', 'Summer'] });
    const reasons = ineligibilityReasons(project, ctx({ semester: 8, offeringByCourse: new Map([['BP 1001', {}]]) }));
    assert.match(reasons.join(), /added from the Bachelor project page/);
  });

  it('allows at most four courses with the project: two core and two humanities', () => {
    const huma = n => ({ code: `DE ${n}`, name: `German ${n}`, courseType: 'huma' });
    const core = n => ({ code: `CSEN ${n}`, name: 'Core course', courseType: 'core' });
    assert.deepEqual(bachelorLoadProblems([core(1), core(2), huma(1), huma(2)]).problems, []);
    assert.match(bachelorLoadProblems([huma(1), huma(2), huma(3)]).problems.join(), /3 humanities courses \(at most 2\)/);
    assert.match(bachelorLoadProblems([core(1), core(2), core(3)]).problems.join(), /3 core courses \(at most 2\)/);
    assert.match(bachelorLoadProblems([core(1), core(2), huma(1), huma(2), huma(3)]).problems.join(), /5 courses \(at most 4\)/);
    // Seminar, Introduction to Management and Project Management count as humanities by name too.
    assert.equal(bachelorLoadProblems([{ code: 'X', name: 'Introduction to Management' }, { code: 'Y', name: 'Seminar' }]).humanities, 2);
  });

  it('makes a mandatory course required only in the seasons that offer it', () => {
    const winter = course('CSEN 501');
    const spring = course('ELCT 201', { offeringSeasons: ['Spring', 'Summer'] });
    const { now, later } = splitMandatoryBySeason(new Map([['a', { course: winter, reason: 'failed' }], ['b', { course: spring, reason: 'failed' }]]), 'Winter');
    assert.deepEqual([...now.keys()], ['a']);
    assert.deepEqual([...later.keys()], ['b']);
    assert.equal(offeredInSeason({ offeringSeasons: [] }, 'Spring'), true);
  });
});
