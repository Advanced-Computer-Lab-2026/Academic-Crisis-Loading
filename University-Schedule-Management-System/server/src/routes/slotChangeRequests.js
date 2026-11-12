import mongoose from 'mongoose';
import {Router} from 'express';
import Joi from 'joi';
import {protect} from '../middleware/authMiddleware.js';
import {User} from '../models/User.js';
import {Registration} from '../models/Registration.js';
import {CourseOffering} from '../models/CourseOffering.js';
import {notifyUser} from '../services/notificationService.js';
const {Schema}=mongoose;
const SlotChange=mongoose.model('SlotChange',new Schema({student:{type:Schema.Types.ObjectId,required:true},registration:{type:Schema.Types.ObjectId,required:true},course:{type:Schema.Types.ObjectId,required:true},courseOffering:{type:Schema.Types.ObjectId,required:true},activityType:String,fromGroupNumber:Number,toGroupNumber:Number,reason:String,status:{type:String,enum:['pending','withdrawn','approved','rejected'],default:'pending'},responseNote:String,reviewedBy:Schema.Types.ObjectId,submittedAt:Date,reviewedAt:Date},{timestamps:true,collection:'advisingslotchangerequests'}));
const router=Router();
router.use(protect,async(req,res,next)=>{try{req.student=await User.findOne({_id:req.user.id||req.user._id,role:'advising_student',isActive:{$ne:false}});if(!req.student)return res.status(403).json({message:'Advising student account required'});next();}catch(e){next(e);}});
const slotsOf=(offering,type,group)=>(offering?.slots||[]).filter(x=>x.type===type&&Number(x.groupNumber)===Number(group)).map(x=>({id:String(x._id),day:x.day,startTime:x.startTime,endTime:x.endTime,room:x.room}));
// My requests, with readable course, term and slot details for the page.
router.get('/',async(req,res,next)=>{try{
 const requests=await SlotChange.find({student:req.student._id}).sort({createdAt:-1});
 const offerings=await CourseOffering.find({_id:{$in:requests.map(r=>r.courseOffering)}});
 const byId=new Map(offerings.map(o=>[String(o._id),o]));
 res.json({requests:requests.map(r=>{const o=byId.get(String(r.courseOffering));return {...r.toObject(),courseCode:o?.courseCode||null,courseName:o?.courseName||null,term:o?.term||null,academicYear:o?.academicYear||null,from:{groupNumber:r.fromGroupNumber,slots:slotsOf(o,r.activityType,r.fromGroupNumber)},to:{groupNumber:r.toGroupNumber,slots:slotsOf(o,r.activityType,r.toGroupNumber)}};})});
 }catch(e){next(e);}});
// Slots this student can ask to move to: for every registered course with a published offering,
// each lecture / tutorial / lab group other than the one they are in.
router.get('/eligible',async(req,res,next)=>{try{
 const registrations=await Registration.find({student:req.student._id});
 const offerings=await CourseOffering.find({course:{$in:registrations.map(r=>r.course)},status:'published'});
 const pending=await SlotChange.find({student:req.student._id,status:'pending'});
 const courses=[];
 for(const offering of offerings){
  const registration=registrations.find(r=>String(r.course)===String(offering.course));
  if(!registration)continue;
  const activities=[];
  for(const type of ['lecture','tutorial','lab']){
   const mine=registration[`${type}Group`];
   const all=offering.slots.filter(x=>x.type===type);
   if(mine==null||!all.length)continue;
   const groups=[...new Set(all.map(x=>x.groupNumber))].sort((a,b)=>a-b);
   const options=groups.filter(g=>Number(g)!==Number(mine)).map(g=>{
    const slots=all.filter(x=>x.groupNumber===g);
    const remaining=Math.min(...slots.map(x=>x.maxCapacity-(x.assignedCount||0)));
    return {groupNumber:g,slotId:String(slots[0]._id),slots:slotsOf(offering,type,g),remaining,full:remaining<=0};
   });
   const pend=pending.find(x=>String(x.courseOffering)===String(offering._id)&&x.activityType===type);
   activities.push({type,currentGroup:mine,currentSlots:slotsOf(offering,type,mine),options,pendingRequestId:pend?String(pend._id):null});
  }
  if(activities.length)courses.push({offeringId:String(offering._id),courseCode:offering.courseCode,courseName:offering.courseName,term:offering.term,academicYear:offering.academicYear,activities});
 }
 res.json({courses});
 }catch(e){next(e);}});
router.post('/',async(req,res,next)=>{try{
 const {value,error}=Joi.object({offering:Joi.string().hex().length(24).required(),slot:Joi.string().hex().length(24).required(),reason:Joi.string().trim().min(5).max(2000).required()}).validate(req.body);
 if(error)return res.status(400).json({message:error.message});
 const advisor=req.student.assignedAdvisor;if(!advisor)return res.status(409).json({message:'No advisor assigned'});
 const offering=await CourseOffering.findOne({_id:value.offering,status:'published'});
 const slot=offering?.slots.id(value.slot);
 if(!slot)return res.status(400).json({message:'Published destination slot required'});
 const registration=await Registration.findOne({student:req.student._id,course:offering.course});
 if(!registration)return res.status(400).json({message:'Course is not registered'});
 if(registration[`${slot.type}Group`]===slot.groupNumber)return res.status(400).json({message:'Already assigned to this group'});
 const request=await SlotChange.create({student:req.student._id,registration:registration._id,course:offering.course,courseOffering:offering._id,activityType:slot.type,fromGroupNumber:registration[`${slot.type}Group`],toGroupNumber:slot.groupNumber,reason:value.reason,submittedAt:new Date()});
 await notifyUser(advisor,{type:'slot-change-submitted',title:'Slot-change request submitted',message:`${req.student.name} (${req.student.studentId}) requested a slot change for ${offering.courseCode}.`});
 res.status(201).json({request});
 }catch(e){next(e);}});
router.post('/:id/withdraw',async(req,res,next)=>{try{
 if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid request ID'});
 const request=await SlotChange.findOneAndUpdate({_id:req.params.id,student:req.student._id,status:'pending'},{$set:{status:'withdrawn'}},{new:true});
 if(!request)return res.status(409).json({message:'Only a pending request can be withdrawn'});
 if(req.student.assignedAdvisor)await notifyUser(req.student.assignedAdvisor,{type:'slot-change-withdrawn',title:'Slot-change request withdrawn',message:`${req.student.name} (${req.student.studentId}) withdrew slot-change request ${request._id}.`});
 res.json({request});
 }catch(e){next(e);}});
export default router;