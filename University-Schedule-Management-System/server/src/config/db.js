import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

export async function connectDB() {
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000
    });
    console.log(`You successfully connected to MongoDB! Database: ${mongoose.connection.name}`);
    return mongoose;
  } catch (err) {
    throw err;
  }
}

export async function disconnectFromMongoDB() {
  await mongoose.connection.close();
}
