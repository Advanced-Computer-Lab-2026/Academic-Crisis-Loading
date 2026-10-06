import mongoose from 'mongoose';
import { Instructor } from '../models/Instructor.js';

const publicInstructor = (i) => ({ id: i._id.toString(), name: i.name });

// GET /api/instructors?search=   (use this to fill the instructor picker)
export async function getInstructors(req, res, next) {
  try {
    const filter = {};
    if (req.query.search) {
      const escaped = String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.name = { $regex: escaped, $options: 'i' };
    }
    const instructors = await Instructor.find(filter).sort({ name: 1 });
    res.json({ instructors: instructors.map(publicInstructor) });
  } catch (err) {
    next(err);
  }
}

// GET /api/instructors/:id
export async function getInstructor(req, res, next) {
  try {
    const instructor = mongoose.isValidObjectId(req.params.id)
      ? await Instructor.findById(req.params.id)
      : null;
    if (!instructor) return res.status(404).json({ message: 'Instructor not found' });
    res.json({ instructor: publicInstructor(instructor) });
  } catch (err) {
    next(err);
  }
}