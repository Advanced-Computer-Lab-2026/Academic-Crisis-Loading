// import { describe, it, before, after, afterEach, mock } from 'node:test';
// import assert from 'node:assert/strict';
// import express from 'express';
// import jwt from 'jsonwebtoken';
// import router from '../src/routes/advisors.js';
// import { User } from '../src/models/User.js';
// import { Course } from '../src/models/Course.js';
// import { Term } from '../src/models/Term.js';
// import { StudentCourse } from '../src/models/StudentCourse.js';
// import { Registration } from '../src/models/Registration.js';
// import { ScheduleDraft } from '../src/models/ScheduleDraft.js';
// import { AdvisorRequest, ExitExamRequest, ExtraHoursRecord, MandatoryRemovalRequest, GraduationPlan } from '../src/models/AdvisorRequest.js';

// const advisor='1'.repeat(24), student='2'.repeat(24), term='3'.repeat(24);
// const terms=[{_id:term,season:'Winter',academicYear:'2027-2028',termStart:new Date('2027-01-01')},{_id:'4'.repeat(24),season:'Spring',academicYear:'2027-2028',termStart:new Date('2027-03-01')},{_id:'5'.repeat(24),season:'Summer',academicYear:'2027-2028',termStart:new Date('2027-06-01')}];
// const chain=value=>({select(){return this},populate(){return this},sort(){return this},lean:async()=>value});
// let server, base, catalogue, failures, created, studentData;
// const headers={ Authorization: 'Bearer '+jwt.sign({id:advisor},process.env.JWT_SECRET||'supersecretkey123'), 'Content-Type':'application/json' };
// async function submit(reason='The course is unavailable in the upcoming terms.', courseCode='X') {
//  const response=await fetch(base+'/requests',{method:'POST',headers,body:JSON.stringify({type:'exit-exam',term,courseCode,reason})});
//  return {status:response.status,body:await response.json()};
// }
// describe('Advisor exit-exam submission',()=>{
//  before(async()=>{const app=express();app.use(express.json());app.use('/api/advisors',router);app.use((err,req,res,next)=>res.status(500).json({message:err.message}));server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));base=`http://127.0.0.1:${server.address().port}/api/advisors/students/${student}/sprint2`;});
//  after(()=>new Promise(resolve=>server.close(resolve)));
//  afterEach(()=>mock.restoreAll());
//  function setup(failed,other){
//   catalogue=[failed,...(other?[other]:[])];failures=[{status:'failed',course:failed}];created=null;
//   studentData={_id:student,role:'advising_student',assignedAdvisor:advisor,standardCreditHours:4,remainingCourses:catalogue.map(c=>({code:c.code}))};
//   mock.method(User,'findById',async()=>({_id:advisor,role:'advisor',isAdvisingAdvisor:true}));
//   mock.method(User,'findOne',()=>chain(studentData));mock.method(User,'find',()=>chain([]));
//   mock.method(Term,'find',()=>chain(terms));mock.method(Course,'find',()=>chain(catalogue));
//   mock.method(StudentCourse,'find',()=>chain(failures));mock.method(Registration,'find',()=>chain([]));
//   mock.method(ExtraHoursRecord,'find',()=>chain([]));mock.method(AdvisorRequest,'find',()=>chain([]));
//   mock.method(ExitExamRequest,'find',()=>chain([]));mock.method(MandatoryRemovalRequest,'find',()=>chain([]));
//   mock.method(GraduationPlan,'find',()=>chain([]));mock.method(ScheduleDraft,'find',()=>chain([]));
//   mock.method(ExitExamRequest,'create',async value=>{created=value;return {toObject:()=>value}});
//  }
//  const course=(code,seasons)=>({code,name:code,creditHours:4,prerequisites:[],offeringSeasons:seasons});
//  it('stores the failed course and a verified explanation with the checked terms',async()=>{
//   setup(course('X',['Fall']),course('Y',['Spring']));const result=await submit();
//   assert.equal(result.status,201);assert.equal(created.course.code,'X');assert.equal(created.placementEvidence.type,'not-offered');
//   assert.match(created.placementEvidence.explanation,/not offered/);assert.equal(created.placementEvidence.terms.length,3);
//   const stored = new ExitExamRequest(created); assert.equal(stored.validateSync(), undefined);
//   assert.equal(stored.toObject().placementEvidence.type, 'not-offered');
//  });
//  it('rejects when another course still prevents graduation without the failed course',async()=>{
//   setup(course('X',['Winter']),course('Y',['Fall']));const result=await submit();
//   assert.equal(result.status,400);assert.match(result.body.message,/Other remaining courses/);assert.equal(created,null);
//  });
//  it('uses fresh records for the dropdown and does not count a course once it is passed',async()=>{
//   setup(course('X',['Fall']),course('Y',['Fall']));
//   failures.push({status:'failed',course:catalogue[1]});
//   let response=await fetch(base+'/workspace',{headers});let data=await response.json();
//   assert.equal(response.status,200);assert.deepEqual(data.failed.map(row=>row.course.code),['X','Y']);
//   failures.push({status:'passed',course:catalogue[0]});
//   response=await fetch(base+'/workspace',{headers});data=await response.json();
//   assert.deepEqual(data.failed.map(row=>row.course.code),['Y']);
//   assert.equal((await submit('The course is unavailable.','X')).status,400);
//   const result=await submit('The course is unavailable.','Y');
//   assert.equal(result.status,201);assert.equal(created.course.code,'Y');
//  });
//  it('explains the actual failed courses and rejects a numeric-only reason',async()=>{
//   setup(course('X',['Fall']),course('Y',['Fall']));
//   assert.match((await submit('1234567')).body.message,/Explain why/);
//   failures.push({status:'failed',course:catalogue[1]});
//   const result=await submit();assert.equal(result.status,400);
//   assert.match(result.body.message,/2: X, Y/);assert.equal(created,null);
//  });
//  it('rejects repeatable courses, multiple failures, and missing placement data',async()=>{
//   setup(course('X',['Winter']));assert.equal((await submit()).status,400);
//   catalogue[0].offeringSeasons=['Fall'];failures.push({status:'failed',course:course('Y',['Fall'])});assert.equal((await submit()).status,400);
//   failures.pop();catalogue[0].offeringSeasons=[];assert.equal((await submit()).status,400);assert.equal(created,null);
//  });
// });

import { describe, it, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import router from '../src/routes/advisors.js';
import { User } from '../src/models/User.js';
import { Course } from '../src/models/Course.js';
import { Term } from '../src/models/Term.js';
import { StudentCourse } from '../src/models/StudentCourse.js';
import { Registration } from '../src/models/Registration.js';
import { CourseOffering } from '../src/models/CourseOffering.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';
import { AdvisorRequest, ExitExamRequest, ExtraHoursRecord, MandatoryRemovalRequest, GraduationPlan } from '../src/models/AdvisorRequest.js';

const advisor='1'.repeat(24), student='2'.repeat(24), term='3'.repeat(24);
const terms=[{_id:term,season:'Winter',academicYear:'2027-2028',termStart:new Date('2027-01-01')},{_id:'4'.repeat(24),season:'Spring',academicYear:'2027-2028',termStart:new Date('2027-03-01')},{_id:'5'.repeat(24),season:'Summer',academicYear:'2027-2028',termStart:new Date('2027-06-01')}];
const chain=value=>({select(){return this},populate(){return this},sort(){return this},lean:async()=>value});
let server, base, catalogue, failures, created, studentData, offeringsOverride, courseCounter=0;
const headers={ Authorization: 'Bearer '+jwt.sign({id:advisor},process.env.JWT_SECRET||'supersecretkey123'), 'Content-Type':'application/json' };
async function submit(reason='The course is unavailable in the upcoming terms.', courseCode='X') {
 const response=await fetch(base+'/requests',{method:'POST',headers,body:JSON.stringify({type:'exit-exam',term,courseCode,reason})});
 return {status:response.status,body:await response.json()};
}
describe('Advisor exit-exam submission',()=>{
 before(async()=>{const app=express();app.use(express.json());app.use('/api/advisors',router);app.use((err,req,res,next)=>res.status(500).json({message:err.message}));server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));base=`http://127.0.0.1:${server.address().port}/api/advisors/students/${student}/sprint2`;});
 after(()=>new Promise(resolve=>server.close(resolve)));
 afterEach(()=>mock.restoreAll());
 function setup(failed,other){
  catalogue=[failed,...(other?[other]:[])];failures=[{status:'failed',course:failed}];created=null;offeringsOverride=null;
  studentData={_id:student,role:'advising_student',assignedAdvisor:advisor,standardCreditHours:4,remainingCourses:catalogue.map(c=>({code:c.code}))};
  mock.method(User,'findById',async()=>({_id:advisor,role:'advisor',isAdvisingAdvisor:true}));
  mock.method(CourseOffering,'find',filter=>{
   const offers=offeringsOverride??catalogue.filter(item=>String(item._id)===String(filter.course)).flatMap(item=>terms.filter(term=>item.offeringSeasons.includes(term.season)).map(term=>({term:term.season})));
   return chain(offers);
  });
  mock.method(User,'findOne',()=>chain(studentData));mock.method(User,'find',()=>chain([]));
  mock.method(Term,'find',()=>chain(terms));mock.method(Course,'find',()=>chain(catalogue));
  mock.method(StudentCourse,'find',()=>chain(failures));mock.method(Registration,'find',()=>chain([]));
  mock.method(ExtraHoursRecord,'find',()=>chain([]));mock.method(AdvisorRequest,'find',()=>chain([]));
  mock.method(ExitExamRequest,'find',()=>chain([]));mock.method(MandatoryRemovalRequest,'find',()=>chain([]));
  mock.method(GraduationPlan,'find',()=>chain([]));mock.method(ScheduleDraft,'find',()=>chain([]));
  mock.method(ExitExamRequest,'create',async value=>{created=value;return {toObject:()=>value}});
 }
 const course=(code,seasons)=>({_id:String(++courseCounter).padStart(24,'0'),code,name:code,creditHours:4,prerequisites:[],offeringSeasons:seasons});
 it('stores the failed course and a verified explanation with the checked terms',async()=>{
  setup(course('X',['Fall']),course('Y',['Spring']));const result=await submit();
  assert.equal(result.status,201);assert.equal(created.course.code,'X');assert.equal(created.placementEvidence.type,'not-offered');
  assert.match(created.placementEvidence.explanation,/not offered/);assert.equal(created.placementEvidence.terms.length,3);
  const stored = new ExitExamRequest(created); assert.equal(stored.validateSync(), undefined);
  assert.equal(stored.toObject().placementEvidence.type, 'not-offered');
 });
 it('rejects when another course still prevents graduation without the failed course',async()=>{
  setup(course('X',['Winter']),course('Y',['Fall']));const result=await submit();
  assert.equal(result.status,400);assert.match(result.body.message,/Other remaining courses/);assert.equal(created,null);
 });
 it('uses fresh records for the dropdown and does not count a course once it is passed',async()=>{
  setup(course('X',['Fall']),course('Y',['Fall']));
  failures.push({status:'failed',course:catalogue[1]});
  let response=await fetch(base+'/workspace',{headers});let data=await response.json();
  assert.equal(response.status,200);assert.deepEqual(data.failed.map(row=>row.course.code),['X','Y']);
  failures.push({status:'passed',course:catalogue[0]});
  response=await fetch(base+'/workspace',{headers});data=await response.json();
  assert.deepEqual(data.failed.map(row=>row.course.code),['Y']);
  assert.equal((await submit('The course is unavailable.','X')).status,400);
  const result=await submit('The course is unavailable.','Y');
  assert.equal(result.status,201);assert.equal(created.course.code,'Y');
 });
 it('reads a failed course from completedCourses when no StudentCourse record exists',async()=>{
  setup(course('X',['Fall']));
  failures.splice(0);
  studentData.completedCourses=[{code:'X',name:'X',grade:'F'}];
  studentData.academicHistory={completedCourses:[{code:'X',name:'X',grade:'F'}],remainingCourses:[{code:'X'}]};
  const response=await fetch(base+'/workspace',{headers});
  const data=await response.json();
  assert.equal(response.status,200);
  assert.deepEqual(data.failed.map(row=>row.course.code),['X']);
 });
 it('recognizes FA and FF completed-course grades as failures',async()=>{
  setup(course('X',['Fall']));
  failures.splice(0);
  studentData.completedCourses=[{code:'X',name:'X',grade:'FA'}];
  studentData.remainingCourses=[{code:'X'}];
  let response=await fetch(base+'/workspace',{headers});
  let data=await response.json();
  assert.equal(response.status,200);
  assert.deepEqual(data.failed.map(row=>row.course.code),['X']);
  assert.deepEqual(data.completed,[]);

  studentData.completedCourses=[{code:'X',name:'X',grade:'FF'}];
  response=await fetch(base+'/workspace',{headers});
  data=await response.json();
  assert.deepEqual(data.failed.map(row=>row.course.code),['X']);
  assert.deepEqual(data.completed,[]);
 });
 it('explains the actual failed courses and rejects a numeric-only reason',async()=>{
  setup(course('X',['Fall']),course('Y',['Fall']));
  assert.match((await submit('1234567')).body.message,/Explain why/);
  failures.push({status:'failed',course:catalogue[1]});
  const result=await submit();assert.equal(result.status,400);
  assert.match(result.body.message,/2: X, Y/);assert.equal(created,null);
 });
 it('rejects repeatable courses, multiple failures, and missing placement data',async()=>{
  setup(course('X',['Winter']));assert.equal((await submit()).status,400);
  catalogue[0].offeringSeasons=['Fall'];failures.push({status:'failed',course:course('Y',['Fall'])});assert.equal((await submit()).status,400);
  failures.pop();catalogue[0].offeringSeasons=[];assert.equal((await submit()).status,400);assert.equal(created,null);
 });
 it('uses published term offerings rather than broad catalog seasons for exit-exam repeatability',async()=>{
  setup(course('X',['Spring']));
  offeringsOverride=[];
  const result=await submit();
  assert.equal(result.status,201);
  assert.equal(created.placementEvidence.type,'not-offered');
 });
});
