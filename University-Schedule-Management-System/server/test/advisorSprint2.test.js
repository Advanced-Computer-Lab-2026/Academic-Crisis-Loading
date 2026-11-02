import test from 'node:test';
import assert from 'node:assert/strict';
import {extraHoursPolicy,validatePlan} from '../src/services/advisorPolicy.js';
test('extra hours boundaries and fees',()=>{
 const s={standardCreditHours:20};
 assert.deepEqual(extraHoursPolicy(s,[{hours:2,repeated:true},{hours:1,repeated:false}],3,20),{totalHours:23,feeEGP:2800});
 assert.throws(()=>extraHoursPolicy(s,[{hours:4}],4,20));
 assert.throws(()=>extraHoursPolicy({...s,academicStanding:'Probation'},[{hours:1}],1,20));
 assert.equal(extraHoursPolicy({...s,graduatingWithinOneYear:true},[{hours:14}],14,20).totalHours,34);
 assert.throws(()=>extraHoursPolicy({...s,graduatingWithinOneYear:true},[{hours:15}],15,20));
 assert.throws(()=>extraHoursPolicy(s,[{hours:2}],3,20));
});
test('plans enforce coverage, seasons, prerequisites, limits and exit exception',()=>{
 const terms=[{_id:'w',season:'Winter'},{_id:'s',season:'Spring'}];
 const courses=[{code:'A',creditHours:3,offeringSeasons:['Winter'],prerequisites:[]},{code:'B',creditHours:3,offeringSeasons:['Spring'],prerequisites:['A']}];
 const valid=[{code:'A',term:'w'},{code:'B',term:'s'}];
 const check=(a,limits=[3,3],exits=[])=>validatePlan(a,courses,[],courses,terms,limits,exits);
 check(valid);assert.throws(()=>check(valid,[2,3]));assert.throws(()=>check([valid[0]]));
 assert.throws(()=>check([{code:'A',term:'s'},{code:'B',term:'w'}]));
 assert.throws(()=>check([...valid,valid[0]]));check([valid[0]],[3,3],['B']);
 assert.throws(()=>check([],[3,3],['A','B']));
});
