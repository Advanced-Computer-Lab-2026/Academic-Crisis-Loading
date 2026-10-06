import dotenv from 'dotenv';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { User } from '../src/models/User.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

async function createTestCoordinator() {
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });

    const password = await bcrypt.hash('farida123', 10);
    const user = await User.findOneAndUpdate(
      { email: 'farida.khattab@guc.edu.eg' },
      {
        $set: { password, role: 'coordinator', isActive: true },
        $setOnInsert: { name: 'Farida Khattab' }
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );

    const saved = await User.findById(user._id);
    if (!saved || saved.role !== 'coordinator' || !saved.isActive
      || !(await bcrypt.compare('farida123', saved.password))) {
      throw new Error('Coordinator verification failed');
    }
    console.log(`Coordinator ready: ${saved.email} (role: ${saved.role}, active: ${saved.isActive})`);
  } catch (err) {
    // Avoid printing database connection credentials in errors.
    console.error(`Coordinator setup failed (${err.name}). Check database configuration and access.`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

await createTestCoordinator();
