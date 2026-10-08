import dotenv from 'dotenv';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { User } from '../src/models/User.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

async function createTestCoordinator() {
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
    const email = process.env.TEST_COORDINATOR_EMAIL?.trim().toLowerCase();
    const plainPassword = process.env.TEST_COORDINATOR_PASSWORD;
    if (!email || !plainPassword) {
      throw new Error('TEST_COORDINATOR_EMAIL and TEST_COORDINATOR_PASSWORD are required');
    }
    const name = process.env.TEST_COORDINATOR_NAME?.trim() || email.split('@')[0];
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });

    const password = await bcrypt.hash(plainPassword, 10);
    const user = await User.findOneAndUpdate(
      { email },
      {
        $set: { password, role: 'coordinator', isActive: true },
        $setOnInsert: { name }
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );

    const saved = await User.findById(user._id);
    if (!saved || saved.role !== 'coordinator' || !saved.isActive
      || !(await bcrypt.compare(plainPassword, saved.password))) {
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
