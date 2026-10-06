import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    password: { type: String, required: true },
    role: { 
    type: String, 
    enum: ['Normal Student', 'Advising Student', 'Advisor', 'Coordinator', 'Administrator'], 
    required: true },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    
    // Student Profile Fields (Req 4)
  studentId: { type: String },
  studentType: { type: String },
  major: { type: String },
  currentSemester: { type: Number },
  academicStanding: { type: String },
  assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  scheduleStatus: { type: String },

  // OTP Reset Fields (Req 2)
  resetOtp: { type: String },
  resetOtpExpires: { type: Date },
  
  
  // Schedule Fields (Req 49)
  schedule: [
    {
      courseCode: String,
      courseName: String,
      type: String, // Lecture, Tutorial, Lab
      day: String,
      startTime: String,
      endTime: String,
      room: String
    }
  ]
},
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
