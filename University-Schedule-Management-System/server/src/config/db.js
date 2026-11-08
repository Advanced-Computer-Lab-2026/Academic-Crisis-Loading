import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

export async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("You successfully connected to MongoDB!");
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
