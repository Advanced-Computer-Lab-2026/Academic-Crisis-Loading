import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    password: { type: String, required: true },
    role: {
      type: String,
      enum: ['student', 'advisor', 'admin'],
      default: 'student'
    },
    major: { type: String },
    studentId: {
      type: String,
      match: [/^\d{2}-\d{5}$/, 'Please provide a valid student ID in XX-XXXXX format']
    }
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
