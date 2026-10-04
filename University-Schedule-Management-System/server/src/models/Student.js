import mongoose from 'mongoose';
import {
  ALL_STATUSES,
  DEFAULT_NORMAL_STATUS,
  DEFAULT_ADVISING_STATUS,
} from './Workflow.js';
import './User.js'; 

export const STUDENT_ROLES = ['normal_student', 'advising_student'];

const studentSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true, trim: true },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true }, // GUC email
    role: { type: String, enum: STUDENT_ROLES, required: true },
    studentType: { type: String, enum: ['normal', 'advising'], required: true },
    faculty: String,
    major: { type: String, required: true, trim: true },
    gpa: Number,
    academicStanding: String,
    currentSemester: { type: Number, required: true, min: 1 },
    enrollmentStatus: String,
    isActive: { type: Boolean, default: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    workflowStatus: { type: String, enum: ALL_STATUSES },
    blockingStep: { type: String, default: null },
  },
  { timestamps: true, collection: 'users' }
);


studentSchema.pre('validate', function (next) {
  if (!this.workflowStatus) {
    this.workflowStatus =
      this.studentType === 'advising' ? DEFAULT_ADVISING_STATUS : DEFAULT_NORMAL_STATUS;
  }
  next();
});

export default mongoose.models.Student || mongoose.model('Student', studentSchema);