// import {presentExtraRequest,withdrawableExtraFilter} from '../services/requestCompatibility.js';
// import { GraduationPlan, AdvisorRequest, ExitExamRequest, ExtraHoursRecord, MandatoryRemovalRequest } from '../models/AdvisorRequest.js';
// import { loadRemovalEligibility, checkRemovalReason, removalReasonType } from '../services/mandatoryRemovalPolicy.js';
// import { Router } from 'express';
// import { getAdvisingStudents, getStudentDetails, lookupAdvisor, addAdvisor, removeAdvisor } from '../controllers/advisorController.js';
// import { protect } from '../middleware/authMiddleware.js';
// import { advisorOrCoordinatorAccess } from '../middleware/advisorAccess.js';
// import { getAdvisorAssignment, assignAdvisor, searchAdvisingStudents } from '../controllers/advisorAssignmentController.js';

// import {Registration} from '../models/Registration.js';
// import {flattenPlan,presentPlan,groupPlan,termLimits,assessExitExamPlacement} from '../services/graduationPlanService.js';
// import Joi from 'joi';
// import mongoose from 'mongoose';
// import {User} from '../models/User.js';
// import {Course} from '../models/Course.js';
// import {Term} from '../models/Term.js';
// import {StudentCourse} from '../models/StudentCourse.js';
// import {userFilter} from '../utils/resolveRef.js';
// import {codeKey,extraHoursPolicy,validatePlan} from '../services/advisorPolicy.js';
// import {extraHoursFacts,loadExtraHoursFacts} from '../services/extraHoursEligibility.js';
// import { notifyCoordinators, COORDINATOR_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';

// const studentAdvisorRouter=Router({mergeParams:true});
// studentAdvisorRouter.use(protect,async(req,res,next)=>{
//  try {
//  const advisor=await User.findById(req.user.id||req.user._id);
//  if(advisor?.role!=='advisor'||!advisor.isAdvisingAdvisor||advisor.isActive===false) return res.status(403).json({message:'Active advising advisor required'});
//  const ref=userFilter(req.params.studentId);
//  if(!ref) return res.status(400).json({message:'Invalid student reference'});
//  const student=await User.findOne({...ref,assignedAdvisor:advisor._id,role:{$in:['advising_student','advising-student']}}).select('-password -resetOtp -resetOtpExpires').lean();
//  if(!student) return res.status(404).json({message:'Assigned advising student not found'});
//  student.standardCreditHours ??= 34;
//  req.advisorId=advisor._id;req.advisorName=advisor.fullName||advisor.name;req.student=student;next();
//  }catch(e){next(e);}
// });
// const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e);}};
// const scope=req=>({student:req.student._id,advisor:req.advisorId});
// const who=s=>`${s.fullName||s.name}${s.studentId?` (ID: ${s.studentId})`:''}`;
// const byAdvisor=req=>req.advisorName||'An advisor';
// async function context(req){
//  const terms=await Term.find({season:{$in:['Winter','Spring','Summer']},termStart:{$gt:new Date()}}).sort({termStart:1}).lean();
//  const nextTerms=['Winter','Spring','Summer'].map(s=>terms.find(t=>t.season===s)).filter(Boolean).sort((a,b)=>a.termStart-b.termStart);
//  // Extra hours (83) may also be requested for the term in progress, until its advising deadline (16).
//  const now=new Date();
//  const current=await Term.findOne({season:{$in:['Winter','Spring','Summer']},termStart:{$lte:now},termEnd:{$gte:now}}).sort({termStart:-1}).lean();
//  const currentOpen=current&&(!current.advisingDeadline||new Date(current.advisingDeadline)>=now);
//  const extraHoursTerms=[...(currentOpen?[current]:[]),...nextTerms.filter(t=>!current||String(t._id)!==String(current._id))];
//  const records=await StudentCourse.find({student:req.student._id}).populate('course').lean();
//  const courses=await Course.find().lean();
//  const registrations=await Registration.find({student:req.student._id}).populate('course').lean();
//  // A failed course counts as registered only once the Advisor approved taking it again (as in the student's registered courses).
//  req.student.registeredCreditHours=registrations.filter(r=>!r.isFailed||r.advisorApproved).reduce((n,r)=>n+(r.course?.creditHours||0),0);
//  // Course history includes failed attempts; explicit course records take precedence.
//  const recordPassed=new Set(records.filter(r=>r.status==='passed').map(r=>codeKey(r.course?.code)));
//  const recordUnpassed=new Set(records.filter(r=>r.status!=='passed').map(r=>codeKey(r.course?.code)));
//  const history=req.student.completedCourses?.length?req.student.completedCourses:req.student.academicHistory?.completedCourses||[];
//  const completed=[...history.filter(c=>{const key=codeKey(c.code||c.courseCode);return recordPassed.has(key)||(!recordUnpassed.has(key)&&!['F','FAIL','FAILED','UNATTENDED'].includes(String(c.grade||c.status||'').trim().toUpperCase()));}).map(c=>c.code||c.courseCode),...records.filter(r=>r.status==='passed').map(r=>r.course?.code)].filter(Boolean);
//  const passed=new Set(completed.map(codeKey));
//  const remainingMap=new Map(((req.student.remainingCourses?.length?req.student.remainingCourses:req.student.academicHistory?.remainingCourses)||[]).map(c=>[codeKey(c.code||c.courseCode),c]));
//  for(const r of records.filter(r=>r.status!=='passed'&&r.course))remainingMap.set(codeKey(r.course.code),r.course);
//  const remaining=[...remainingMap.values()].filter(c=>!passed.has(codeKey(c.code||c.courseCode)));
//  const failed=records.filter(r=>r.status==='failed'&&r.course&&!passed.has(codeKey(r.course.code)));
//  // Courses the student failed before: their extra hours are repeated-course hours (83).
//  const repeated=[...new Set([...failed.map(r=>r.course.code),...registrations.filter(r=>r.isFailed).map(r=>r.course?.code),...history.filter(c=>['F','FF','FA','FAIL','FAILED'].includes(String(c.grade||c.status||'').trim().toUpperCase())).map(c=>c.code||c.courseCode)].filter(Boolean).map(codeKey))];
//  return {terms:nextTerms,extraHoursTerms,records,courses,remaining,completed,failed,repeated};
// }
// studentAdvisorRouter.get('/workspace',wrap(async(req,res)=>{
//  const ctx=await context(req);
//  const requests=await AdvisorRequest.find(scope(req)).sort({createdAt:-1}).lean();
//  const requestTerms=await Term.find({_id:{$in:requests.filter(r=>r.type==='extra-hours'&&r.term).map(r=>r.term)}}).lean();
//  for(const request of requests.filter(r=>r.type==='extra-hours')){const term=requestTerms.find(t=>String(t._id)===String(request.term));if(term)request.term={season:term.season,academicYear:term.academicYear};}
//  const extraRequests=await ExtraHoursRecord.find(scope(req)).lean();
//  const removals=await MandatoryRemovalRequest.find(scope(req)).lean();
//  const exits=await ExitExamRequest.find(scope(req)).sort({createdAt:-1}).lean();
//  const approved=await AdvisorRequest.find({student:req.student._id,status:{$in:['approved','paid']}}).lean();
//  const extra=await ExtraHoursRecord.find({student:req.student._id,decision:'approved'}).lean();
//  const approvedExits=await ExitExamRequest.find({student:req.student._id,status:'approved'}).lean();
//  const limits=termLimits(req.student,ctx.terms,extra,approved);
//  const approvedExitCodes=new Set(ctx.failed.map(f=>codeKey(f.course.code))).size===1?[...approvedExits.map(r=>r.course?.code),...approved.filter(r=>r.type==='exit-exam').map(r=>r.courseCode)].filter(code=>ctx.failed.some(f=>codeKey(f.course.code)===codeKey(code))).map(codeKey):[];
//  const removalEligibility=await loadRemovalEligibility(req.student,ctx);
//  res.json({...ctx,standardAllowance:extraHoursFacts(req.student).standardAllowance,removalEligibility,limits,approvedExitCodes,student:req.student,requests:[...requests,...extraRequests.map(presentExtraRequest),...removals.map(r=>({...r,type:'mandatory-removal',courseCode:r.course?.code})),...exits.map(r=>({...r,type:'exit-exam',courseCode:r.course?.code}))],plans:(await GraduationPlan.find(scope(req)).sort({createdAt:-1}).lean()).map(presentPlan)});
// }));
// const requestInput=Joi.object({type:Joi.string().valid('mandatory-removal','extra-hours','exit-exam').required(),term:Joi.string().hex().length(24),courseCode:Joi.string().trim(),reason:Joi.string().trim().min(5).max(2000).required(),reasonType:Joi.string().valid('first-makeup','second-makeup','completed-hours','restricted-pair','deferral-157-hours','deferral-restricted-courses'),courses:Joi.array().items(Joi.string().trim()).unique().min(1),requestedHours:Joi.number().positive()});
// studentAdvisorRouter.post('/requests',wrap(async(req,res)=>{
//  const {value,error}=requestInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
//  const ctx=await context(req),s=req.student;
//  const reject=message=>res.status(400).json({message});
//  // Extra hours: the term in progress (before its advising deadline) or one of the next terms; other requests: the next terms.
//  const allowedTerms=value.type==='extra-hours'?ctx.extraHoursTerms:ctx.terms;
//  if(!allowedTerms.some(t=>String(t._id)===value.term))return reject(value.type==='extra-hours'?'Choose the current term (before its advising deadline) or one of the next Winter, Spring or Summer terms':'Choose one of the next Winter, Spring or Summer terms');
//  const course=ctx.courses.find(c=>codeKey(c.code)===codeKey(value.courseCode));
//  if(value.type==='extra-hours'){
//  if(!value.courses?.length)return reject('Select courses');
//  const selected=value.courses.map(code=>ctx.courses.find(c=>codeKey(c.code)===codeKey(code)));
//  if(selected.some(c=>!c)||new Set(selected.map(c=>codeKey(c.code))).size!==selected.length)return reject('Invalid or duplicate course');
//  if(selected.some(c=>!ctx.remaining.some(r=>codeKey(r.code||r.courseCode)===codeKey(c.code))))return reject('Only remaining courses may be requested');
//  value.courses=selected.map(c=>({code:c.code,hours:c.creditHours,repeated:ctx.repeated.includes(codeKey(c.code))}));
//  value.requestedHours=value.courses.reduce((total,course)=>total+course.hours,0);
//  const termDoc=allowedTerms.find(t=>String(t._id)===value.term);
//  const facts=await loadExtraHoursFacts(s,{term:termDoc,courses:value.courses});
//  try{Object.assign(value,extraHoursPolicy(facts,value.courses,value.requestedHours));}catch(e){return reject(e.message);}
//  const storedActive=await ExtraHoursRecord.exists({student:s._id,'term.season':termDoc.season,'term.academicYear':{$in:[termDoc.academicYear,termDoc.academicYear.replaceAll('-','/')]},decision:{$in:['pending','approved']},settlementStatus:{$nin:['cancelled','refunded']}});
//  if(storedActive)return res.status(409).json({message:'An active extra-hours request already exists for this term'});
//  const existing=await AdvisorRequest.exists({student:s._id,type:'extra-hours',term:value.term,status:{$in:['pending','approved','paid','deferred']}});
//  if(existing)return res.status(409).json({message:'An active extra-hours request already exists for this term'});
//  }else{
//  if(!course)return reject('Select a valid course');value.courseCode=course.code;
//  if(value.type==='mandatory-removal'){
//  const eligibility=await loadRemovalEligibility(s,ctx);
//  const invalid=checkRemovalReason(eligibility,course.code,value.term,value.reasonType);
//  if(invalid)return reject(invalid);
//  const mandatory=eligibility.courses.find(item=>codeKey(item.code)===codeKey(course.code));
//  if(await MandatoryRemovalRequest.exists({student:s._id,'course.code':course.code,status:'pending'}))return res.status(409).json({message:'A pending removal request already exists for this course.'});
//  const termDoc=ctx.terms.find(t=>String(t._id)===value.term);
//  const removal=await MandatoryRemovalRequest.create({...scope(req),term:{academicYear:termDoc.academicYear,season:termDoc.season},course:{code:course.code,name:course.name,creditHours:course.creditHours},courseStatus:mandatory.status,reasonType:removalReasonType(value.reasonType),reason:value.reason,submittedAt:new Date()});
//  await notifyCoordinators({type:NT.MANDATORY_REMOVAL,title:'Mandatory course removal request',message:`${byAdvisor(req)} submitted a mandatory-course removal request for student ${who(s)}, course ${course.code}.`});
//  return res.status(201).json({request:{...removal.toObject(),type:'mandatory-removal'}});
//  }else{
//  if(!/\p{L}/u.test(value.reason))return reject('Explain why the failed course cannot be placed in the upcoming terms.');
//  const failedCourses=[...new Map(ctx.failed.map(row=>[codeKey(row.course.code),row.course])).values()];
//  if(failedCourses.length!==1){
//   const names=failedCourses.map(item=>item.code).join(', ');
//   return reject(failedCourses.length ? `Exit exam requires exactly one remaining failed course. The student currently has ${failedCourses.length}: ${names}.` : 'Exit exam requires exactly one remaining failed course; none are currently recorded.');
//  }
//  if(!ctx.remaining.some(c=>codeKey(c.code||c.courseCode)===codeKey(course.code))||codeKey(failedCourses[0].code)!==codeKey(course.code))return reject(`The selected course is not the remaining failed course. Select ${failedCourses[0].code}.`);
//  const approved=await ExtraHoursRecord.find({student:s._id,decision:'approved'}).lean();
//  const legacy=await AdvisorRequest.find({student:s._id,type:'extra-hours',status:{$in:['approved','paid']}}).lean();
//  let assessment;
//  try{assessment=assessExitExamPlacement(course.code,ctx.remaining,ctx.completed,ctx.courses,ctx.terms,termLimits(s,ctx.terms,approved,legacy));
//  }catch(e){return reject(e.message);}
//  if(!assessment.eligible)return reject(assessment.reason);
//  const request=await ExitExamRequest.create({...scope(req),course:{code:course.code,name:course.name,creditHours:course.creditHours},reason:value.reason,placementEvidence:assessment.evidence,submittedAt:new Date()});
//  await notifyCoordinators({type:NT.EXIT_EXAM,title:'Exit-exam request',message:`${byAdvisor(req)} submitted an exit-exam request for student ${who(s)}, course ${course.code}.`});
//  return res.status(201).json({request:{...request.toObject(),type:'exit-exam',courseCode:course.code}});
//  }
//  }
//  const termDoc=allowedTerms.find(t=>String(t._id)===value.term);
//  const request=await ExtraHoursRecord.create({...scope(req),term:{academicYear:termDoc.academicYear,season:termDoc.season},reason:value.reason,courses:value.courses.map(c=>({code:c.code,hours:c.hours,kind:c.repeated?'repeated':'new'})),eligibility:{eligible:true,standardAllowance:value.standardAllowance,graduatingWithinOneYear:value.graduatingWithinOneYear,registeredHours:value.registeredHours,requestedHours:value.requestedHours,totalHoursAfter:value.totalHours,checks:value.checks},cost:{currency:'EGP',total:value.feeEGP,items:value.courses.map(c=>({code:c.code,kind:c.repeated?'repeated':'new',hours:c.hours,ratePerHour:c.repeated?1000:800,amount:c.hours*(c.repeated?1000:800)}))},decision:'pending',settlementStatus:'unpaid',submittedAt:new Date()});
//  await notifyCoordinators({type:NT.EXTRA_HOURS,title:'Extra-hours request',message:`${byAdvisor(req)} submitted an extra-hours request for student ${who(s)}: ${value.requestedHours} hours.`});
//  res.status(201).json({request:presentExtraRequest(request.toObject())});
// }));
// studentAdvisorRouter.post('/requests/:id/withdraw',wrap(async(req,res)=>{
//  if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid request ID'});
//  const stored=await ExtraHoursRecord.findOneAndUpdate(withdrawableExtraFilter({...scope(req),_id:req.params.id}),{$set:{decision:'withdrawn'}},{new:true});
//  if(stored)return res.json({request:presentExtraRequest(stored.toObject())});
//  const request=await AdvisorRequest.findOneAndUpdate({...scope(req),_id:req.params.id,type:'extra-hours',status:'pending'},{$set:{status:'withdrawn'}},{new:true});
//  if(!request)return res.status(409).json({message:'Only pending extra-hours requests can be withdrawn. Approved requests require cancellation or refund.'});
//  res.json({request});
// }));
// const planInput=Joi.object({assignments:Joi.array().items(Joi.object({code:Joi.string().trim().required(),term:Joi.string().hex().length(24).required()})).required()});
// studentAdvisorRouter.post('/plans',wrap(async(req,res)=>{
//  const {value,error}=planInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
//  const ctx=await context(req);let terms;try{terms=groupPlan(value.assignments,ctx.terms,ctx.courses);}catch(e){return res.status(400).json({message:e.message});}
//  res.status(201).json({plan:presentPlan(await GraduationPlan.create({...scope(req),terms,status:'draft'}))});
// }));
// studentAdvisorRouter.patch('/plans/:id',wrap(async(req,res)=>{
//  const {value,error}=planInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
//  const ctx=await context(req);let terms;try{terms=groupPlan(value.assignments,ctx.terms,ctx.courses);}catch(e){return res.status(400).json({message:e.message});}
//  const plan=await GraduationPlan.findOneAndUpdate({...scope(req),_id:req.params.id,status:'draft'},{$set:{terms},$unset:{assignments:1}},{new:true,runValidators:true});
//  if(!plan)return res.status(409).json({message:'Only your own draft may be updated'});res.json({plan:presentPlan(plan)});
// }));
// studentAdvisorRouter.delete('/plans/:id',wrap(async(req,res)=>{
//  const plan=await GraduationPlan.findOneAndDelete({...scope(req),_id:req.params.id,status:'draft'});
//  if(!plan)return res.status(409).json({message:'Only your own draft may be deleted'});res.json({message:'Draft deleted'});
// }));
// studentAdvisorRouter.post('/plans/:id/submit',wrap(async(req,res)=>{
//  const plan=await GraduationPlan.findOne({...scope(req),_id:req.params.id,status:'draft'});
//  if(!plan)return res.status(409).json({message:'Only your own draft may be submitted'});
//  const ctx=await context(req),approved=await AdvisorRequest.find({student:req.student._id,status:{$in:['approved','paid']}}).lean();
//  const extra=await ExtraHoursRecord.find({student:req.student._id,decision:'approved'}).lean();
//  const exits=await ExitExamRequest.find({student:req.student._id,status:'approved'}).lean();
//  const limits=termLimits(req.student,ctx.terms,extra,approved);
//  const approvedExitCodes=new Set(ctx.failed.map(f=>codeKey(f.course.code))).size===1?[...exits.map(r=>r.course?.code),...approved.filter(r=>r.type==='exit-exam').map(r=>r.courseCode)].filter(code=>ctx.failed.some(f=>codeKey(f.course.code)===codeKey(code))).map(codeKey):[];
//  try{validatePlan(flattenPlan(plan),ctx.remaining,ctx.completed,ctx.courses,ctx.terms,limits,approvedExitCodes);}catch(e){return res.status(400).json({message:e.message});}
//  const submitted=await GraduationPlan.findOneAndUpdate({_id:plan._id,status:'draft',updatedAt:plan.updatedAt},{$set:{status:'submitted',submittedAt:new Date()}},{new:true});
//  if(!submitted)return res.status(409).json({message:'Draft changed; reload before submitting'});
//  await notifyCoordinators({type:NT.GRADUATION_PLAN,title:'Graduation plan submitted',message:`${byAdvisor(req)} submitted a graduation plan for student ${who(req.student)}.`});
//  res.json({plan:presentPlan(submitted)});
// }));

// const router = Router();
// router.use('/students/:studentId/sprint2', studentAdvisorRouter);


// function coordinatorOnly(req, res, next) {
//   const role = String(req.user?.role || '').replace(/_/g, '-');
//   if (role !== 'coordinator') {
//     return res.status(403).json({ message: 'Only coordinators can manage advisor membership' });
//   }
//   next();
// }

// router.get('/graduation-plans', protect, coordinatorOnly, async (req,res,next) => {
//   try { res.json({plans: await GraduationPlan.find({status: {$ne: 'draft'}}).sort({submittedAt:-1})}); } catch(e) { next(e); }
// });
// router.get('/requests', protect, coordinatorOnly, async (req,res,next) => {
//   try { res.json({requests: [...(await ExtraHoursRecord.find().lean()).map(presentExtraRequest),...(await MandatoryRemovalRequest.find().lean()).map(r=>({...r,type:'mandatory-removal'})),...await AdvisorRequest.find().sort({createdAt:-1}).lean(),...(await ExitExamRequest.find().lean()).map(r=>({...r,type:'exit-exam'}))]}); } catch(e) { next(e); }
// });

// // GET /students handles the listing, filtering, and our updated search logic
// router.get('/students', protect, advisorOrCoordinatorAccess, getAdvisingStudents);

// router.get('/lookup', protect, coordinatorOnly, lookupAdvisor);
// router.post('/', protect, coordinatorOnly, addAdvisor);
// router.get('/assignments', protect, coordinatorOnly, getAdvisorAssignment);
// router.post('/assignments', protect, coordinatorOnly, assignAdvisor);
// router.patch('/assignments', protect, coordinatorOnly, assignAdvisor);
// router.delete('/', protect, coordinatorOnly, removeAdvisor);

// // Ensure static paths like /search are defined BEFORE parameterized paths like /:id
// router.get('/students/search', protect, coordinatorOnly, searchAdvisingStudents);

// // CRITICAL FIX: Moved /students/:id to the very end of the router stack
// router.get('/students/:id', protect, advisorOrCoordinatorAccess, getStudentDetails);

// export default router;
import {presentExtraRequest,withdrawableExtraFilter} from '../services/requestCompatibility.js';
import { GraduationPlan, AdvisorRequest, ExitExamRequest, ExtraHoursRecord, MandatoryRemovalRequest } from '../models/AdvisorRequest.js';
import { loadRemovalEligibility, checkRemovalReason, removalReasonType } from '../services/mandatoryRemovalPolicy.js';
import { Router } from 'express';
import { getAdvisingStudents, getStudentDetails, lookupAdvisor, addAdvisor, removeAdvisor } from '../controllers/advisorController.js';
import { protect } from '../middleware/authMiddleware.js';
import { advisorOrCoordinatorAccess } from '../middleware/advisorAccess.js';
import { getAdvisorAssignment, assignAdvisor, searchAdvisingStudents } from '../controllers/advisorAssignmentController.js';

import {Registration} from '../models/Registration.js';
import {flattenPlan,presentPlan,groupPlan,termLimits,assessExitExamPlacement} from '../services/graduationPlanService.js';
import Joi from 'joi';
import mongoose from 'mongoose';
import {User} from '../models/User.js';
import {Course} from '../models/Course.js';
import {Term} from '../models/Term.js';
import {nextThreeTerms} from '../services/academicYear.js';
import {StudentCourse} from '../models/StudentCourse.js';
import {CourseOffering} from '../models/CourseOffering.js';
import {userFilter} from '../utils/resolveRef.js';
import {codeKey,extraHoursPolicy,validatePlan} from '../services/advisorPolicy.js';
import {extraHoursFacts,loadExtraHoursFacts} from '../services/extraHoursEligibility.js';
import { notifyCoordinators, COORDINATOR_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';

const studentAdvisorRouter=Router({mergeParams:true});
studentAdvisorRouter.use(protect,async(req,res,next)=>{
 try {
 const advisor=await User.findById(req.user.id||req.user._id);
 if(advisor?.role!=='advisor'||!advisor.isAdvisingAdvisor||advisor.isActive===false) return res.status(403).json({message:'Active advising advisor required'});
 const ref=userFilter(req.params.studentId);
 if(!ref) return res.status(400).json({message:'Invalid student reference'});
 const student=await User.findOne({...ref,assignedAdvisor:advisor._id,role:{$in:['advising_student','advising-student']}}).select('-password -resetOtp -resetOtpExpires').lean();
 if(!student) return res.status(404).json({message:'Assigned advising student not found'});
 student.standardCreditHours ??= 34;
 req.advisorId=advisor._id;req.advisorName=advisor.fullName||advisor.name;req.student=student;next();
 }catch(e){next(e);}
});
const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e);}};
const scope=req=>({student:req.student._id,advisor:req.advisorId});
const who=s=>`${s.fullName||s.name}${s.studentId?` (ID: ${s.studentId})`:''}`;
const byAdvisor=req=>req.advisorName||'An advisor';
async function context(req){
 // The next Winter, Spring and Summer terms, in academic order (not by start date, which can be entered wrongly).
 const nextTerms=nextThreeTerms(await Term.find({season:{$in:['Winter','Spring','Summer']}}).lean());
 const records=await StudentCourse.find({student:req.student._id}).populate('course').lean();
 const courses=await Course.find().lean();
 const registrations=await Registration.find({student:req.student._id}).populate('course').lean();
 // A failed course counts as registered only once the Advisor approved taking it again (as in the student's registered courses).
 req.student.registeredCreditHours=registrations.filter(r=>!r.isFailed||r.advisorApproved).reduce((n,r)=>n+(r.course?.creditHours||0),0);
 // Course history includes failed attempts; explicit course records take precedence.
 const recordPassed=new Set(records.filter(r=>r.status==='passed').map(r=>codeKey(r.course?.code)));
 const recordUnpassed=new Set(records.filter(r=>r.status!=='passed').map(r=>codeKey(r.course?.code)));
 const history=req.student.completedCourses?.length?req.student.completedCourses:req.student.academicHistory?.completedCourses||[];
 const completed=[...history.filter(c=>{const key=codeKey(c.code||c.courseCode);return recordPassed.has(key)||(!recordUnpassed.has(key)&&!['F','FA','FF','FAIL','FAILED','UNATTENDED'].includes(String(c.grade||c.status||'').trim().toUpperCase()));}).map(c=>c.code||c.courseCode),...records.filter(r=>r.status==='passed').map(r=>r.course?.code)].filter(Boolean);
 const passed=new Set(completed.map(codeKey));
 const remainingMap=new Map(((req.student.remainingCourses?.length?req.student.remainingCourses:req.student.academicHistory?.remainingCourses)||[]).map(c=>[codeKey(c.code||c.courseCode),c]));
 for(const r of records.filter(r=>r.status!=='passed'&&r.course))remainingMap.set(codeKey(r.course.code),r.course);
 const remaining=[...remainingMap.values()].filter(c=>!passed.has(codeKey(c.code||c.courseCode)));
 const failedMap=new Map();
 for(const r of records.filter(r=>r.status==='failed'&&r.course&&!passed.has(codeKey(r.course.code))))failedMap.set(codeKey(r.course.code),r.course);
 for(const r of registrations.filter(r=>r.isFailed&&r.course&&!passed.has(codeKey(r.course.code))))failedMap.set(codeKey(r.course.code),r.course);
 for(const c of history.filter(c=>['F','FF','FA','FAIL','FAILED'].includes(String(c.grade||c.status||'').trim().toUpperCase()))) {
  const key=codeKey(c.code||c.courseCode);
  if(key&&!passed.has(key)){
   failedMap.set(key,courses.find(course=>codeKey(course.code)===key)||c);
  }
 }
 const failed=[...failedMap.values()].map(course=>({course}));
 // Courses the student failed before: their extra hours are repeated-course hours (83).
 const repeated=[...new Set([...failed.map(r=>r.course.code),...registrations.filter(r=>r.isFailed).map(r=>r.course?.code),...history.filter(c=>['F','FF','FA','FAIL','FAILED'].includes(String(c.grade||c.status||'').trim().toUpperCase())).map(c=>c.code||c.courseCode)].filter(Boolean).map(codeKey))];
 return {terms:nextTerms,records,courses,remaining,completed,failed,repeated};
}
studentAdvisorRouter.get('/workspace',wrap(async(req,res)=>{
 const ctx=await context(req);
 const requests=await AdvisorRequest.find(scope(req)).sort({createdAt:-1}).lean();
 const requestTerms=await Term.find({_id:{$in:requests.filter(r=>r.type==='extra-hours'&&r.term).map(r=>r.term)}}).lean();
 for(const request of requests.filter(r=>r.type==='extra-hours')){const term=requestTerms.find(t=>String(t._id)===String(request.term));if(term)request.term={season:term.season,academicYear:term.academicYear};}
 const extraRequests=await ExtraHoursRecord.find(scope(req)).lean();
 const removals=await MandatoryRemovalRequest.find(scope(req)).lean();
 const exits=await ExitExamRequest.find(scope(req)).sort({createdAt:-1}).lean();
 const approved=await AdvisorRequest.find({student:req.student._id,status:{$in:['approved','paid']}}).lean();
 const extra=await ExtraHoursRecord.find({student:req.student._id,decision:'approved'}).lean();
 const approvedExits=await ExitExamRequest.find({student:req.student._id,status:'approved'}).lean();
 const limits=termLimits(req.student,ctx.terms,extra,approved);
 const approvedExitCodes=new Set(ctx.failed.map(f=>codeKey(f.course.code))).size===1?[...approvedExits.map(r=>r.course?.code),...approved.filter(r=>r.type==='exit-exam').map(r=>r.courseCode)].filter(code=>ctx.failed.some(f=>codeKey(f.course.code)===codeKey(code))).map(codeKey):[];
 const removalEligibility=await loadRemovalEligibility(req.student,ctx);
 res.json({...ctx,standardAllowance:extraHoursFacts(req.student).standardAllowance,removalEligibility,limits,approvedExitCodes,student:req.student,requests:[...requests,...extraRequests.map(presentExtraRequest),...removals.map(r=>({...r,type:'mandatory-removal',courseCode:r.course?.code})),...exits.map(r=>({...r,type:'exit-exam',courseCode:r.course?.code}))],plans:(await GraduationPlan.find(scope(req)).sort({createdAt:-1}).lean()).map(presentPlan)});
}));
const requestInput=Joi.object({type:Joi.string().valid('mandatory-removal','extra-hours','exit-exam').required(),term:Joi.string().hex().length(24),courseCode:Joi.string().trim(),reason:Joi.string().trim().min(5).max(2000).required(),reasonType:Joi.string().valid('first-makeup','second-makeup','completed-hours','restricted-pair','deferral-157-hours','deferral-restricted-courses'),courses:Joi.array().items(Joi.string().trim()).unique().min(1),requestedHours:Joi.number().positive()});
studentAdvisorRouter.post('/requests',wrap(async(req,res)=>{
 const {value,error}=requestInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
 const ctx=await context(req),s=req.student;
 const reject=message=>res.status(400).json({message});
 // An exit exam is not tied to one term: it is checked against all of the next Winter, Spring and Summer terms (108).
 if(value.type!=='exit-exam'&&!ctx.terms.some(t=>String(t._id)===value.term))return reject('Choose one of the next Winter, Spring or Summer terms');
 const course=ctx.courses.find(c=>codeKey(c.code)===codeKey(value.courseCode));
 if(value.type==='extra-hours'){
 if(!value.courses?.length)return reject('Select courses');
 const selected=value.courses.map(code=>ctx.courses.find(c=>codeKey(c.code)===codeKey(code)));
 if(selected.some(c=>!c)||new Set(selected.map(c=>codeKey(c.code))).size!==selected.length)return reject('Invalid or duplicate course');
 if(selected.some(c=>!ctx.remaining.some(r=>codeKey(r.code||r.courseCode)===codeKey(c.code))))return reject('Only remaining courses may be requested');
 value.courses=selected.map(c=>({code:c.code,hours:c.creditHours,repeated:ctx.repeated.includes(codeKey(c.code))}));
 value.requestedHours=value.courses.reduce((total,course)=>total+course.hours,0);
 const termDoc=ctx.terms.find(t=>String(t._id)===value.term);
 const facts=await loadExtraHoursFacts(s,{term:termDoc,courses:value.courses});
 try{Object.assign(value,extraHoursPolicy(facts,value.courses,value.requestedHours));}catch(e){return reject(e.message);}
 const storedActive=await ExtraHoursRecord.exists({student:s._id,'term.season':termDoc.season,'term.academicYear':{$in:[termDoc.academicYear,termDoc.academicYear.replaceAll('-','/')]},decision:{$in:['pending','approved']},settlementStatus:{$nin:['cancelled','refunded']}});
 if(storedActive)return res.status(409).json({message:'An active extra-hours request already exists for this term'});
 const existing=await AdvisorRequest.exists({student:s._id,type:'extra-hours',term:value.term,status:{$in:['pending','approved','paid','deferred']}});
 if(existing)return res.status(409).json({message:'An active extra-hours request already exists for this term'});
 }else{
 if(!course)return reject('Select a valid course');value.courseCode=course.code;
 if(value.type==='mandatory-removal'){
 const eligibility=await loadRemovalEligibility(s,ctx);
 const invalid=checkRemovalReason(eligibility,course.code,value.term,value.reasonType);
 if(invalid)return reject(invalid);
 const mandatory=eligibility.courses.find(item=>codeKey(item.code)===codeKey(course.code));
 if(await MandatoryRemovalRequest.exists({student:s._id,'course.code':course.code,status:'pending'}))return res.status(409).json({message:'A pending removal request already exists for this course.'});
 const termDoc=ctx.terms.find(t=>String(t._id)===value.term);
 const removal=await MandatoryRemovalRequest.create({...scope(req),term:{academicYear:termDoc.academicYear,season:termDoc.season},course:{code:course.code,name:course.name,creditHours:course.creditHours},courseStatus:mandatory.status,reasonType:removalReasonType(value.reasonType),reason:value.reason,submittedAt:new Date()});
 await notifyCoordinators({type:NT.MANDATORY_REMOVAL,title:'Mandatory course removal request',message:`${byAdvisor(req)} submitted a mandatory-course removal request for student ${who(s)}, course ${course.code}.`});
 return res.status(201).json({request:{...removal.toObject(),type:'mandatory-removal'}});
 }else{
 if(!/\p{L}/u.test(value.reason))return reject('Explain why the failed course cannot be placed in the upcoming terms.');
 const failedCourses=[...new Map(ctx.failed.map(row=>[codeKey(row.course.code),row.course])).values()];
 if(failedCourses.length!==1){
  const names=failedCourses.map(item=>item.code).join(', ');
  return reject(failedCourses.length ? `Exit exam requires exactly one remaining failed course. The student currently has ${failedCourses.length}: ${names}.` : 'Exit exam requires exactly one remaining failed course; none are currently recorded.');
 }
 if(!ctx.remaining.some(c=>codeKey(c.code||c.courseCode)===codeKey(course.code))||codeKey(failedCourses[0].code)!==codeKey(course.code))return reject(`The selected course is not the remaining failed course. Select ${failedCourses[0].code}.`);
 const approved=await ExtraHoursRecord.find({student:s._id,decision:'approved'}).lean();
 const legacy=await AdvisorRequest.find({student:s._id,type:'extra-hours',status:{$in:['approved','paid']}}).lean();
 const offeringYears=[...new Set(ctx.terms.flatMap(term=>[term.academicYear,String(term.academicYear).replaceAll('-','/'),String(term.academicYear).replaceAll('/','-')]))];
 const publishedOfferings=await CourseOffering.find({course:course._id,academicYear:{$in:offeringYears},term:{$in:ctx.terms.map(term=>term.season)},status:'published'}).select('term').lean();
 // Only a published offering in these exact terms makes the failed course repeatable.
 const offeringOverrides=new Map([[codeKey(course.code),publishedOfferings.map(offering=>offering.term)]]);
 let assessment;
 try{assessment=assessExitExamPlacement(course.code,ctx.remaining,ctx.completed,ctx.courses,ctx.terms,termLimits(s,ctx.terms,approved,legacy),{offeringOverrides});
 }catch(e){return reject(e.message);}
 if(!assessment.eligible)return reject(assessment.reason);
 const request=await ExitExamRequest.create({...scope(req),course:{code:course.code,name:course.name,creditHours:course.creditHours},reason:value.reason,placementEvidence:assessment.evidence,submittedAt:new Date()});
 await notifyCoordinators({type:NT.EXIT_EXAM,title:'Exit-exam request',message:`${byAdvisor(req)} submitted an exit-exam request for student ${who(s)}, course ${course.code}.`});
 return res.status(201).json({request:{...request.toObject(),type:'exit-exam',courseCode:course.code}});
 }
 }
 const termDoc=ctx.terms.find(t=>String(t._id)===value.term);
 const request=await ExtraHoursRecord.create({...scope(req),term:{academicYear:termDoc.academicYear,season:termDoc.season},reason:value.reason,courses:value.courses.map(c=>({code:c.code,hours:c.hours,kind:c.repeated?'repeated':'new'})),eligibility:{eligible:true,standardAllowance:value.standardAllowance,graduatingWithinOneYear:value.graduatingWithinOneYear,registeredHours:value.registeredHours,requestedHours:value.requestedHours,totalHoursAfter:value.totalHours,checks:value.checks},cost:{currency:'EGP',total:value.feeEGP,items:value.courses.map(c=>({code:c.code,kind:c.repeated?'repeated':'new',hours:c.hours,ratePerHour:c.repeated?1000:800,amount:c.hours*(c.repeated?1000:800)}))},decision:'pending',settlementStatus:'unpaid',submittedAt:new Date()});
 await notifyCoordinators({type:NT.EXTRA_HOURS,title:'Extra-hours request',message:`${byAdvisor(req)} submitted an extra-hours request for student ${who(s)}: ${value.requestedHours} hours.`});
 res.status(201).json({request:presentExtraRequest(request.toObject())});
}));
studentAdvisorRouter.post('/requests/:id/withdraw',wrap(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid request ID'});
 const stored=await ExtraHoursRecord.findOneAndUpdate(withdrawableExtraFilter({...scope(req),_id:req.params.id}),{$set:{decision:'withdrawn'}},{new:true});
 if(stored)return res.json({request:presentExtraRequest(stored.toObject())});
 const request=await AdvisorRequest.findOneAndUpdate({...scope(req),_id:req.params.id,type:'extra-hours',status:'pending'},{$set:{status:'withdrawn'}},{new:true});
 if(!request)return res.status(409).json({message:'Only pending extra-hours requests can be withdrawn. Approved requests require cancellation or refund.'});
 res.json({request});
}));
const planInput=Joi.object({assignments:Joi.array().items(Joi.object({code:Joi.string().trim().required(),term:Joi.string().hex().length(24).required()})).required()});
studentAdvisorRouter.post('/plans',wrap(async(req,res)=>{
 const {value,error}=planInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
 const ctx=await context(req);let terms;try{terms=groupPlan(value.assignments,ctx.terms,ctx.courses);}catch(e){return res.status(400).json({message:e.message});}
 res.status(201).json({plan:presentPlan(await GraduationPlan.create({...scope(req),terms,status:'draft'}))});
}));
studentAdvisorRouter.patch('/plans/:id',wrap(async(req,res)=>{
 const {value,error}=planInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
 const ctx=await context(req);let terms;try{terms=groupPlan(value.assignments,ctx.terms,ctx.courses);}catch(e){return res.status(400).json({message:e.message});}
 const plan=await GraduationPlan.findOneAndUpdate({...scope(req),_id:req.params.id,status:'draft'},{$set:{terms},$unset:{assignments:1}},{new:true,runValidators:true});
 if(!plan)return res.status(409).json({message:'Only your own draft may be updated'});res.json({plan:presentPlan(plan)});
}));
studentAdvisorRouter.delete('/plans/:id',wrap(async(req,res)=>{
 const plan=await GraduationPlan.findOneAndDelete({...scope(req),_id:req.params.id,status:'draft'});
 if(!plan)return res.status(409).json({message:'Only your own draft may be deleted'});res.json({message:'Draft deleted'});
}));
studentAdvisorRouter.post('/plans/:id/submit',wrap(async(req,res)=>{
 const plan=await GraduationPlan.findOne({...scope(req),_id:req.params.id,status:'draft'});
 if(!plan)return res.status(409).json({message:'Only your own draft may be submitted'});
 const ctx=await context(req),approved=await AdvisorRequest.find({student:req.student._id,status:{$in:['approved','paid']}}).lean();
 const extra=await ExtraHoursRecord.find({student:req.student._id,decision:'approved'}).lean();
 const exits=await ExitExamRequest.find({student:req.student._id,status:'approved'}).lean();
 const limits=termLimits(req.student,ctx.terms,extra,approved);
 const approvedExitCodes=new Set(ctx.failed.map(f=>codeKey(f.course.code))).size===1?[...exits.map(r=>r.course?.code),...approved.filter(r=>r.type==='exit-exam').map(r=>r.courseCode)].filter(code=>ctx.failed.some(f=>codeKey(f.course.code)===codeKey(code))).map(codeKey):[];
 try{validatePlan(flattenPlan(plan),ctx.remaining,ctx.completed,ctx.courses,ctx.terms,limits,approvedExitCodes);}catch(e){return res.status(400).json({message:e.message});}
 const submitted=await GraduationPlan.findOneAndUpdate({_id:plan._id,status:'draft',updatedAt:plan.updatedAt},{$set:{status:'submitted',submittedAt:new Date()}},{new:true});
 if(!submitted)return res.status(409).json({message:'Draft changed; reload before submitting'});
 await notifyCoordinators({type:NT.GRADUATION_PLAN,title:'Graduation plan submitted',message:`${byAdvisor(req)} submitted a graduation plan for student ${who(req.student)}.`});
 res.json({plan:presentPlan(submitted)});
}));

const router = Router();
router.use('/students/:studentId/sprint2', studentAdvisorRouter);


function coordinatorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'coordinator') {
    return res.status(403).json({ message: 'Only coordinators can manage advisor membership' });
  }
  next();
}

router.get('/graduation-plans', protect, coordinatorOnly, async (req,res,next) => {
  try { res.json({plans: await GraduationPlan.find({status: {$ne: 'draft'}}).sort({submittedAt:-1})}); } catch(e) { next(e); }
});
router.get('/requests', protect, coordinatorOnly, async (req,res,next) => {
  try { res.json({requests: [...(await ExtraHoursRecord.find().lean()).map(presentExtraRequest),...(await MandatoryRemovalRequest.find().lean()).map(r=>({...r,type:'mandatory-removal'})),...await AdvisorRequest.find().sort({createdAt:-1}).lean(),...(await ExitExamRequest.find().lean()).map(r=>({...r,type:'exit-exam'}))]}); } catch(e) { next(e); }
});

// GET /students handles the listing, filtering, and our updated search logic
router.get('/students', protect, advisorOrCoordinatorAccess, getAdvisingStudents);

router.get('/lookup', protect, coordinatorOnly, lookupAdvisor);
router.post('/', protect, coordinatorOnly, addAdvisor);
router.get('/assignments', protect, coordinatorOnly, getAdvisorAssignment);
router.post('/assignments', protect, coordinatorOnly, assignAdvisor);
router.patch('/assignments', protect, coordinatorOnly, assignAdvisor);
router.delete('/', protect, coordinatorOnly, removeAdvisor);

// Ensure static paths like /search are defined BEFORE parameterized paths like /:id
router.get('/students/search', protect, coordinatorOnly, searchAdvisingStudents);

// CRITICAL FIX: Moved /students/:id to the very end of the router stack
router.get('/students/:id', protect, advisorOrCoordinatorAccess, getStudentDetails);

export default router;