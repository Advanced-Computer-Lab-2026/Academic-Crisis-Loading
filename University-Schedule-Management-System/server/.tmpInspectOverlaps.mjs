import mongoose from 'mongoose';
import dotenv from 'dotenv';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
dotenv.config();
try {
 await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000});
 const db=mongoose.connection.db;
 const users=await db.collection('users').find({$or:[{name:/dina.*wahba/i},{fullName:/dina.*wahba/i}]},{projection:{name:1,fullName:1,studentType:1,major:1,currentSemester:1,studyGroup:1,schedule:1}}).toArray();
 const clashes=sessions=>sessions.flatMap((a,i)=>sessions.slice(i+1).filter(b=>a.day===b.day&&a.startTime<b.endTime&&b.startTime<a.endTime).map(b=>[`${a.courseCode} ${a.activityType||a.type} G${a.groupNumber} ${a.day} ${a.startTime}-${a.endTime}`,`${b.courseCode} ${b.activityType||b.type} G${b.groupNumber} ${b.day} ${b.startTime}-${b.endTime}`]));
 console.log('Matching student',users);
 const templates=await db.collection('standardscheduletemplates').find({major:'DMET',semester:5}).sort({createdAt:-1}).toArray();
 for(const t of templates.slice(0,6)) console.log('TEMPLATE',JSON.stringify({id:t._id,group:t.studyGroup,year:t.academicYear,term:t.term,clashes:clashes(t.sessions),sessions:t.sessions}));
 const {buildWeeklySchedule}=await import('./src/controllers/weeklyScheduleController.js');
 for(const u of users) {
  const result=await buildWeeklySchedule({params:{studentId:String(u._id)},user:{id:String(u._id)},query:{}});
  console.log('ACTUAL',JSON.stringify({name:u.fullName||u.name,status:result.status,clashes:clashes((result.body.week||[]).flatMap(d=>d.sessions))}));
  writeFileSync(join(tmpdir(),'ux-dina-week.json'),JSON.stringify(result.body));
  const regs=await db.collection('registered_courses').find({student:u._id}).toArray();
  console.log('Registration groups',regs.map(r=>({course:r.course,lecture:r.lectureGroup,tutorial:r.tutorialGroup,lab:r.labGroup})));
  console.log('RECENT SWAPS',await db.collection('swap_requests').find({$or:[{requester:u._id},{completedBy:u._id}]}).sort({updatedAt:-1}).limit(4).project({requester:1,status:1,currentGroup:1,completedFromGroup:1,completedBy:1,createdAt:1,updatedAt:1}).toArray());
  console.log('TIMES',await db.collection('users').findOne({_id:u._id},{projection:{createdAt:1,updatedAt:1}}),regs.map(r=>({created:r.createdAt,updated:r.updatedAt})));
  const template=templates.find(t=>t.studyGroup===u.studyGroup);
  const offerings=await db.collection('courseofferings').find({course:{$in:regs.map(r=>r.course)},academicYear:{$in:['2026-2027','2026/2027']},term:'Winter',status:'published'}).toArray();
  const proposed=template.sessions.map(s=>{
   const o=offerings.find(o=>String(o.courseCode).replace(/\s/g,'')===s.courseCode.replace(/\s/g,''));
   const slots=o?.slots.filter(x=>x.type===s.activityType&&String(x.groupNumber)===s.groupNumber)||[];
   return {course:s.courseCode,type:s.activityType,group:s.groupNumber,matchingMeetings:slots.length,capacity:slots.map(x=>({used:x.assignedCount,max:x.maxCapacity}))};
  });
  console.log('PROPOSED GROUP 1',JSON.stringify(proposed));
 }
} catch(e){console.error(e.message.replace(/mongodb(?:\+srv)?:\/\/[^\s]+/g,'[redacted]'));process.exitCode=1;}finally{await mongoose.disconnect();}
