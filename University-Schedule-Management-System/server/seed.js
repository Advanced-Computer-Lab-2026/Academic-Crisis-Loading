import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const rawUser = require('./src/models/User.js');

// Extract model if wrapped in default export or module object
const User = rawUser.default || rawUser.User || rawUser;

dotenv.config();

const seedDB = async () => {
  try {
    const mongoUri = process.env.MONGO_URI || 'mongodb://tasks:pass1234@ac-j3acrgb-shard-00-00.lueesfz.mongodb.net:27017,ac-j3acrgb-shard-00-01.lueesfz.mongodb.net:27017,ac-j3acrgb-shard-00-02.lueesfz.mongodb.net:27017/test?ssl=true&replicaSet=atlas-6to6iy-shard-0&authSource=admin&appName=Cluster0';
    
    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB for seeding...');

    await User.deleteMany({});

    const defaultPassword = await bcrypt.hash('password123', 10);

    const advisor = await User.create({
      name: 'Dr. Ahmad Hassan',
      email: 'ahmad.hassan@guc.edu.eg',
      password: defaultPassword,
      role: 'Advisor',
      status: 'active'
    });

    await User.create({
      name: 'Mariam Ali',
      email: 'mariam.ali@student.guc.edu.eg',
      password: defaultPassword,
      role: 'Normal Student',
      status: 'active',
      studentId: '58-1234',
      studentType: 'Regular',
      major: 'CS',
      currentSemester: 7,
      academicStanding: 'Good Academic Standing',
      assignedAdvisor: advisor._id,
      scheduleStatus: 'Finalized',
      schedule: [
        { courseCode: 'CSEN704', courseName: 'Advanced Computer Lab', type: 'Lecture', day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'C6.201' },
        { courseCode: 'CSEN704', courseName: 'Advanced Computer Lab', type: 'Lab', day: 'Tuesday', startTime: '10:15', endTime: '11:45', room: 'C1.202' }
      ]
    });

    await User.create({
      name: 'Inactive User',
      email: 'inactive.user@student.guc.edu.eg',
      password: defaultPassword,
      role: 'Normal Student',
      status: 'deactivated',
      studentId: '58-9999'
    });

    console.log('Database seeded successfully!');
    process.exit(0);
  } catch (err) {
    console.error('Seeding error:', err);
    process.exit(1);
  }
};

seedDB();