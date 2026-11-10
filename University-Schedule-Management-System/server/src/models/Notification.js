import mongoose from 'mongoose';

const { Schema } = mongoose;

const notificationSchema = new Schema(
  {
    // Who receives it. Works for every stakeholder because they are all Users.
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, default: 'general' }, // e.g. 'schedule-change', 'announcement'
    title: { type: String, required: true },
    message: { type: String, required: true },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },

    // Used by system reminders so one reminder per person per term can be found and updated.
    refKey: { type: String, default: null }, // e.g. the term id
    daysLeft: { type: Number, default: null } // days left when the reminder was last written
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, type: 1, refKey: 1 });

export const Notification = mongoose.model('Notification', notificationSchema);