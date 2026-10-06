import Joi from 'joi';
import { User } from '../models/User.js';

const emailSchema = Joi.object({
  email: Joi.string().trim().lowercase().email()
    .pattern(/^[^@]+@guc\.edu\.eg$/).required()
});

function publicAdvisor(advisor) {
  return {
    id: advisor._id.toString(),
    name: advisor.name || advisor.fullName,
    email: advisor.email,
    isAdvisingAdvisor: advisor.isAdvisingAdvisor === true
  };
}

// Resolve an existing advisor's full name before the Coordinator adds them.
export async function lookupAdvisor(req, res, next) {
  try {
    const { value, error } = emailSchema.validate(req.query, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const advisor = await User.findOne({ email: value.email, role: 'advisor' });
    if (!advisor) return res.status(404).json({ message: 'Advisor not found' });

    res.json({ advisor: publicAdvisor(advisor) });
  } catch (err) {
    next(err);
  }
}

export async function addAdvisor(req, res, next) {
  try {
    const { value, error } = emailSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    // Conditional update ensures simultaneous additions cannot both succeed.
    const advisor = await User.findOneAndUpdate(
      { email: value.email, role: 'advisor', isAdvisingAdvisor: { $ne: true } },
      { $set: { isAdvisingAdvisor: true } },
      { new: true, runValidators: true }
    );
    if (!advisor) {
      const existing = await User.findOne({ email: value.email, role: 'advisor' });
      if (!existing) return res.status(404).json({ message: 'Advisor not found' });
      return res.status(409).json({ message: 'Advisor is already in the advising system' });
    }

    res.status(201).json({ advisor: publicAdvisor(advisor) });
  } catch (err) {
    next(err);
  }
}
