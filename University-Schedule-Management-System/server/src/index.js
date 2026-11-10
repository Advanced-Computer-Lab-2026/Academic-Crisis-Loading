import './loadEnv.js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
import app from './app.js';
import { connectDB } from './config/db.js';
import mongoose from 'mongoose';
import { startAdvisingDeadlineReminders } from './services/advisingDeadlineReminders.js';

const PORT = process.env.PORT || 4000;

async function bootstrap() {
  await connectDB();
  await new Promise((resolve, reject) => {
    const server = app.listen(PORT, () => {
      console.log(`API listening on http://localhost:${PORT}`);
      resolve();
    });
    server.once('error', reject);
  });
  // advising-deadline reminders for advisors and coordinators (checks now, then every hour)
  startAdvisingDeadlineReminders();
}
bootstrap().catch(async err => {
  const message = String(err.message).replace(/mongodb(?:\+srv)?:\/\/[^\s]+/g, '[MongoDB connection URI]');
  console.error(`Backend startup failed (${err.name}): ${message}`);
  await mongoose.disconnect();
  process.exitCode = 1;
});