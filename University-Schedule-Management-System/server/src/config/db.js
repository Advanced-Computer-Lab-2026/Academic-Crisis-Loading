import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

export async function connectDB() {
  if (!process.env.MONGODB_URI?.trim()) {
    throw new Error('MONGODB_URI is required in server/.env');
  }
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required');
    }
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    console.log('You successfully connected to MongoDB!');
    console.log('DB name:', mongoose.connection.name);
    const cols = await mongoose.connection.db.listCollections().toArray();
    console.log('Collections:', cols.map((c) => c.name));
    return mongoose;
  } catch (err) {
    const message = String(err.message).replace(/mongodb(?:\+srv)?:\/\/[^\s]+/g, '[MongoDB connection URI]');
    console.error('MongoDB connection failed:', message);
    throw err;
  }
}

export async function disconnectFromMongoDB() {
  await mongoose.connection.close();
}