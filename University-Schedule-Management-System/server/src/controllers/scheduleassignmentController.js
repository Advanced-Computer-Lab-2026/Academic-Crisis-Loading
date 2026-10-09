import mongoose from 'mongoose';
import * as StudentModule from '../models/Student.js';
import { StandardScheduleTemplate } from '../models/StandardScheduleTemplate.js';
import { recordWorkflowAction } from './workflowController.js';
import { userFilter } from '../utils/resolveRef.js';

const Student = StudentModule.default ?? StudentModule.StudentProfile ?? StudentModule.Student;
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

async function loadNormalStudent(ref, res) {
  const filter = userFilter(ref);
  if (!filter) {
    res.status(400).json({ message: 'Invalid student id' });
    return null;
  }
  const student = await Student.findOne({ ...filter, role: { $in: ['normal_student', 'advising_student'] } });
  if (!student) {
    res.status(404).json({ message: 'Student not found' });
    return null;
  }
  if (student.studentType !== 'normal') {
    res.status(400).json({ message: 'Only normal students use standard schedule groups' });
    return null;
  }
  return student;
}

// Coordinator: assign or reassign a normal student to a study group
export const assignStudyGroup = async (req, res) => {
  try {
    const student = await loadNormalStudent(req.params.id, res);
    if (!student) return;

    const group = str(req.body?.studyGroup);
    if (!group) return res.status(400).json({ message: 'studyGroup is required' });
    if (student.studyGroup === group) {
      return res.status(400).json({ message: `Student is already assigned to group ${group}` });
    }

    // The group must have a template for the student's major and semester
    const template = await StandardScheduleTemplate.findForGroup({
      major: student.major,
      semester: student.currentSemester,
      studyGroup: group,
      academicYear: str(req.body?.academicYear) ?? undefined,
      term: str(req.body?.term) ?? undefined,
    }).lean();
    if (!template) {
      return res.status(404).json({
        message: `No standard schedule template found for ${student.major} semester ${student.currentSemester}, group ${group}`,
      });
    }

    const reassigned = Boolean(student.studyGroup);
    // updateOne skips full-document validation (normal students have no assignedAdvisor)
    await Student.updateOne({ _id: student._id }, { $set: { studyGroup: group } });
    student.studyGroup = group;

    await recordWorkflowAction({
      student,
      action: reassigned ? 'Schedule Reassigned' : 'Schedule Assigned',
      toStatus: 'Schedule Assigned',
      performedBy: req.user?.id ?? req.user?._id ?? null,
    });

    res.status(200).json({ id: student._id, studyGroup: group, workflowStatus: 'Schedule Assigned' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};