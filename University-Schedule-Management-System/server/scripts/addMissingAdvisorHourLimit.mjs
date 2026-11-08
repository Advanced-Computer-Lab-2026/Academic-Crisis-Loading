import {MongoClient} from 'mongodb';
import dotenv from 'dotenv';
import {fileURLToPath} from 'node:url';
dotenv.config({path:fileURLToPath(new URL('../.env',import.meta.url))});
const client=new MongoClient(process.env.MONGO_URI,{serverSelectionTimeoutMS:10000,connectTimeoutMS:10000});
const timer=setTimeout(()=>process.exit(2),30000);
try{
 await client.connect();const users=client.db().collection('users');
 // Explicitly authorized: add only the temporary standard allowance to advising students.
 // Equality to null matches null and missing fields. Existing numeric values are preserved.
 const filter={role:{$in:['advising_student','advising-student']},standardCreditHours:null};
 const result=await users.updateMany(filter,{$set:{standardCreditHours:34}});
 console.log(JSON.stringify({matched:result.matchedCount,modified:result.modifiedCount,stillMissing:await users.countDocuments(filter),allowance34:await users.countDocuments({role:{$in:['advising_student','advising-student']},standardCreditHours:34})}));
}catch(e){console.error('Allowance update failed ('+e.name+'); connection details withheld');process.exitCode=1;}finally{clearTimeout(timer);await client.close();}
