import mongoose from 'mongoose';
import * as StudentModule from '../models/Student.js';
import { ALL_STATUSES } from '../models/Workflow.js';
import { latestWorkflowByStudent, calculateWorkflow } from './workflowController.js';
import { userFilter, resolveUserId } from '../utils/resolveRef.js';

const Student = StudentModule.default ?? StudentModule.StudentProfile ?? StudentModule.Student;
const STUDENT_ROLES = ['normal_student', 'normal-student', 'advising_student', 'advising-student'];
const studentTypeOf = student => student.studentType || (/^advising[-_]student$/.test(student.role || '') ? 'advising' : 'normal');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STUDENT_ONLY = { role: { $in: STUDENT_ROLES } };




const describeSearch = (q) => {
  const text = q.trim();
  if (text.includes('@')) return `email "${text}"`;
  if (/^\d+(-\d+)?$/.test(text)) return `ID "${text}"`; 
  return `name "${text}"`;
};

const describeFilters = (query) => {
  const parts = [];
  if (query.studentType) parts.push(`student type = ${query.studentType}`);
  if (query.assignedAdvisor) parts.push('the selected advisor');
  if (query.major) parts.push(`major = ${query.major}`);
  if (query.currentSemester) parts.push(`semester = ${query.currentSemester}`);
  if (query.academicStanding) parts.push(`academic standing = ${query.academicStanding}`);
  if (query.workflowStatus) parts.push(`workflow status = ${query.workflowStatus}`);
  if (query.blockingStep) {
    parts.push(
      query.blockingStep.toLowerCase() === 'none'
        ? 'no blocking step'
        : `blocking step = ${query.blockingStep}`
    );
  }
  if (query.accountStatus) parts.push(`account status = ${query.accountStatus}`);
  return parts;
};
export const getAllStudents = async (req, res) => {
  try {
    const ALLOWED_FILTERS = [
      'q', 'studentType', 'assignedAdvisor', 'major', 'currentSemester',
      'academicStanding', 'workflowStatus', 'blockingStep', 'accountStatus',
    ];
    const unknown = Object.keys(req.query).filter((k) => !ALLOWED_FILTERS.includes(k));
    if (unknown.length) {
      return res.status(400).json({
        message: `Unsupported filter: ${unknown.join(', ')}. Allowed filters: ${ALLOWED_FILTERS.join(', ')}`,
      });
    }

    const {
      q,
      studentType,
      assignedAdvisor,
      major,
      currentSemester,
      academicStanding,
      workflowStatus,
      blockingStep,
      accountStatus,
    } = req.query;

    const filter = { ...STUDENT_ONLY };

    if (q && q.trim()) {
      const regex = new RegExp(escapeRegex(q.trim()), 'i');
      filter.$and = filter.$and || [];
      filter.$and.push({ $or: [{ studentId: regex }, { fullName: regex }, { email: regex }] });
    }

    if (studentType) {
      if (!['normal', 'advising'].includes(studentType)) {
        return res.status(400).json({ message: 'studentType must be normal or advising' });
      }
      filter.studentType = studentType;
    }

    if (assignedAdvisor) {
      const advisorId = await resolveUserId(assignedAdvisor, { role: 'advisor' });
      if (!advisorId) {
        return res.status(404).json({ message: 'Advisor not found' });
      }
      filter.assignedAdvisor = advisorId;
    }

    if (major) {
      filter.major = new RegExp(`^${escapeRegex(major.trim())}$`, 'i');
    }

    if (currentSemester) {
      const sem = Number(currentSemester);
      if (!Number.isInteger(sem) || sem < 1) {
        return res.status(400).json({ message: 'currentSemester must be a positive integer' });
      }
      filter.currentSemester = sem;
    }
    
    if (academicStanding) {
      filter.academicStanding = new RegExp(`^${escapeRegex(academicStanding.trim())}$`, 'i');
    }

    if (workflowStatus && !ALL_STATUSES.includes(workflowStatus)) {
      return res.status(400).json({ message: 'Invalid workflowStatus' });
    }

    if (accountStatus) {
      if (!['active', 'inactive'].includes(accountStatus)) {
        return res.status(400).json({ message: 'accountStatus must be active or inactive' });
      }
      filter.isActive = accountStatus === 'active';
    }

    const students = await Student.find(filter)
      .populate('assignedAdvisor', 'fullName email')
      .sort({ fullName: 1 })
      .lean();

    const wfMap = await latestWorkflowByStudent(students.map((s) => s._id));

    let list = students.map((s) => {
      const wf = calculateWorkflow(s, wfMap.get(String(s._id)));
      return {
        id: s._id,
        fullName: s.fullName,
        email: s.email,
        studentId: s.studentId,
        studentType: studentTypeOf(s),
        major: s.major,
        gpa: s.gpa ?? null,
        currentSemester: s.currentSemester,
        studyGroup: s.studyGroup ?? null,
        academicStanding: s.academicStanding ?? null,
        assignedAdvisor: studentTypeOf(s) === 'advising' ? s.assignedAdvisor : null,
        workflowStatus: wf.workflowStatus,
        blockingStep: wf.blockingStep,
        accountStatus: s.isActive === false ? 'inactive' : 'active',
        lastUpdate: wf.lastUpdate,
      };
    });

    if (workflowStatus) list = list.filter((s) => s.workflowStatus === workflowStatus);
    if (blockingStep) {
      list =
        blockingStep.toLowerCase() === 'none'
          ? list.filter((s) => !s.blockingStep)
          : list.filter((s) => s.blockingStep === blockingStep);
    }

    if (list.length === 0) {
      const searchPart = q && q.trim() ? describeSearch(q) : null;
      const filterParts = describeFilters(req.query);

      let message = 'No students found.';
      if (searchPart && filterParts.length) {
        message = `No student found with ${searchPart} and ${filterParts.join(', ')}.`;
      } else if (searchPart) {
        message = `No student found with ${searchPart}.`;
      } else if (filterParts.length) {
        message = `No students found with ${filterParts.join(', ')}.`;
      }

      return res.status(200).json({ count: 0, students: [], message });
    }

    res.status(200).json({ count: list.length, students: list });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

export const getStudentById = async (req, res) => {
  try {
    const ref = userFilter(req.params.id);
    if (!ref) {
      return res.status(400).json({ message: 'Invalid student id' });
    }

    const student = await Student.findOne({ ...ref, ...STUDENT_ONLY })
      .populate('assignedAdvisor', 'fullName email')
      .lean();

    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }

    const wf = calculateWorkflow(
      student,
      (await latestWorkflowByStudent([student._id])).get(String(student._id))
    );

    res.status(200).json({
      id: student._id,
      fullName: student.fullName,
      email: student.email,
      studentId: student.studentId,
      studentType: studentTypeOf(student),
      faculty: student.faculty ?? null,
      major: student.major,
      gpa: student.gpa ?? null,
      currentSemester: student.currentSemester,
      studyGroup: student.studyGroup ?? null,
      academicStanding: student.academicStanding ?? null,
      enrollmentStatus: student.enrollmentStatus ?? null,
      assignedAdvisor: studentTypeOf(student) === 'advising' ? student.assignedAdvisor : null,
      workflowStatus: wf.workflowStatus,
      blockingStep: wf.blockingStep,
      accountStatus: student.isActive === false ? 'inactive' : 'active',
      lastUpdate: wf.lastUpdate,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
