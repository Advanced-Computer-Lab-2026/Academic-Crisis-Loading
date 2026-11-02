import {Router} from 'express';
import Joi from 'joi';
import mongoose from 'mongoose';
import {User} from '../models/User.js';
import {Course} from '../models/Course.js';
import {Term} from '../models/Term.js';
import {StudentCourse} from '../models/StudentCourse.js';
import {AdvisorRequest,GraduationPlan} from '../models/AdvisorRequest.js';
import {protect} from '../middleware/authMiddleware.js';
import {userFilter} from '../utils/resolveRef.js';
import {codeKey,extraHoursPolicy,validatePlan} from '../services/advisorPolicy.js';
const router=Router({mergeParams:true});
router.use(protect,async(req,res,next)=>{
 try {
 const advisor=await User.findById(req.user.id||req.user._id);
 if(advisor?.role!=='advisor'||!advisor.isAdvisingAdvisor) return res.status(403).json({message:'Active advising advisor required'});
 const ref=userFilter(req.params.studentId);
 if(!ref) return res.status(400).json({message:'Invalid student reference'});
 const student=await User.findOne({...ref,assignedAdvisor:advisor._id,role:'advising_student'}).select('-password -resetOtp -resetOtpExpires').lean();
 if(!student) return res.status(404).json({message:'Assigned advising student not found'});
 req.advisorId=advisor._id;req.student=student;next();
 }catch(e){next(e);}
});
const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e);}};
const scope=req=>({student:req.student._id,advisor:req.advisorId});
async function context(req){
 const terms=await Term.find({season:{$in:['Winter','Spring','Summer']},termStart:{$gt:new Date()}}).sort({termStart:1}).lean();
 const nextTerms=['Winter','Spring','Summer'].map(s=>terms.find(t=>t.season===s)).filter(Boolean).sort((a,b)=>a.termStart-b.termStart);
 const records=await StudentCourse.find({student:req.student._id}).populate('course').lean();
 const courses=await Course.find().lean();
 const completed=[...((req.student.completedCourses?.length?req.student.completedCourses:req.student.academicHistory?.completedCourses)||[]).map(c=>c.code||c.courseCode),...records.filter(r=>r.status==='passed').map(r=>r.course?.code)].filter(Boolean);
 const passed=new Set(completed.map(codeKey));
 const remainingMap=new Map(((req.student.remainingCourses?.length?req.student.remainingCourses:req.student.academicHistory?.remainingCourses)||[]).map(c=>[codeKey(c.code||c.courseCode),c]));
 for(const r of records.filter(r=>r.status!=='passed'&&r.course))remainingMap.set(codeKey(r.course.code),r.course);
 const remaining=[...remainingMap.values()].filter(c=>!passed.has(codeKey(c.code||c.courseCode)));
 const failed=records.filter(r=>r.status==='failed'&&r.course&&!passed.has(codeKey(r.course.code)));
 return {terms:nextTerms,records,courses,remaining,completed,failed};
}
router.get('/workspace',wrap(async(req,res)=>{
 const ctx=await context(req);
 res.json({...ctx,student:req.student,requests:await AdvisorRequest.find(scope(req)).sort({createdAt:-1}),plans:await GraduationPlan.find(scope(req)).sort({createdAt:-1})});
}));
const requestInput=Joi.object({type:Joi.string().valid('mandatory-removal','extra-hours','exit-exam').required(),term:Joi.string().hex().length(24),courseCode:Joi.string().trim(),reason:Joi.string().trim().min(5).max(2000).required(),reasonType:Joi.string().valid('first-makeup','second-makeup','completed-hours','restricted-pair'),courses:Joi.array().items(Joi.string().trim()).unique().min(1),requestedHours:Joi.number().positive()});
router.post('/requests',wrap(async(req,res)=>{
 const {value,error}=requestInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
 const ctx=await context(req),s=req.student;
 const reject=message=>res.status(400).json({message});
 if(!ctx.terms.some(t=>String(t._id)===value.term))return reject('Choose one of the next Winter, Spring or Summer terms');
 const course=ctx.courses.find(c=>codeKey(c.code)===codeKey(value.courseCode));
 if(value.type==='extra-hours'){
 if(!value.courses?.length)return reject('Select courses');
 const selected=value.courses.map(code=>ctx.courses.find(c=>codeKey(c.code)===codeKey(code)));
 if(selected.some(c=>!c)||new Set(selected.map(c=>codeKey(c.code))).size!==selected.length)return reject('Invalid or duplicate course');
 if(selected.some(c=>!ctx.remaining.some(r=>codeKey(r.code||r.courseCode)===codeKey(c.code))))return reject('Only remaining courses may be requested');
 value.courses=selected.map(c=>({code:c.code,hours:c.creditHours,repeated:ctx.failed.some(r=>codeKey(r.course.code)===codeKey(c.code))}));
 try{Object.assign(value,extraHoursPolicy(s,value.courses,value.requestedHours,s.registeredCreditHours));}catch(e){return reject(e.message);}
 const existing=await AdvisorRequest.exists({student:s._id,type:'extra-hours',term:value.term,status:{$in:['pending','approved','paid','deferred']}});
 if(existing)return res.status(409).json({message:'An active extra-hours request already exists for this term'});
 }else{
 if(!course)return reject('Select a valid course');value.courseCode=course.code;
 if(value.type==='mandatory-removal'){
 const mandatory=ctx.records.find(r=>r.course&&codeKey(r.course.code)===codeKey(course.code)&&r.status!=='passed'&&!r.hasApprovedRemoval);
 if(!mandatory)return reject('Course is not mandatory');
 const failed=ctx.failed.some(r=>codeKey(r.course.code)===codeKey(course.code));
 const valid=(value.reasonType==='first-makeup'&&failed)||(value.reasonType==='second-makeup'&&failed&&new Set(ctx.failed.map(r=>codeKey(r.course.code))).size<=2)||(value.reasonType==='completed-hours'&&(s.completedHours??s.academicHistory?.completedHours)>157)||(value.reasonType==='restricted-pair'&&(s.restrictedCoursePairs||[]).some(pair=>pair.map(codeKey).includes(codeKey(course.code))&&pair.every(code=>(s.currentCourses||[]).some(c=>codeKey(c.code||c.courseCode)===codeKey(code))||codeKey(code)===codeKey(course.code))));
 if(!valid)return reject('Student does not meet the selected removal reason');
 }else{
 if(!ctx.remaining.some(c=>codeKey(c.code||c.courseCode)===codeKey(course.code))||new Set(ctx.failed.map(r=>codeKey(r.course.code))).size!==1||codeKey(ctx.failed[0].course.code)!==codeKey(course.code))return reject('Exit exam requires exactly one remaining course, which must be failed');
 const canPlace=ctx.terms.some(t=>course.offeringSeasons.includes(t.season)&&course.prerequisites.every(p=>ctx.completed.map(codeKey).includes(codeKey(p)))&&Number.isFinite(s.standardCreditHours)&&course.creditHours<=s.standardCreditHours);
 if(canPlace)return reject('Course can be repeated in an upcoming term');
 }
 }
 res.status(201).json({request:await AdvisorRequest.create({...value,...scope(req)})});
}));
router.post('/requests/:id/withdraw',wrap(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid request ID'});
 const request=await AdvisorRequest.findOneAndUpdate({...scope(req),_id:req.params.id,type:'extra-hours',status:'pending'},{$set:{status:'withdrawn'}},{new:true});
 if(!request)return res.status(409).json({message:'Only pending extra-hours requests can be withdrawn. Approved requests require cancellation or refund.'});
 res.json({request});
}));
const planInput=Joi.object({assignments:Joi.array().items(Joi.object({code:Joi.string().trim().required(),term:Joi.string().hex().length(24).required()})).required()});
router.post('/plans',wrap(async(req,res)=>{
 const {value,error}=planInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
 res.status(201).json({plan:await GraduationPlan.create({...scope(req),...value})});
}));
router.patch('/plans/:id',wrap(async(req,res)=>{
 const {value,error}=planInput.validate(req.body);if(error)return res.status(400).json({message:error.message});
 const plan=await GraduationPlan.findOneAndUpdate({...scope(req),_id:req.params.id,status:'draft'},{$set:value},{new:true,runValidators:true});
 if(!plan)return res.status(409).json({message:'Only your own draft may be updated'});res.json({plan});
}));
router.delete('/plans/:id',wrap(async(req,res)=>{
 const plan=await GraduationPlan.findOneAndDelete({...scope(req),_id:req.params.id,status:'draft'});
 if(!plan)return res.status(409).json({message:'Only your own draft may be deleted'});res.json({message:'Draft deleted'});
}));
router.post('/plans/:id/submit',wrap(async(req,res)=>{
 const plan=await GraduationPlan.findOne({...scope(req),_id:req.params.id,status:'draft'});
 if(!plan)return res.status(409).json({message:'Only your own draft may be submitted'});
 const ctx=await context(req),approved=await AdvisorRequest.find({student:req.student._id,status:{$in:['approved','paid']}}).lean();
 const limits=ctx.terms.map(t=>Math.max(req.student.standardCreditHours??0,...approved.filter(r=>r.type==='extra-hours'&&String(r.term)===String(t._id)).map(r=>r.totalHours)));
 try{validatePlan(plan.assignments,ctx.remaining,ctx.completed,ctx.courses,ctx.terms,limits,approved.filter(r=>r.type==='exit-exam'&&ctx.failed.some(f=>codeKey(f.course.code)===codeKey(r.courseCode))).map(r=>codeKey(r.courseCode)));}catch(e){return res.status(400).json({message:e.message});}
 const submitted=await GraduationPlan.findOneAndUpdate({_id:plan._id,status:'draft',updatedAt:plan.updatedAt},{$set:{status:'submitted',submittedAt:new Date()}},{new:true});
 if(!submitted)return res.status(409).json({message:'Draft changed; reload before submitting'});res.json({plan:submitted});
}));
export default router;
