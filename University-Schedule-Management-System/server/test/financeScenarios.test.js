import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildScenarioRecords, SCENARIOS } from '../src/utils/financeScenarios.js';
import { reversalEligibility } from '../src/utils/reversalRules.js';
import { ExtraHoursFinancialRecord } from '../src/models/ExtraHoursFinancialRecord.js';

const students = new Map(['49-80344', '55-31234', '55-41872', '58-91265'].map((id, i) => [id, { _id: `64a00000000000000000000${i}`, studentId: id, fullName: `Student ${id}` }]));

describe('test scenarios for the financial records', () => {
  const { records, missing } = buildScenarioRecords(students, 'AB12', Date.parse('2026-11-10T12:00:00Z'));

  it('builds all 7 scenarios and every record passes model validation', async () => {
    assert.equal(missing.length, 0);
    assert.equal(records.length, SCENARIOS.length);
    for (const r of records) await new ExtraHoursFinancialRecord(r).validate();
  });

  it('covers every status and both settlement options', () => {
    assert.deepEqual([...new Set(records.map((r) => r.status))].sort(), ['Cancelled', 'Deferred to Next Installment', 'Failed', 'Paid', 'Refunded']);
    assert.deepEqual([...new Set(records.map((r) => r.settlementOption))].sort(), ['next-installment', 'pay-now']);
    assert.ok(records.some((r) => r.paymentMethod === 'gateway'));
  });

  it('behaves for requirement 102 exactly as each scenario says', () => {
    const outcome = (n) => reversalEligibility(records.find((r) => r.requestId === `TEST-EHR-00${n}`));
    assert.deepEqual([outcome(1).eligible, outcome(1).action], [true, 'refund']);
    assert.deepEqual([outcome(2).eligible, outcome(2).action], [true, 'cancel']);
    assert.match(outcome(3).reason, /not been cancelled/);
    assert.match(outcome(4).reason, /already been paid/);
    assert.match(outcome(5).reason, /cannot be refunded/);
    assert.match(outcome(6).reason, /already been reversed/);
    assert.match(outcome(7).reason, /already been reversed/);
  });

  it('skips scenarios whose student does not exist instead of failing', () => {
    const r = buildScenarioRecords(new Map([['49-80344', students.get('49-80344')]]), 'AB12');
    assert.ok(r.missing.length > 0);
    assert.ok(r.records.length > 0);
  });
});