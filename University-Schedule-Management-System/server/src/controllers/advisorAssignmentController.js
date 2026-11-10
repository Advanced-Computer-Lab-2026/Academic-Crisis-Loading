import { notifyUser } from '../services/notificationService.js';
import Joi from 'joi';
import { User } from '../models/User.js';

const ADVISING_ROLES = ['advising-student', 'advising_student'];
const studentEmail = Joi.string().trim().lowercase().email()
  .pattern(/^[^@]+@student\.guc\.edu\.eg$/).required();
const lookupSchema = Joi.object({ studentEmail });
const searchSchema = Joi.object({ q: Joi.string().trim().min(1).max(120).required() });
const assignmentSchema = Joi.object({
  studentEmail,
  advisorEmail: Joi.string().trim().lowercase().email()
    .pattern(/^[^@]+@guc\.edu\.eg$/),
  advisorName: Joi.string().trim().min(1).max(120)
}).xor('advisorEmail', 'advisorName');

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function searchAdvisingStudents(req, res, next) {
  try {
    const { value, error } = searchSchema.validate(req.query, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const search = new RegExp(escapeRegex(value.q), 'i');
    const students = await User.find({
      role: { $in: ADVISING_ROLES },
      $or: [{ name: search }, { fullName: search }, { email: search }, { studentId: search }]
    }).select('name fullName email studentId assignedAdvisor').sort({ email: 1 }).limit(50);

    res.json({ students: students.map(student => ({
      id: student._id.toString(),
      name: student.name || student.fullName,
      email: student.email,
      studentId: student.studentId || null,
      assignedAdvisor: student.assignedAdvisor ? student.assignedAdvisor.toString() : null
    })) });
  } catch (err) {
    next(err);
  }
}

function publicStudentAssignment(student, advisor) {
  return {
    id: student._id.toString(),
    name: student.name || student.fullName,
    email: student.email,
    assignedAdvisor: advisor ? {
      id: advisor._id.toString(),
      name: advisor.name || advisor.fullName,
      email: advisor.email
    } : null,
    advisorHistory: (student.advisorHistory || []).map(entry => ({
      previousAdvisor: entry.previousAdvisor ? entry.previousAdvisor.toString() : null,
      previousAdvisorName: entry.previousAdvisorName || null,
      previousAdvisorEmail: entry.previousAdvisorEmail || null,
      advisor: entry.advisor.toString(),
      advisorName: entry.advisorName,
      advisorEmail: entry.advisorEmail,
      assignedAt: entry.assignedAt,
      assignedBy: entry.assignedBy ? entry.assignedBy.toString() : null
    }))
  };
}

export async function getAdvisorAssignment(req, res, next) {
  try {
    const { value, error } = lookupSchema.validate(req.query, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const student = await User.findOne({
      email: value.studentEmail, role: { $in: ADVISING_ROLES }
    });
    if (!student) return res.status(404).json({ message: 'Advising student not found' });

    const advisor = student.assignedAdvisor ? await User.findById(student.assignedAdvisor) : null;
    res.json({ student: publicStudentAssignment(student, advisor) });
  } catch (err) {
    next(err);
  }
}

export async function assignAdvisor(req, res, next) {
  try {
    const { value, error } = assignmentSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const student = await User.findOne({
      email: value.studentEmail, role: { $in: ADVISING_ROLES }
    });
    if (!student) return res.status(404).json({ message: 'Advising student not found' });

    let advisor;
    if (value.advisorName) {
      const name = new RegExp(`^${escapeRegex(value.advisorName)}$`, 'i');
      const advisors = await User.find({
        role: 'advisor', isAdvisingAdvisor: true,
        $or: [{ name }, { fullName: name }]
      }).limit(2);
      if (advisors.length > 1) {
        return res.status(409).json({
          message: 'More than one advisor has this name; use advisorEmail to choose the correct advisor'
        });
      }
      advisor = advisors[0];
    } else {
      advisor = await User.findOne({ email: value.advisorEmail, role: 'advisor' });
    }
    if (!advisor) return res.status(404).json({ message: 'Advisor not found' });
    if (!advisor.isAdvisingAdvisor) {
      return res.status(409).json({ message: 'Add the advisor to the advising system before assigning them' });
    }
    if (!(advisor.name || advisor.fullName)) {
      return res.status(400).json({ message: 'Advisor account must have a full name' });
    }
    if (student.assignedAdvisor && student.assignedAdvisor.toString() === advisor._id.toString()) {
      return res.status(409).json({ message: 'Advisor is already assigned to this student' });
    }

    const previousAdvisor = student.assignedAdvisor || null;
    const previousAdvisorRecord = previousAdvisor ? await User.findById(previousAdvisor) : null;
    // Update only assignment fields. Appending history and changing the advisor
    // happen together, without overwriting schedules, requests or plans.
    const updated = await User.findOneAndUpdate(
      { _id: student._id, role: { $in: ADVISING_ROLES }, assignedAdvisor: previousAdvisor },
      {
        $set: { assignedAdvisor: advisor._id },
        $push: { advisorHistory: {
          previousAdvisor,
          previousAdvisorName: previousAdvisorRecord?.name || previousAdvisorRecord?.fullName || null,
          previousAdvisorEmail: previousAdvisorRecord?.email || null,
          advisor: advisor._id,
          advisorName: advisor.name || advisor.fullName,
          advisorEmail: advisor.email,
          assignedAt: new Date(),
          assignedBy: null
        } }
      },
      { new: true, runValidators: true }
    );
    if (!updated) {
      return res.status(409).json({ message: 'Student assignment changed; refresh and try again' });
    }

    await notifyUser(advisor._id, { type: 'advisor-assignment', title: 'New advising student', message: `${student.fullName || student.name} (${student.studentId}) has been assigned to you.` });
    res.json({ student: publicStudentAssignment(updated, advisor) });
  } catch (err) {
    next(err);
  }
}
