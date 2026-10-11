import mongoose from 'mongoose';
import {
  ALL_STATUSES,
  DEFAULT_NORMAL_STATUS,
  DEFAULT_ADVISING_STATUS,
} from './Workflow.js';
import './User.js'; 

export const STUDENT_ROLES = ['normal_student', 'advising_student'];

const studentProfileSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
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
    studyGroup: { type: String, trim: true, default: null },
    enrollmentStatus: String,
    isActive: { type: Boolean, default: true },
    assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    scheduleStatus: { type: String, default: null },
    workflowStatus: { type: String, enum: ALL_STATUSES },
    blockingStep: { type: String, default: null },
    advisingReason: { type: String },
    pendingRequestType: { type: String },
    lastUpdate: { type: Date, default: Date.now }
  },
  { timestamps: true, collection: 'users' }
);


studentProfileSchema.pre('validate', function (next) {
  if (!this.workflowStatus) {
    this.workflowStatus =
      this.studentType === 'advising' ? DEFAULT_ADVISING_STATUS : DEFAULT_NORMAL_STATUS;
  }
  next();
});

const StudentProfile = mongoose.model('StudentProfile', studentProfileSchema);

export default StudentProfile;
export { StudentProfile };
