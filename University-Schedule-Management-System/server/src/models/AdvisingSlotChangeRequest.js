import mongoose from 'mongoose';

const advisingSlotChangeRequestSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },

  registration: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Registration',
    default: null
  },

  course: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    default: null
  },

  courseOffering: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'CourseOffering',
    default: null
  },

  activityType: {
    type: String,
    enum: ['lecture', 'tutorial', 'lab'],
    default: null
  },

  fromGroupNumber: {
    type: Number,
    default: null
  },

  toGroupNumber: {
    type: Number,
    default: null
  },

  term: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Term',
    default: null
  },

  academicYear: { type: String, default: '' },
  season: { type: String, default: '' },
  courseCode: { type: String, trim: true, default: '' },
  courseName: { type: String, trim: true, default: '' },
  currentSlot: {
    groupNumber: Number,
    day: String,
    startTime: String,
    endTime: String,
    room: { type: String, default: '' }
  },
  preferenceNote: { type: String, trim: true, maxlength: 500, default: '' },
  replacementSlot: {
    groupNumber: Number,
    day: String,
    startTime: String,
    endTime: String,
    room: { type: String, default: '' }
  },

  status: {
    type: String,
    enum: ['pending', 'withdrawn', 'approved', 'rejected'],
    default: 'pending',
    index: true
  },

  responseNote: {
    type: String,
    trim: true,
    default: ''
  },

  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },

  submittedAt: {
    type: Date,
    default: Date.now
  },

  reviewedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

advisingSlotChangeRequestSchema.index({
  student: 1,
  registration: 1,
  activityType: 1,
  status: 1
});

const AdvisingSlotChangeRequest =
  mongoose.models.AdvisingSlotChangeRequest ||
  mongoose.model(
    'AdvisingSlotChangeRequest',
    advisingSlotChangeRequestSchema
  );

export default AdvisingSlotChangeRequest;