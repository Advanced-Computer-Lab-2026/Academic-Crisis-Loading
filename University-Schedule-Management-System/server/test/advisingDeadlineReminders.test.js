import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Notification } from '../src/models/Notification.js';
import { Term } from '../src/models/Term.js';
import User from '../src/models/User.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';
import { syncAdvisingDeadlineReminders } from '../src/services/advisingDeadlineReminders.js';

const id = (c) => c.repeat(24);
const now = new Date('2026-11-27T10:00:00Z');
const lean = (value) => ({ select() { return this; }, lean: async () => value });

describe('Advising-deadline reminders for advisors and coordinators (requirement 121)', () => {
  let terms, students, drafts, notes;
  beforeEach(() => {
    terms = [{ _id: id('t'.replace('t', 'a')), season: 'Winter', academicYear: '2026-2027', advisingDeadline: new Date('2026-11-30T21:59:00Z') }];
    students = [
      { _id: id('1'), assignedAdvisor: id('a') }, // no schedule for the term yet: open
      { _id: id('2'), assignedAdvisor: id('a') }, // draft: open
      { _id: id('3'), assignedAdvisor: id('b') }, // processed for this term: not open
      { _id: id('4') } // no advisor: only the coordinator counts it
    ];
    drafts = [
      { student: id('2'), status: 'Ready for Student Review' },
      { student: id('3'), status: 'Processed' }
    ];
    notes = [];
    mock.method(Term, 'find', (filter) => lean(filter.advisingDeadline.$lte && !filter.advisingDeadline.$gt ? [] : terms));
    mock.method(User, 'find', (filter) => lean(filter.role === 'coordinator' ? [{ _id: id('c') }] : students));
    mock.method(ScheduleDraft, 'find', () => lean(drafts));
    mock.method(Notification, 'findOne', async (q) => notes.find((n) => String(n.recipient) === String(q.recipient) && n.refKey === q.refKey) || null);
    mock.method(Notification, 'create', async (doc) => { notes.push({ _id: String(notes.length), ...doc, recipient: String(doc.recipient) }); return doc; });
    mock.method(Notification, 'deleteOne', async (q) => { notes = notes.filter((n) => n._id !== q._id); });
    mock.method(Notification, 'updateOne', async (q, u) => { Object.assign(notes.find((n) => n._id === q._id), u.$set); });
    mock.method(Notification, 'deleteMany', async (q) => {
      if (q.recipient) notes = notes.filter((n) => n.refKey !== q.refKey || q.recipient.$nin.includes(String(n.recipient)));
      else if (q.refKey?.$nin) notes = notes.filter((n) => q.refKey.$nin.includes(n.refKey));
    });
  });
  afterEach(() => mock.restoreAll());

  it("reminds each advisor about their open assigned schedules of that term, and coordinators about all of them", async () => {
    const result = await syncAdvisingDeadlineReminders(now);
    assert.deepEqual(result, { terms: 1, openSchedules: 3 });
    const byRecipient = Object.fromEntries(notes.map((n) => [n.recipient, n.message]));
    assert.match(byRecipient[id('a')], /^2 assigned schedules remain open\. The advising deadline is in 4 days \(30 Nov 2026\)\./);
    assert.equal(byRecipient[id('b')], undefined); // their only student's schedule for the term is processed
    assert.match(byRecipient[id('c')], /^3 advising student schedules remain open across all advisors/);
  });

  it('counts a schedule processed for this term as closed, whatever the latest workflow entry says', async () => {
    drafts = [{ student: id('1'), status: 'Processed' }, { student: id('2'), status: 'Processed' }, { student: id('3'), status: 'Processed' }, { student: id('4'), status: 'Processed' }];
    await syncAdvisingDeadlineReminders(now);
    assert.equal(notes.length, 0);
  });

  it('sends nothing outside the week before the deadline', async () => {
    terms = [];
    assert.deepEqual(await syncAdvisingDeadlineReminders(now), { terms: 0 });
    assert.equal(notes.length, 0);
  });

  it('removes the reminders when the Administrator moves the deadline beyond the coming week', async () => {
    await syncAdvisingDeadlineReminders(now);
    assert.equal(notes.length, 2);
    terms = []; // the deadline now lies more than a week ahead
    await syncAdvisingDeadlineReminders(now);
    assert.equal(notes.length, 0);
  });

  it('keeps one reminder per person and term when it runs again', async () => {
    await syncAdvisingDeadlineReminders(now);
    await syncAdvisingDeadlineReminders(new Date(now.getTime() + 60 * 60 * 1000));
    assert.equal(notes.length, 2);
  });
});
