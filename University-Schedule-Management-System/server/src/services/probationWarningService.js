import { randomUUID } from 'node:crypto';
import Joi from 'joi';
import { User } from '../models/User.js';
import { sendProbationWarningEmail } from './emailService.js';
import { latestRecordedProbationSemester, qualifyingProbationSemester, semesterNumber } from '../utils/probationEligibility.js';

const studentEmail = Joi.string().trim().lowercase().email()
  .pattern(/^[^@]+@student\.guc\.edu\.eg$/).required();
const selection = 'role email academicStanding probationHistory probationWarning';

export function inspectProbationWarning(student, finalizedSemester) {
  if (!student) return { status: 'not-found' };
  const semester = qualifyingProbationSemester(student, finalizedSemester);
  if (!semester) return { status: 'not-eligible' };
  const { error } = studentEmail.validate(student.email);
  if (error) return { status: 'invalid-email', semester };
  const warning = student.probationWarning;
  if ((warning?.emailSent === true && (semesterNumber(warning.lastWarningSemester) ?? 0) >= semester)
    || (warning?.delivery?.state === 'sent' && (semesterNumber(warning.delivery.semester) ?? 0) >= semester)) {
    return { status: 'already-sent', semester };
  }
  if (['sending', 'uncertain'].includes(warning?.delivery?.state)) {
    return { status: 'reconciliation-required', semester };
  }
  return { status: 'eligible', semester };
}

function definitelyNotAccepted(error) {
  // SMTP rejection or failure before message submission is retryable. A timeout
  // after DATA, disconnect, or unclassified error may have delivered the email.
  return ['EAUTH', 'EDNS', 'ECONNECTION', 'ETLS', 'EENVELOPE'].includes(error.code)
    || (Number.isInteger(error.responseCode) && error.responseCode >= 400 && error.responseCode <= 599)
    || (error.code === 'ETIMEDOUT' && ['CONN', 'GREETING', 'EHLO', 'HELO', 'AUTH'].includes(error.command));
}

export function createProbationWarningService({ users = User, sendEmail = sendProbationWarningEmail, now = () => new Date() } = {}) {
  return async function processFinalizedProbationStanding(studentId, { finalizedSemester } = {}) {
    const student = await users.findById(studentId).select(selection).lean();
    const eligibility = inspectProbationWarning(student, finalizedSemester);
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
      role: 'advising_student', email: student.email, academicStanding: 'Probation',
      probationHistory: { $eq: student.probationHistory },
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

// Also available to a future results-finalization workflow after its write commits.
export const processFinalizedProbationStanding = createProbationWarningService();

// Login uses the latest saved history entry as the completed semester, per the
// requested login behavior. Re-read and validate all standing/history data in
// the delivery service before acquiring its existing duplicate-send claim.
export async function processLoginProbationWarning(student) {
  if (student?.role !== 'advising_student') return { status: 'not-eligible' };
  const semester = latestRecordedProbationSemester(student);
  if (!semester || !qualifyingProbationSemester(student, semester)) return { status: 'not-eligible' };
  return processFinalizedProbationStanding(student._id, { finalizedSemester: semester });
}
