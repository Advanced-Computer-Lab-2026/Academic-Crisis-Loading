import { Notification } from '../models/Notification.js';
import { Term } from '../models/Term.js';
import User from '../models/User.js';
import { latestWorkflowByStudent, calculateWorkflow } from '../controllers/workflowController.js';

const TYPE = 'advising-deadline-reminder';
const DAY = 24 * 60 * 60 * 1000;
const REMIND_FROM_DAYS = 7; // reminders start a week before the advising deadline
const ADVISING_ROLES = ['advising_student', 'advising-student'];
const DONE_STATUS = 'Processed'; // every other status means the schedule is still open
const CHECK_EVERY_MS = 60 * 60 * 1000; // hourly; only writes when something changed

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fmtDate = (d) =>
  d.toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', year: 'numeric' });

function buildText({ role, open, daysLeft, hoursLeft, deadline }) {
  const when = hoursLeft < 24 ? 'in less than 24 hours' : `in ${plural(daysLeft, 'day')}`;
  const title = hoursLeft < 24 ? 'Advising deadline: less than 24 hours left' : `Advising deadline in ${plural(daysLeft, 'day')}`;
  const who = role === 'advisor'
    ? `${plural(open, 'assigned schedule')} ${open === 1 ? 'remains' : 'remain'} open.`
    : `${plural(open, 'advising student schedule')} ${open === 1 ? 'remains' : 'remain'} open across all advisors.`;
  return { title, message: `${who} The advising deadline is ${when} (${fmtDate(deadline)}).` };
}

// Creates, updates or removes one reminder for one recipient and term.
async function syncOne(recipient, termId, daysLeft, text) {
  const existing = await Notification.findOne({ recipient, type: TYPE, refKey: termId });
  if (!existing) {
    await Notification.create({ recipient, type: TYPE, refKey: termId, daysLeft, ...text });
  } else if (existing.daysLeft !== daysLeft) {
    // a new day: replace it so it is unread, new and at the top of the list
    await Notification.deleteOne({ _id: existing._id });
    await Notification.create({ recipient, type: TYPE, refKey: termId, daysLeft, ...text });
  } else if (existing.message !== text.message || existing.title !== text.title) {
    // same day, the number of open schedules changed: update quietly
    await Notification.updateOne({ _id: existing._id }, { $set: text });
  }
}

export async function syncAdvisingDeadlineReminders(now = new Date()) {
  // reminders of terms whose deadline has passed stop being updated and are removed
  const pastTerms = await Term.find({ advisingDeadline: { $lte: now } }).select('_id').lean();
  if (pastTerms.length) {
    await Notification.deleteMany({ type: TYPE, refKey: { $in: pastTerms.map((t) => String(t._id)) } });
  }

  const terms = await Term.find({
    advisingDeadline: { $gt: now, $lte: new Date(now.getTime() + REMIND_FROM_DAYS * DAY) }
  }).lean();
  if (!terms.length) return { terms: 0 };

  // advising students whose schedule is still open
  const students = await User.find({ role: { $in: ADVISING_ROLES }, isActive: { $ne: false } })
    .select('assignedAdvisor workflowStatus studentType blockingStep updatedAt')
    .lean();
  const wfMap = await latestWorkflowByStudent(students.map((s) => s._id));
  const open = students.filter((s) => calculateWorkflow(s, wfMap.get(String(s._id))).workflowStatus !== DONE_STATUS);

  const perAdvisor = new Map();
  for (const s of open) {
    if (!s.assignedAdvisor) continue;
    const id = String(s.assignedAdvisor);
    perAdvisor.set(id, (perAdvisor.get(id) || 0) + 1);
  }
  const coordinators = await User.find({ role: 'coordinator', isActive: { $ne: false } }).select('_id').lean();

  for (const term of terms) {
    const termId = String(term._id);
    const deadline = new Date(term.advisingDeadline);
    const msLeft = deadline.getTime() - now.getTime();
    const daysLeft = Math.ceil(msLeft / DAY);
    const hoursLeft = msLeft / (60 * 60 * 1000);

    const recipients = new Set();

    for (const [advisorId, count] of perAdvisor) {
      recipients.add(advisorId);
      await syncOne(advisorId, termId, daysLeft, buildText({ role: 'advisor', open: count, daysLeft, hoursLeft, deadline }));
    }
    if (open.length) {
      for (const c of coordinators) {
        recipients.add(String(c._id));
        await syncOne(c._id, termId, daysLeft, buildText({ role: 'coordinator', open: open.length, daysLeft, hoursLeft, deadline }));
      }
    }

    // people who no longer have open schedules do not need the reminder any more
    await Notification.deleteMany({ type: TYPE, refKey: termId, recipient: { $nin: [...recipients] } });
  }
  return { terms: terms.length, openSchedules: open.length };
}

// Call once after the database is connected.
export function startAdvisingDeadlineReminders() {
  const run = () =>
    syncAdvisingDeadlineReminders()
      .then((r) => console.log('Advising deadline reminders:', r))
      .catch((err) => console.error('Advising deadline reminders failed:', err));
  run();
  const timer = setInterval(run, CHECK_EVERY_MS);
  timer.unref?.();
  return timer;
}