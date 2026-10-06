import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    fullName: { type: String },
    email: { type: String, required: true, unique: true, lowercase: true },
    password: { type: String, required: true },
    studentId: { type: String, unique: true, sparse: true },
    role: {
      type: String,
      enum: [
        'normal-student',
        'normal_student',
        'advising-student',
        'advising_student',
        'advisor',
        'coordinator',
        'administrator'
      ],
      default: 'normal-student'
    },
    assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
