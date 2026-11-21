import { before, after, beforeEach, afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import router from '../src/routes/notifications.js';
import { User } from '../src/models/User.js';
import { Notification } from '../src/models/Notification.js';

const alice='1'.repeat(24), bob='2'.repeat(24), row='3'.repeat(24);
const token=id=>jwt.sign({id},process.env.JWT_SECRET||'supersecretkey123');
let server, base, records;
async function call(url, {id, method='GET', body}={}) {
 const response=await fetch(base+url,{method,headers:{...(id?{Authorization:'Bearer '+token(id)}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 return {status:response.status, body:await response.json(), cache:response.headers.get('cache-control')};
}
describe('Notification account isolation',()=>{
 before(async()=>{const app=express();app.use(express.json());app.use('/api/notifications',router);server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base=`http://127.0.0.1:${server.address().port}/api/notifications`;});
 after(()=>new Promise(r=>server.close(r)));
 beforeEach(()=>{
  records=[{_id:row,recipient:bob,type:'refund',title:'Refund',message:'Private',isRead:false}];
  mock.method(User,'findById',id=>({select(){return this},lean:async()=>[alice,bob].includes(id)?{_id:id,isActive:true}:null}));
  mock.method(Notification,'find',filter=>({sort:async()=>records.filter(r=>String(r.recipient)===String(filter.recipient))}));
  mock.method(Notification,'countDocuments',async filter=>records.filter(r=>String(r.recipient)===String(filter.recipient)&&!r.isRead).length);
  mock.method(Notification,'findOneAndUpdate',async(filter,update)=>{const found=records.find(r=>r._id===filter._id&&String(r.recipient)===String(filter.recipient));if(found)Object.assign(found,update.$set);return found||null;});
  mock.method(Notification,'updateMany',async(filter,update)=>{let count=0;for(const r of records)if(String(r.recipient)===String(filter.recipient)&&!r.isRead){Object.assign(r,update.$set);count++}return {modifiedCount:count}});
 });
 afterEach(()=>mock.restoreAll());
 it('requires a valid active account',async()=>{assert.equal((await call('')).status,401);assert.equal((await call('',{id:'4'.repeat(24)})).status,401)});
 it('cannot read or mark another user’s notifications by supplying their ID',async()=>{
  const list=await call('?userId='+bob,{id:alice});assert.equal(list.status,200);assert.equal(list.cache,'no-store');assert.deepEqual(list.body.notifications,[]);
  assert.equal((await call('/'+row+'/read',{id:alice,method:'PATCH',body:{userId:bob}})).status,404);
  assert.equal((await call('/read-all',{id:alice,method:'PATCH',body:{userId:bob}})).body.updated,0);assert.equal(records[0].isRead,false);
  assert.equal((await call('',{id:bob})).body.notifications.length,1);
  assert.equal((await call('/'+row+'/read',{id:bob,method:'PATCH'})).status,200);assert.equal(records[0].isRead,true);
 });
});
