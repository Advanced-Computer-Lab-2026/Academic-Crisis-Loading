import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

export async function connectDB() {
  if (!process.env.MONGO_URI?.trim()) {
    throw new Error('MONGO_URI is required in server/.env');
  }
  try {
    await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
    console.log('Connected to MongoDB');
    return mongoose;
  } catch (err) {
    // Do not include connection strings or credentials in startup logs.
    const error = new Error('MongoDB connection failed. Check MONGO_URI and database network access.');
    error.name = err.name;
    throw error;
  }
}

export async function disconnectFromMongoDB() {
  await mongoose.connection.close();
}
