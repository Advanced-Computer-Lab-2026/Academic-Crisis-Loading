import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

export async function connectDB() {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is missing from environment variables');
    }

    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000
    });
    console.log('You successfully connected to MongoDB!');
    return mongoose;
  } catch (err) {
    console.error('MongoDB connection failed:', err.message);
    throw err;
  }
}

export async function disconnectFromMongoDB() {
  await mongoose.connection.close();
}
