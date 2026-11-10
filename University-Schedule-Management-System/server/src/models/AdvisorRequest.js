import mongoose from 'mongoose';
const {Schema}=mongoose;
export const AdvisorRequest=mongoose.model('AdvisorRequest',new Schema({student:{type:Schema.Types.ObjectId,ref:'User',required:true},advisor:{type:Schema.Types.ObjectId,ref:'User',required:true},type:{type:String,enum:['mandatory-removal','extra-hours','exit-exam'],required:true},status:{type:String,enum:['pending','approved','rejected','paid','deferred','withdrawn'],default:'pending'},term:{type:Schema.Types.ObjectId,ref:'Term'},courseCode:String,reason:String,reasonType:String,courses:[{code:String,hours:Number,repeated:Boolean}],requestedHours:Number,totalHours:Number,feeEGP:Number},{timestamps:true}));
export const ExitExamRequest=mongoose.model('ExitExamRequest',new Schema({student:{type:Schema.Types.ObjectId,ref:'User',required:true},advisor:{type:Schema.Types.ObjectId,ref:'User',required:true},course:{code:String,creditHours:Number},reason:String,status:{type:String,enum:['pending','approved','rejected'],default:'pending'},submittedAt:Date},{timestamps:true,collection:'exitexamrequests'}));

export { default as GraduationPlan } from './GraduationPlan.js';
export { default as ExtraHoursRequest, default as ExtraHoursRecord } from './ExtraHoursRequest.js';
export { default as MandatoryCourseRemovalRequest, default as MandatoryRemovalRequest } from './MandatoryCourseRemovalRequest.js';
