import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
dotenv.config({path:fileURLToPath(new URL('../.env',import.meta.url))});
if(!process.env.MONGODB_URI)throw Error('MONGODB_URI is required');
// Native driver only: no Mongoose models, schema initialization, seeds or app startup.
// The script issues only listCollections, countDocuments and projected find queries.
const client=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:15000,connectTimeoutMS:15000,appName:'AdvisorReadOnlyInspection'});
const deadline=setTimeout(()=>{console.error('Read-only inspection connection timed out; no database writes were requested.');process.exit(2);},35000);
try{
 await client.connect();const db=client.db();
 const names=(await db.listCollections({},{nameOnly:true}).toArray()).map(c=>c.name);
 const collections=[];
 for(const name of names){const col=db.collection(name);const sample=await col.findOne({},{projection:{password:0,resetOtp:0,resetOtpExpires:0}});collections.push({name,count:await col.countDocuments({}),fields:sample?Object.keys(sample):[]});}
 const students=await db.collection('users').find({$or:[{role:{$in:['advising_student','advising-student']}},{studentType:'advising'}]},{projection:{_id:1,role:1,studentType:1,assignedAdvisor:1,standardCreditHours:1,registeredCreditHours:1,graduatingWithinOneYear:1,academicStanding:1,completedHours:1,completedCourses:1,currentCourses:1,remainingCourses:1,academicHistory:1,restrictedCoursePairs:1}}).limit(1000).toArray();
 const advisors=await db.collection('users').find({role:'advisor'},{projection:{_id:1,isActive:1,isAdvisingAdvisor:1}}).toArray();
 const active=new Set(advisors.filter(a=>a.isActive!==false&&a.isAdvisingAdvisor===true).map(a=>String(a._id)));
 const present=key=>students.filter(s=>s[key]!=null).length;
 const numeric=key=>students.filter(s=>typeof s[key]==='number').length;
 const termData=await db.collection('terms').find({},{projection:{_id:0,academicYear:1,season:1,termStart:1,termEnd:1}}).sort({termStart:1}).limit(100).toArray();
 const courses=await db.collection('courses').find({},{projection:{_id:0,code:1,creditHours:1,offeringSeasons:1,prerequisites:1}}).limit(3000).toArray();
 const report={inspectedAt:new Date().toISOString(),database:db.databaseName,readOnly:true,collections,students:{inspected:students.length,limit:1000,assignedToActiveAdvisor:students.filter(s=>active.has(String(s.assignedAdvisor))).length,standardCreditHours:numeric('standardCreditHours'),registeredCreditHours:numeric('registeredCreditHours'),graduatingWithinOneYear:present('graduatingWithinOneYear'),academicStanding:present('academicStanding'),completedHours:numeric('completedHours'),nonemptyRemainingCourses:students.filter(s=>s.remainingCourses?.length||s.academicHistory?.remainingCourses?.length).length,nonemptyRestrictedPairs:students.filter(s=>s.restrictedCoursePairs?.length).length,roles:[...new Set(students.map(s=>s.role))]},advisors:{total:advisors.length,activeAdvising:active.size},terms:termData,courses:{inspected:courses.length,limit:3000,missingCreditHours:courses.filter(c=>!Number.isFinite(c.creditHours)).length,missingSeasons:courses.filter(c=>!c.offeringSeasons?.length).length,missingPrerequisiteArray:courses.filter(c=>!Array.isArray(c.prerequisites)).length}};
 await writeFile(fileURLToPath(new URL('../../DATABASE-INSPECTION.json',import.meta.url)),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report,null,2));
}catch(e){console.error('Read-only inspection failed ('+e.name+'). Connection details withheld.');process.exitCode=1;}finally{clearTimeout(deadline);await client.close();}
