import mongoose from 'mongoose';
import dotenv from 'dotenv';
import dns from 'node:dns';

// Local fix for networks whose DNS refuses the SRV lookup that mongodb+srv:// needs.
dns.setServers(['8.8.8.8', '1.1.1.1']);

dotenv.config();

export async function connectDB() {
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing from server/.env');
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('You successfully connected to MongoDB!');
    console.log('DB name:', mongoose.connection.name);
    const cols = await mongoose.connection.db.listCollections().toArray();
    console.log('Collections:', cols.map((c) => c.name));
    return mongoose;
  } catch (err) {
    console.error('MongoDB connection failed:', err.message);
    throw err;
  }
}

export async function disconnectFromMongoDB() {
  await mongoose.connection.close();
}