import Joi from 'joi';
import { User } from '../models/User.js';
import { Transcript } from '../models/Transcript.js';

const studentIdSchema = Joi.string().trim().min(1).max(32).pattern(/^[A-Za-z0-9-]+$/);
const yearSchema = Joi.string().trim().min(1).max(20);
const advisingRoles = ['advising-student', 'advising_student'];

async function resolveStudent(rawStudentId) {
  if (!rawStudentId) return { invalid: true };
  const { error, value: studentId } = studentIdSchema.validate(rawStudentId);
  if (error) return { invalid: true };
  const isMongoId = /^[a-f\d]{24}$/i.test(studentId);
  const lookup = isMongoId ? { _id: studentId } : { studentId };
  const student = await User.findOne({ ...lookup, role: { $in: advisingRoles } })
    .select('_id name fullName email studentId');
  return { student: student || null };
}

export async function getTranscriptYears(req, res, next) {
  try {
    const resolved = await resolveStudent(req.query.studentId);
    if (resolved.invalid) return res.status(400).json({ message: 'A valid studentId is required' });
    if (!resolved.student) return res.status(404).json({ message: 'Advising student not found' });

    const years = await Transcript.find({ student: resolved.student._id })
      .distinct('academicYear');
    years.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    res.json({
      student: { id: resolved.student._id.toString(), studentId: resolved.student.studentId, name: resolved.student.name || resolved.student.fullName, email: resolved.student.email },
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
    const resolved = await resolveStudent(req.query.studentId);
    if (resolved.invalid) return res.status(400).json({ message: 'A valid studentId is required' });
    if (!resolved.student) return res.status(404).json({ message: 'Advising student not found' });

    const transcript = await Transcript.findOne({ student: resolved.student._id, academicYear });
    if (!transcript) return res.status(404).json({ message: 'Transcript not found for that academic year' });
    const termOrder = ['Winter', 'Spring', 'Summer', 'First Makeup', 'Second Makeup'];
    const terms = [...transcript.terms].sort((a, b) => termOrder.indexOf(a.term) - termOrder.indexOf(b.term));

    res.json({
      transcript: {
        student: { id: resolved.student._id.toString(), studentId: resolved.student.studentId, name: resolved.student.name || resolved.student.fullName, email: resolved.student.email },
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
