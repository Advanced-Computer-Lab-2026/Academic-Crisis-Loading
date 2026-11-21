import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { User } from '../src/models/User.js';
import mongoose from 'mongoose';
import { Notification } from '../src/models/Notification.js';
import { matchingOpenSwapRecipients, notifyOpenSwap, swapEvents } from '../src/services/swapService.js';

test('an open swap targets only active compatible normal students with processed matching schedules',async()=>{
 const request={requester:'requester',major:'DMET',semester:5,courseKey:'A|B',desiredGroups:['1']};
 const students=[
  {_id:'requester',role:'normal-student',major:'DMET',currentSemester:5},
  {_id:'eligible',role:'normal-student',major:'DMET',currentSemester:5},
  {_id:'wrong-group',role:'normal-student',major:'DMET',currentSemester:5},
  {_id:'wrong-courses',role:'normal-student',major:'DMET',currentSemester:5},
  {_id:'unprocessed',role:'normal-student',major:'DMET',currentSemester:5},
  {_id:'advising',role:'advising_student',major:'DMET',currentSemester:5},
  {_id:'inactive',role:'normal-student',isActive:false,major:'DMET',currentSemester:5},
  {_id:'other-major',role:'normal-student',major:'CSEN',currentSemester:5}
 ];
 const load=async student=>({ok:student._id!=='unprocessed',courseKey:student._id==='wrong-courses'?'A|C':'A|B',sectionKey:student._id==='wrong-group'?'2':'1'});
 assert.deepEqual(await matchingOpenSwapRecipients(request,{_id:'term'},students,load,async()=>({_id:'term'})),['eligible']);
});

test('a newly opened swap creates a notification only for compatible students',async()=>{
 const request={requester:'requester',major:'DMET',semester:5,courseKey:'A|B',desiredGroups:['1']};
 const users=[{_id:'yes',role:'normal-student',major:'DMET',currentSemester:5},{_id:'no',role:'normal-student',major:'DMET',currentSemester:5}];
 const sent=[];
 mock.method(User,'find',()=>({lean:async()=>users}));
 mock.method(Notification,'create',async value=>sent.push(value));
 try {
  await notifyOpenSwap(request,{_id:'term'},{resolveTerm:async()=>({_id:'term'}),loadSchedule:async student=>({ok:true,courseKey:'A|B',sectionKey:student._id==='yes'?'1':'2'})});
  assert.equal(sent.length,1);assert.equal(sent[0].recipient,'yes');assert.equal(sent[0].type,'schedule-swap');
 } finally { mock.restoreAll(); }
});

test('the requester is notified when their swap opens',async()=>{
 const original=mongoose.connection.db;const sent=[];
 mongoose.connection.db={collection:()=>({findOne:async()=>null})};
 mock.method(User,'find',()=>({lean:async()=>[]}));
 mock.method(Notification,'create',async value=>sent.push(value));
 try {await swapEvents.submitted('requester',{requester:'requester',major:'DMET',semester:5,courseKey:'A',desiredGroups:['1']},{_id:'term'});
  assert.equal(sent.length,1);assert.equal(sent[0].recipient,'requester');assert.match(sent[0].title,/swap is open/i);
 } finally {mock.restoreAll();mongoose.connection.db=original;}
});
