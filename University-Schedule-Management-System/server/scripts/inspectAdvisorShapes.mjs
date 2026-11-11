import {MongoClient} from 'mongodb';
import dotenv from 'dotenv';
import {fileURLToPath} from 'node:url';
dotenv.config({path:fileURLToPath(new URL('../.env',import.meta.url))});
const client=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000,connectTimeoutMS:10000});
const timer=setTimeout(()=>process.exit(2),30000);
function shape(v,k=''){if(v==null)return null;if(Array.isArray(v))return v.slice(0,2).map(x=>shape(x,k));if(typeof v==='object'){if(v._bsontype)return '[id]';if(v instanceof Date)return '[date]';return Object.fromEntries(Object.entries(v).filter(([key])=>!['password','email','name','fullName','reason','decisionNote','responseNote'].includes(key)).map(([key,val])=>[key,shape(val,key)]));}return typeof v==='string'&&!['status','decision','settlementStatus','season','academicYear','code','courseCode','academicStanding','reasonType'].includes(k)?'[string]':v;}
try{await client.connect();const db=client.db();for(const name of ['graduationplans','extrahoursrequests','exitexamrequests','users']){const filter=name==='users'?{role:'advising_student'}:{};console.log(name,JSON.stringify(shape(await db.collection(name).findOne(filter)),null,2));}}finally{clearTimeout(timer);await client.close();}
