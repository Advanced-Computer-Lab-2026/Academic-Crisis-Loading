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
    required: true
  },

  course: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: true
  },

  courseOffering: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'CourseOffering',
    required: true
  },

  activityType: {
    type: String,
    enum: ['lecture', 'tutorial', 'lab'],
    required: true
  },

  fromGroupNumber: {
    type: Number,
    default: null
  },

  toGroupNumber: {
    type: Number,
    required: true
  },

  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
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