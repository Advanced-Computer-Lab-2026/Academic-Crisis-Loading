import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SWAP_STATUSES = ['Open', 'Completed', 'Withdrawn', 'Expired'];

// One document per whole-schedule swap request made by a normal student.
// The requester's identity is stored here but is never returned to other students.
const swapRequestSchema = new Schema(
  {
    requester: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    // The term in progress when the request was submitted (its swapDeadline governs the request).
    term: { type: Schema.Types.ObjectId, ref: 'Term', required: true },
    academicYear: { type: String, required: true },
    season: { type: String, required: true },

    major: { type: String, required: true },
    semester: { type: Number, required: true },

    // Snapshot taken from the processed record at submission time (never typed by the student).
    currentGroup: { type: String, required: true },
    desiredGroups: {
      type: [String],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'At least one desired group is required']
    },
    // Sorted, normalised registered course codes joined by "|": used for the exact subject match.
    courseKey: { type: String, required: true },
    schedule: { type: Schema.Types.Mixed, default: null },

    status: { type: String, enum: SWAP_STATUSES, default: 'Open', index: true },

    completedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    completedAt: { type: Date, default: null },
    // The group the completing student came from (= the requester's new group).
    completedFromGroup: { type: String, default: null },
    withdrawnAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null }
  },
  { timestamps: true }
);

// A student may have only one active (Open) swap request at a time.
swapRequestSchema.index(
  { requester: 1 },
  { unique: true, partialFilterExpression: { status: 'Open' } }
);
swapRequestSchema.index({ status: 1, term: 1, courseKey: 1, desiredGroups: 1 });

export const SwapRequest = mongoose.model('SwapRequest', swapRequestSchema, 'swap_requests');