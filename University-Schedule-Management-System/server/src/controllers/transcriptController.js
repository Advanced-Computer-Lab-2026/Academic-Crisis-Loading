import Joi from 'joi';
import { User } from '../models/User.js';
import { Transcript } from '../models/Transcript.js';

const studentIdSchema = Joi.string().hex().length(24);
const yearSchema = Joi.string().trim().min(1).max(20);
const advisingRoles = ['advising-student', 'advising_student'];

async function resolveStudent(req, rawStudentId) {
  if (req.user.role === 'advising-student' || req.user.role === 'advising_student') {
    if (rawStudentId && rawStudentId !== req.user._id.toString()) return { denied: true };
    const student = req.transcriptTestMode
      ? await User.findOne({ _id: req.user._id, role: { $in: advisingRoles } })
        .select('_id name fullName email studentId')
      : req.user;
    return { student: student || null };
  }
  if (!['advisor', 'coordinator'].includes(req.user.role)) return { denied: true };
  if (!rawStudentId) return { invalid: true };
  const { error } = studentIdSchema.validate(rawStudentId);
  if (error) return { invalid: true };
  const student = await User.findOne({ _id: rawStudentId, role: { $in: advisingRoles } })
    .select('_id name fullName email studentId');
  return { student: student || null };
}

export async function getTranscriptYears(req, res, next) {
  try {
    const resolved = await resolveStudent(req, req.query.studentId);
    if (resolved.denied) return res.status(403).json({ message: 'You may only view permitted advising student transcripts' });
    if (resolved.invalid) return res.status(400).json({ message: 'A valid studentId is required for this role' });
    if (!resolved.student) return res.status(404).json({ message: 'Advising student not found' });

    const years = await Transcript.find({ student: resolved.student._id })
      .distinct('academicYear');
    years.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    res.json({
      student: { id: resolved.student._id.toString(), name: resolved.student.name || resolved.student.fullName, email: resolved.student.email },
      academicYears: years
    });
  } catch (err) {
    next(err);
  }
}

export async function getTranscript(req, res, next) {
  try {
    const { error: yearError, value: academicYear } = yearSchema.validate(req.query.academicYear);
    if (yearError) return res.status(400).json({ message: 'A valid academicYear is required' });
    const resolved = await resolveStudent(req, req.query.studentId);
    if (resolved.denied) return res.status(403).json({ message: 'You may only view permitted advising student transcripts' });
    if (resolved.invalid) return res.status(400).json({ message: 'A valid studentId is required for this role' });
    if (!resolved.student) return res.status(404).json({ message: 'Advising student not found' });

    const transcript = await Transcript.findOne({ student: resolved.student._id, academicYear });
    if (!transcript) return res.status(404).json({ message: 'Transcript not found for that academic year' });
    const termOrder = ['Winter', 'Spring', 'Summer', 'First Makeup', 'Second Makeup'];
    const terms = [...transcript.terms].sort((a, b) => termOrder.indexOf(a.term) - termOrder.indexOf(b.term));

    res.json({
      transcript: {
        student: { id: resolved.student._id.toString(), name: resolved.student.name || resolved.student.fullName, email: resolved.student.email },
        academicYear: transcript.academicYear,
        terms: terms.map(term => ({
          term: term.term,
          results: term.results.map(result => ({
            courseCode: result.courseCode,
            courseName: result.courseName,
            grade: result.grade,
            credits: result.credits
          }))
        }))
      }
    });
  } catch (err) {
    next(err);
  }
}
