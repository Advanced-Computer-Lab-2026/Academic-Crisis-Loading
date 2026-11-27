import { randomUUID } from 'node:crypto';
import Joi from 'joi';
import { User } from '../models/User.js';
import ProbationHistory from '../models/ProbationHistory.js';
import { sendProbationWarningEmail } from './emailService.js';
import { isAdvisingStudent, latestRecordedProbationSemester, qualifyingProbationSemester } from '../utils/probationEligibility.js';

const studentEmail = Joi.string().trim().lowercase().email()
  .pattern(/^[^@]+@student\.guc\.edu\.eg$/).required();
const selection = 'role email gpa academicHistory.gpa academicStanding probationHistory probationWarning';
// How long an in-progress send blocks another login's send; after that it is treated as abandoned.
export const SENDING_TIMEOUT_MS = 10 * 60 * 1000;

async function collectionHistory(studentId, histories) {
  const records = await histories.find({ student: studentId })
    .select('semester academicStanding').sort({ semester: 1, _id: 1 }).lean();
  return records.map(({ semester, academicStanding }) => ({ semester, academicStanding }));
}

async function loadHistory(student, histories = ProbationHistory) {
  const saved = student?.toObject ? student.toObject() : student;
  if (!saved || saved.probationHistory != null &&
      (!Array.isArray(saved.probationHistory) || saved.probationHistory.length > 0)) return saved;
  return { ...saved, probationHistory: await collectionHistory(saved._id, histories) };
}

export async function inspectSavedProbationWarning(student, finalizedSemester) {
  const saved = await loadHistory(student);
  return inspectProbationWarning(saved, finalizedSemester ?? latestRecordedProbationSemester(saved));
}

export function inspectProbationWarning(student, finalizedSemester, now = new Date()) {
  if (!student) return { status: 'not-found' };
  const semester = qualifyingProbationSemester(student, finalizedSemester);
  if (!semester) return { status: 'not-eligible' };
  const { error } = studentEmail.validate(student.email);
  if (error) return { status: 'invalid-email', semester };
  const warning = student.probationWarning;
  // Only a send that is still in progress blocks this login (two simultaneous logins must not both send).
  // An "uncertain" or "failed" result, or a send left "sending" for longer than SENDING_TIMEOUT_MS, never
  // blocks: the warning is sent on every qualifying login, so one unconfirmed delivery must not stop all later ones.
  const delivery = warning?.delivery;
  const startedAt = delivery?.startedAt ? new Date(delivery.startedAt).getTime() : NaN;
  if (delivery?.state === 'sending' && Number.isFinite(startedAt) && new Date(now).getTime() - startedAt < SENDING_TIMEOUT_MS) {
    return { status: 'reconciliation-required', semester };
  }
  // A completed warning does not suppress the next qualifying login.
  // The delivery claim still prevents overlapping or unresolved sends.
  return { status: 'eligible', semester };
}

function definitelyNotAccepted(error) {
  // SMTP rejection or failure before message submission is retryable. A timeout
  // after DATA, disconnect, or unclassified error may have delivered the email.
  return ['EAUTH', 'EDNS', 'ECONNECTION', 'ETLS', 'EENVELOPE'].includes(error.code)
    || (Number.isInteger(error.responseCode) && error.responseCode >= 400 && error.responseCode <= 599)
    || (error.code === 'ETIMEDOUT' && ['CONN', 'GREETING', 'EHLO', 'HELO', 'AUTH'].includes(error.command));
}

export function createProbationWarningService({ users = User, histories = ProbationHistory, sendEmail = sendProbationWarningEmail, now = () => new Date() } = {}) {
  return async function processFinalizedProbationStanding(studentId, { finalizedSemester } = {}) {
    const storedStudent = await users.findById(studentId).select(selection).lean();
    const student = await loadHistory(storedStudent, histories);
    const eligibility = inspectProbationWarning(student, finalizedSemester, now());
    if (eligibility.status !== 'eligible') return eligibility;
    const { semester } = eligibility;
    const token = randomUUID();
    const delivery = { state: 'sending', semester, token, startedAt: now() };

    // A native atomic compare-and-set preserves the exact legacy BSON history
    // (including numeric-string semesters). Only warning metadata is written.
    // The whole snapshot prevents another worker claiming the same delivery,
    // and prevents sending from academic data changed since eligibility was read.
    const claim = await users.collection.updateOne({
      _id: student._id,
      role: student.role, email: student.email, academicStanding: 'Probation',
      gpa: { $eq: student.gpa ?? null },
      'academicHistory.gpa': { $eq: student.academicHistory?.gpa ?? null },
      probationHistory: { $eq: storedStudent.probationHistory ?? null },
      probationWarning: { $eq: student.probationWarning ?? null }
    }, { $set: { probationWarning: {
      lastWarningSemester: null, emailSent: false, sentAt: null,
      ...(student.probationWarning || {}), delivery
    } } });
    if (claim.matchedCount !== 1) return { status: 'changed-or-claimed', semester };

    const ownedClaim = {
      _id: student._id,
      'probationWarning.delivery.token': token,
      'probationWarning.delivery.state': 'sending'
    };
    async function recordFailure(state, code) {
      const result = await users.collection.updateOne(ownedClaim, { $set: {
        'probationWarning.delivery.state': state,
        'probationWarning.delivery.lastErrorCode': code
      } });
      if (result.matchedCount !== 1) throw new Error('Probation warning claim changed; reconcile delivery before retrying.');
      return { status: state, semester };
    }

    if (!storedStudent.probationHistory?.length) {
      // Separate collection writes are outside the user snapshot. Recheck after
      // claiming so a history correction made before the claim cannot send mail.
      let latestHistory;
      try {
        latestHistory = await collectionHistory(student._id, histories);
      } catch {
        return recordFailure('failed', 'HISTORY_CHECK_FAILED');
      }
      if (JSON.stringify(latestHistory) !== JSON.stringify(student.probationHistory)) {
        await recordFailure('failed', 'ACADEMIC_HISTORY_CHANGED');
        return { status: 'changed-or-claimed', semester };
      }
    }

    const { value: email } = studentEmail.validate(student.email);
    let info;
    try {
      info = await sendEmail(email);
    } catch (error) {
      return recordFailure(definitelyNotAccepted(error) ? 'failed' : 'uncertain',
        definitelyNotAccepted(error) ? 'SMTP_NOT_ACCEPTED' : 'SMTP_OUTCOME_UNKNOWN');
    }
    if (info?.messageId === 'email-skipped-in-test') {
      return recordFailure('failed', 'EMAIL_SKIPPED_IN_TEST');
    }
    const containsEmail = entries => Array.isArray(entries) && entries.some(entry =>
      String(typeof entry === 'string' ? entry : entry?.address).trim().toLowerCase() === email);
    if (!containsEmail(info?.accepted)) {
      return recordFailure(containsEmail(info?.rejected) ? 'failed' : 'uncertain', 'RECIPIENT_NOT_CONFIRMED');
    }

    // Never release the claim if persistence fails after provider acceptance.
    // Leaving it 'sending' requires reconciliation and prevents a blind resend.
    const completed = await users.collection.updateOne(ownedClaim, { $set: {
      'probationWarning.lastWarningSemester': semester,
      'probationWarning.emailSent': true,
      'probationWarning.sentAt': now(),
      'probationWarning.delivery.state': 'sent',
      'probationWarning.delivery.messageId': info.messageId || null
    } });
    if (completed.matchedCount !== 1) throw new Error('Email accepted but warning tracking was not saved; reconcile delivery before retrying.');
    return { status: 'sent', semester };
  };
}

// Shared delivery operation; successful login is the automatic trigger.
export const processFinalizedProbationStanding = createProbationWarningService();

// Every qualifying login uses the latest saved completed history entry.
// Re-read standing, GPA and history before claiming delivery.
export async function processSavedProbationWarning(student) {
  if (!isAdvisingStudent(student)) return { status: 'not-eligible' };
  const eligibility = await inspectSavedProbationWarning(student);
  if (eligibility.status !== 'eligible') return eligibility;
  return processFinalizedProbationStanding(student._id, { finalizedSemester: eligibility.semester });
}

export const processLoginProbationWarning = processSavedProbationWarning;
