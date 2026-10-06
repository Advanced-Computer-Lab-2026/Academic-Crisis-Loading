const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

// Connect to MongoDB using your .env variable
mongoose.connect(process.env.DATABASE_URL || process.env.MONGO_URI);

// Read JSON files
const courses = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'courses.json'), 'utf-8'));
const users = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'users.json'), 'utf-8'));

// Define temporary or imported schemas
const Course = mongoose.model('Course', new mongoose.Schema({}, { strict: false }));
const User = mongoose.model('User', new mongoose.Schema({}, { strict: false }));

const seedDB = async () => {
  try {
    // Clear existing data
    await Course.deleteMany({});
    await User.deleteMany({});

    // Insert new data
    await Course.insertMany(courses);
    await User.insertMany(users);

    console.log('Database seeded successfully!');
    process.exit();
  } catch (err) {
    console.error('Error seeding database:', err);
    process.exit(1);
  }
};

seedDB();