import mongoose from 'mongoose';

const { Schema } = mongoose;

// Read-only view of the instructors that already exist in the database.
// Offerings reference them by _id.
const instructorSchema = new Schema(
  {
    name: { type: String, required: true, trim: true }
  },
  {
    // Change this if your Atlas collection is not literally named "instructors".
    collection: 'Instructors',
    autoIndex: false // never create indexes on shared data
  }
);

// The guard avoids OverwriteModelError if the model is registered twice.
export const Instructor = mongoose.models.Instructor || mongoose.model('Instructor', instructorSchema);