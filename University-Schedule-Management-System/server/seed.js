const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const User = require('./src/models/User');

const seedDB = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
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

    console.log('Database seeded successfully!');
    process.exit(0);
  } catch (err) {
    console.error('Seeding error:', err);
    process.exit(1);
  }
};

seedDB();