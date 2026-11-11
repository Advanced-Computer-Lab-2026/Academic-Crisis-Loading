import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
if (!process.env.MONGODB_URI) throw Error('MONGODB_URI is required');
const client = new MongoClient(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000
});
const deadline = setTimeout(() => {
  console.error('Summer offering update timed out. Rerun to verify or finish the update.');
  process.exit(2);
}, 30000);
try {
  await client.connect();
  const courses = client.db().collection('courses');
  // All courses are available in Summer for this project. Preserve other seasons.
  const result = await courses.updateMany({}, { $addToSet: { offeringSeasons: 'Summer' } });
  const total = await courses.countDocuments();
  const summer = await courses.countDocuments({ offeringSeasons: 'Summer' });
  console.log(JSON.stringify({ matched: result.matchedCount, modified: result.modifiedCount, total, summer }));
  if (total !== summer) throw Error('Summer offering verification failed');
} catch (error) {
  console.error(`Summer offering update failed (${error.name}); connection details withheld.`);
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  await client.close();
}
