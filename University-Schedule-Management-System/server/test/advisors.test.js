import test, { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { Session } from '../src/models/Session.js';
import { hashToken } from '../src/middleware/auth.js';
import { advisorAccess } from '../src/middleware/advisorAccess.js';

let server;
let baseUrl;
let users;
let sessions;
let previousTestMode;
let previousNodeEnv;
const coordinatorToken = 'a'.repeat(64);
const advisorToken = 'b'.repeat(64);
const administratorToken = 'c'.repeat(64);
const passwordHash = await bcrypt.hash('test-password', 10);

async function request(path, { token, body, method = 'GET' } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}

describe('Requirement 11 advisor API and its authentication dependency', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    previousTestMode = process.env.ADVISOR_TEST_MODE;
    previousNodeEnv = process.env.NODE_ENV;
    delete process.env.ADVISOR_TEST_MODE;
    process.env.NODE_ENV = 'test';
    users = [
      { _id: '1'.repeat(24), name: 'Test Coordinator', email: 'coordinator@guc.edu.eg',
        password: passwordHash, role: 'coordinator', isActive: true },
      { _id: '2'.repeat(24), name: 'Test Advisor Full Name', email: 'advisor@guc.edu.eg',
        password: passwordHash, role: 'advisor', isActive: true, isAdvisingAdvisor: false },
      { _id: '3'.repeat(24), name: 'Test Administrator', email: 'admin@guc.edu.eg',
        password: passwordHash, role: 'administrator', isActive: true },
      { _id: '4'.repeat(24), name: 'Test Student', email: 'student@student.guc.edu.eg',
        password: passwordHash, role: 'normal-student', isActive: true }
    ];
    sessions = [coordinatorToken, advisorToken, administratorToken].map((token, index) => ({
      tokenHash: hashToken(token), user: users[index]._id,
      expiresAt: new Date(Date.now() + 60000)
    }));

    // Exercise real HTTP routes, Joi, bcrypt and middleware with an isolated database double.
    mock.method(User, 'findOne', async filter => users.find(user =>
      user.email === filter.email && (!filter.role || user.role === filter.role)) || null);
    mock.method(User, 'findOneAndUpdate', async (filter, update, options) => {
      assert.equal(options.new, true);
      assert.equal(options.runValidators, true);
      assert.deepEqual(filter.isAdvisingAdvisor, { $ne: true });
      const user = users.find(user => user.email === filter.email
        && user.role === filter.role && user.isAdvisingAdvisor !== true);
      if (!user) return null;
      Object.assign(user, update.$set);
      return user;
    });
    mock.method(User, 'find', () => ({
      sort() { return { lean: async () => users }; }
    }));
    mock.method(User, 'findByIdAndUpdate', async (id, update) => {
      const user = users.find(user => user._id === id);
      if (!user) return null;
      Object.assign(user, update.$set);
      return user;
    });
    mock.method(User, 'create', async value => ({
      ...value, _id: '5'.repeat(24), createdAt: new Date()
    }));
    mock.method(Session, 'create', async value => { sessions.push(value); return value; });
    mock.method(Session, 'findOne', filter => ({
      populate: async () => {
        const session = sessions.find(session => session.tokenHash === filter.tokenHash
          && session.expiresAt > filter.expiresAt.$gt);
        return session ? { ...session, user: users.find(user => user._id === session.user) } : null;
      }
    }));
  });

  afterEach(() => {
    mock.restoreAll();
    if (previousTestMode === undefined) delete process.env.ADVISOR_TEST_MODE;
    else process.env.ADVISOR_TEST_MODE = previousTestMode;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });

  it('allows anonymous lookup, addition, and user listing', async () => {
    const lookup = await request('/api/advisors/lookup?email=advisor@guc.edu.eg');
    assert.equal(lookup.status, 200);
    assert.equal(lookup.body.advisor.name, users[1].name);
    const addition = await request('/api/advisors', {
      method: 'POST', body: { email: users[1].email }
    });
    assert.equal(addition.status, 201);
    assert.equal(addition.body.advisor.isAdvisingAdvisor, true);
    assert.equal(sessions.length, 3);
    assert.equal((await request('/api/advisors', {
      method: 'POST', body: { email: users[1].email }
    })).status, 409);
    assert.equal((await request('/api/users')).status, 200);
  });

  it('allows advisor operations anonymously in production', async () => {
    process.env.ADVISOR_TEST_MODE = 'true';
    process.env.NODE_ENV = 'production';
    assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg')).status, 200);
    assert.equal((await request('/api/advisors', {
      method: 'POST', body: { email: users[1].email }
    })).status, 201);
  });

  it('does not impose a login gate on remote clients', () => {
    process.env.ADVISOR_TEST_MODE = 'true';
    advisorAccess({ socket: { remoteAddress: '192.0.2.1' }, get: () => undefined },
      {}, () => assert.ok(true));
  });

  it('logs an existing Coordinator in and stores only the token hash', async () => {
    const response = await request('/api/auth/login', { method: 'POST', body: {
      email: ' Coordinator@GUC.EDU.EG ', password: 'test-password'
    } });
    assert.equal(response.status, 200);
    assert.match(response.body.token, /^[a-f0-9]{64}$/);
    assert.equal(sessions.at(-1).tokenHash, hashToken(response.body.token));
    assert.equal(response.body.user.role, 'coordinator');
    assert.equal('password' in response.body.user, false);
    const lookup = await request('/api/advisors/lookup?email=advisor@guc.edu.eg', {
      token: response.body.token
    });
    assert.equal(lookup.status, 200);
  });

  it('rejects incorrect credentials and unknown accounts', async () => {
    for (const body of [
      { email: 'coordinator@guc.edu.eg', password: 'wrong' },
      { email: 'missing@guc.edu.eg', password: 'test-password' }
    ]) {
      assert.equal((await request('/api/auth/login', { method: 'POST', body })).status, 401);
    }
  });

  it('rejects inactive users at login without requiring login for advisor operations', async () => {
    users[0].isActive = false;
    assert.equal((await request('/api/auth/login', { method: 'POST', body: {
      email: users[0].email, password: 'test-password'
    } })).status, 401);
    assert.equal((await request('/api/advisors', { method: 'POST',
      body: { email: users[1].email } })).status, 201);
  });

  it('enforces student and staff email domains at login', async () => {
    users[0].email = 'coordinator@student.guc.edu.eg';
    assert.equal((await request('/api/auth/login', { method: 'POST', body: {
      email: users[0].email, password: 'test-password'
    } })).status, 401);
    assert.equal((await request('/api/auth/login', { method: 'POST', body: {
      email: 'coordinator@example.com', password: 'test-password'
    } })).status, 400);
  });

  it('allows anonymous advisor lookup and addition', async () => {
    assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg')).status, 200);
    assert.equal((await request('/api/advisors', { method: 'POST',
      body: { email: users[1].email } })).status, 201);
  });

  it('does not require a valid or unexpired session', async () => {
    sessions[0].expiresAt = new Date(Date.now() - 1000);
    for (const token of [coordinatorToken, 'd'.repeat(64)]) {
      assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg', { token })).status, 200);
    }
  });

  it('does not impose role-based restrictions on advisor operations', async () => {
    for (const token of [advisorToken, administratorToken]) {
      assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg', { token })).status, 200);
      users[1].isAdvisingAdvisor = false;
      assert.equal((await request('/api/advisors', { method: 'POST', token,
        body: { email: users[1].email } })).status, 201);
    }
    users[0].role = 'advisor';
    assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg', {
      token: coordinatorToken
    })).status, 200);
  });

  it('displays the full name without changing membership or exposing credentials', async () => {
    const response = await request('/api/advisors/lookup?email=%20ADVISOR%40GUC.EDU.EG%20', {
      token: coordinatorToken
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.advisor, {
      id: users[1]._id, name: users[1].name, email: users[1].email, isAdvisingAdvisor: false
    });
    assert.equal(users[1].isAdvisingAdvisor, false);
  });

  it('adds an existing advisor without replacing their account or history', async () => {
    users[1].academicHistory = [{ action: 'existing action' }];
    const previous = structuredClone(users[1]);
    const response = await request('/api/advisors', { method: 'POST', token: coordinatorToken,
      body: { email: ' ADVISOR@GUC.EDU.EG ' } });
    assert.equal(response.status, 201);
    assert.equal(response.body.advisor.name, previous.name);
    assert.deepEqual(users[1], { ...previous, isAdvisingAdvisor: true });
    assert.equal('password' in response.body.advisor, false);
    assert.equal(users.length, 4);
  });

  it('handles existing documents without a membership flag', async () => {
    delete users[1].isAdvisingAdvisor;
    assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
      body: { email: users[1].email } })).status, 201);
  });

  it('rejects duplicate additions including simultaneous requests', async () => {
    const responses = await Promise.all([1, 2].map(() => request('/api/advisors', {
      method: 'POST', token: coordinatorToken, body: { email: users[1].email }
    })));
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
    assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
      body: { email: users[1].email } })).status, 409);
  });

  it('rejects malformed, student and non-GUC advisor emails on both endpoints', async () => {
    for (const email of ['invalid', 'student@student.guc.edu.eg', 'advisor@example.com',
      'advisor@guc.edu.eg.example.com']) {
      assert.equal((await request(`/api/advisors/lookup?email=${encodeURIComponent(email)}`, {
        token: coordinatorToken
      })).status, 400);
      assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
        body: { email } })).status, 400);
    }
  });

  it('rejects unknown emails and staff accounts that are not Advisors', async () => {
    for (const email of ['missing@guc.edu.eg', users[0].email, users[2].email]) {
      assert.equal((await request(`/api/advisors/lookup?email=${email}`, {
        token: coordinatorToken
      })).status, 404);
      assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
        body: { email } })).status, 404);
    }
  });

  it('rejects missing email and client-supplied role or membership fields', async () => {
    for (const body of [{}, { email: users[1].email, role: 'coordinator' },
      { email: users[1].email, isAdvisingAdvisor: true }]) {
      assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
        body })).status, 400);
    }
    assert.equal(users[1].isAdvisingAdvisor, false);
  });

  it('allows anonymous account creation and modification', async () => {
    const created = await request('/api/users', { method: 'POST', body: {
      name: 'Fake Coordinator', email: 'fake@guc.edu.eg', password: 'test-password'
    } });
    assert.equal(created.status, 201);
    assert.equal('password' in created.body.user, false);
    const updated = await request(`/api/users/${users[0]._id}`, { method: 'PATCH',
      body: { email: 'changed@guc.edu.eg' } });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.user.role, 'coordinator');
    assert.equal(updated.body.user.isActive, true);
    assert.equal(updated.body.user._id, users[0]._id);
    assert.equal('password' in updated.body.user, false);

    const listed = await request('/api/users');
    assert.equal(listed.status, 200);
    assert.equal(listed.body.users[1].isAdvisingAdvisor, false);
    assert.equal(listed.body.users[0]._id, users[0]._id);
    assert.equal('password' in listed.body.users[0], false);
  });
});


import {extraHoursPolicy,validatePlan} from '../src/services/advisorPolicy.js';
test('extra hours boundaries and fees',()=>{
 const s={academicStanding:'Good Academic Standing',gpa:2,standardAllowance:20,graduatingWithinOneYear:false,registeredHours:20};
 const {totalHours,feeEGP}=extraHoursPolicy(s,[{hours:2,repeated:true},{hours:1,repeated:false}],3);
 assert.deepEqual({totalHours,feeEGP},{totalHours:23,feeEGP:2800});
 assert.throws(()=>extraHoursPolicy(s,[{hours:4}],4));
 assert.throws(()=>extraHoursPolicy({...s,academicStanding:'Probation'},[{hours:1}],1));
 assert.throws(()=>extraHoursPolicy({...s,gpa:3.7},[{hours:1}],1));
 assert.equal(extraHoursPolicy({...s,graduatingWithinOneYear:true},[{hours:14}],14).totalHours,34);
 assert.throws(()=>extraHoursPolicy({...s,graduatingWithinOneYear:true},[{hours:15}],15));
 assert.throws(()=>extraHoursPolicy(s,[{hours:2}],3));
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
import {flattenPlan,groupPlan,presentPlan,termLimits,canRepeatCourse,assessExitExamPlacement} from '../src/services/graduationPlanService.js';
import {GraduationPlan,ExitExamRequest} from '../src/models/AdvisorRequest.js';
const terms=[{_id:'w',season:'Winter',academicYear:'2026-2027'},{_id:'s',season:'Spring',academicYear:'2026-2027'},{_id:'u',season:'Summer',academicYear:'2026-2027'}];
const courses=[{code:'A',creditHours:4,prerequisites:[],offeringSeasons:['Winter']},{code:'B',creditHours:4,prerequisites:['A'],offeringSeasons:['Spring']}];
test('stored terms preserve course metadata and the Advisor editor assignments',()=>{
 const assignments=[{code:'A',term:'w'},{code:'B',term:'s'}];
 const grouped=groupPlan(assignments,terms,courses);
 assert.equal(grouped[0].totalCreditHours,4);assert.equal(grouped[0].courses[0].creditHours,4);
 assert.deepEqual(flattenPlan({terms:grouped}),assignments);
 assert.deepEqual(presentPlan({terms:grouped,status:'draft'}).assignments,assignments);
 assert.throws(()=>groupPlan([...assignments,assignments[0]],terms,courses));
});
test('actual Mongoose schema stores the database terms format and exit requests collection',()=>{
 const id='507f1f77bcf86cd799439011';
 const plan=new GraduationPlan({student:id,advisor:id,terms:[{term:id,season:'Spring',academicYear:'2026-2027',totalCreditHours:4,courses:[{code:'B',creditHours:4}]}]});
 assert.equal(plan.validateSync(),undefined);assert.equal(plan.toObject().terms[0].courses[0].code,'B');
 assert.equal(ExitExamRequest.collection.name,'exitexamrequests');
});
test('exit exam rejects repeatable courses even if prerequisites need an earlier upcoming term',()=>{
 assert.equal(canRepeatCourse('B',courses,[],courses,terms,[34,34,34]),true);
 assert.equal(canRepeatCourse('B',courses,[],courses,terms,[3,34,34]),false);
 assert.equal(canRepeatCourse('B',courses,['A'],courses,terms,[3,4,34]),true);
 assert.throws(()=>canRepeatCourse('B',courses,[],courses,terms,[undefined,34,34]));
 assert.throws(()=>canRepeatCourse('B',courses,[],courses,terms.slice(0,2),[34,34]));
 assert.throws(()=>canRepeatCourse('B',[courses[1]],[],courses,terms,[34,34,34]));
});
test('stored extra-hours decisions increase only the matching term limit and remain capped at 34',()=>{
 const request={decision:'approved',settlementStatus:'paid',term:{academicYear:'2026/2027',season:'Spring'},eligibility:{totalHoursAfter:33}};
 assert.deepEqual(termLimits({standardCreditHours:30},terms,[request]),[30,33,30]);
 assert.deepEqual(termLimits({standardCreditHours:30},terms,[{...request,settlementStatus:'deferred'}]),[30,30,30]);
 assert.deepEqual(termLimits({},terms,[]),[34,34,34]);
});
test('Advisor API reads stored terms and saves drafts using terms, without MongoDB',async()=>{
 const {default:express}=await import('express');const {default:jwt}=await import('jsonwebtoken');
 const {default:router}=await import('../src/routes/advisors.js');
 const {User}=await import('../src/models/User.js');const {Course}=await import('../src/models/Course.js');const {Term}=await import('../src/models/Term.js');const {StudentCourse}=await import('../src/models/StudentCourse.js');const {Registration}=await import('../src/models/Registration.js');const {AdvisorRequest,ExitExamRequest,ExtraHoursRecord,MandatoryRemovalRequest}=await import('../src/models/AdvisorRequest.js');
 const advisor='507f1f77bcf86cd799439011',student='507f1f77bcf86cd799439012',term='507f1f77bcf86cd799439013';
 const saved={_id:'507f1f77bcf86cd799439014',student,advisor,status:'draft',terms:[{term,season:'Winter',academicYear:'2027-2028',totalCreditHours:4,courses:[{code:'A',creditHours:4}]}]};
 const chain=value=>({select(){return this},populate(){return this},sort(){return this},lean:async()=>value});
 const originals=[];function stub(obj,key,value){const old=obj[key];originals.push(()=>obj[key]=old);obj[key]=value;}
 let created;
 stub(User,'findById',async()=>({_id:advisor,role:'advisor',isAdvisingAdvisor:true}));
 stub(User,'findOne',()=>chain({_id:student,role:'advising_student',assignedAdvisor:advisor,completedCourses:[{code:'A',grade:'F'}],remainingCourses:[{code:'A'}]}));
 stub(Term,'find',()=>chain([{_id:term,season:'Winter',academicYear:'2027-2028'}]));
 stub(Course,'find',()=>chain([courses[0]]));stub(StudentCourse,'find',()=>chain([{status:'failed',course:courses[0]}]));stub(Registration,'find',()=>chain([]));stub(ExtraHoursRecord,'find',()=>chain([]));stub(MandatoryRemovalRequest,'find',()=>chain([]));stub(AdvisorRequest,'find',()=>chain([]));stub(ExitExamRequest,'find',()=>chain([]));stub(GraduationPlan,'find',()=>chain([saved]));stub(GraduationPlan,'create',async value=>{created=value;return {...saved,...value};});
 const app=express();app.use(express.json());app.use('/api/advisors',router);app.use((err,req,res,next)=>res.status(500).json({message:err.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const headers={Authorization:`Bearer ${jwt.sign({id:advisor,role:'advisor'},process.env.JWT_SECRET||'supersecretkey123')}`,'Content-Type':'application/json'};
 try{const base=`http://127.0.0.1:${server.address().port}/api/advisors/students/${student}/sprint2`;
 const response=await fetch(base+'/workspace',{headers});assert.equal(response.status,200);const data=await response.json();assert.deepEqual(data.plans[0].assignments,[{code:'A',term}]);assert.equal(data.failed.length,1);assert.equal(data.failed[0].course.code,'A');assert.equal(data.completed.includes('A'),false);assert.equal(data.remaining.some(c=>c.code==='A'),true);assert.equal(data.student.standardCreditHours,34);assert.equal(data.student.registeredCreditHours,0);
 const blockedQueries=[];
 stub(GraduationPlan,'findOneAndUpdate',async query=>{blockedQueries.push(query);return null;});
 stub(GraduationPlan,'findOneAndDelete',async query=>{blockedQueries.push(query);return null;});
 for(const method of ['PATCH','DELETE']){const locked=await fetch(base+'/plans/'+saved._id,{method,headers,...(method==='PATCH'?{body:JSON.stringify({assignments:[{code:'A',term}]})}:{})});assert.equal(locked.status,409);}
 for(const query of blockedQueries){assert.equal(query.status,'draft');assert.equal(String(query.advisor),advisor);assert.equal(String(query.student),student);}
 const result=await fetch(base+'/plans',{method:'POST',headers,body:JSON.stringify({assignments:[{code:'A',term}]})});assert.equal(result.status,201);assert.equal(created.status,'draft');assert.equal((await result.json()).plan.status,'draft');assert.equal(created.assignments,undefined);assert.equal(created.terms[0].courses[0].code,'A');assert.equal(created.terms[0].totalCreditHours,4);
 }finally{await new Promise(resolve=>server.close(resolve));for(const restore of originals.reverse())restore();}
});
import {extraRequestStatus,presentExtraRequest,withdrawableExtraFilter} from '../src/services/requestCompatibility.js';
test('extra-hours compatibility preserves settlement restrictions and fees',()=>{
 for(const status of ['paid','deferred','refunded','cancelled'])assert.equal(extraRequestStatus({decision:'pending',settlementStatus:status}),status);
 for(const decision of ['approved','rejected','withdrawn'])assert.equal(extraRequestStatus({decision,settlementStatus:'unpaid'}),decision);
 const request=presentExtraRequest({decision:'pending',eligibility:{requestedHours:3,totalHoursAfter:33},cost:{total:2400}});
 assert.equal(request.status,'pending');assert.equal(request.requestedHours,3);assert.equal(request.totalHours,33);assert.equal(request.feeEGP,2400);
 const filter=withdrawableExtraFilter({student:'s',advisor:'a',_id:'r'});
 assert.equal(filter.decision,'pending');assert.equal(filter.advisor,'a');assert.deepEqual(filter.settlementStatus.$nin,['paid','deferred','refunded','cancelled']);
});
test('exit exams account for competition from the rest of the graduation plan',()=>{
 const remaining=[{code:'X',creditHours:4,prerequisites:[],offeringSeasons:['Winter']},{code:'Y',creditHours:4,prerequisites:[],offeringSeasons:['Winter']}];
 assert.equal(canRepeatCourse('X',remaining,[],remaining,terms,[4,4,4],{fullPlan:true}),false);
 assert.equal(canRepeatCourse('X',remaining,[],remaining,terms,[8,4,4],{fullPlan:true}),true);
 const dependent={code:'Y',creditHours:4,prerequisites:['X'],offeringSeasons:['Spring']};
 const unavailable={...remaining[0],offeringSeasons:['Fall']};
 assert.equal(canRepeatCourse('X',[unavailable,dependent],[],[unavailable,dependent],terms,[34,34,34],{fullPlan:true}),false);
});


test('exit exam placement detects unavailable seasons and respects missing metadata',()=>{
 const failed={code:'X',creditHours:4,prerequisites:[],offeringSeasons:['Fall']};
 assert.equal(canRepeatCourse('X',[failed],[],[failed],terms,[34,34,34],{fullPlan:true}),false);
 assert.throws(()=>canRepeatCourse('X',[failed],[],[{...failed,offeringSeasons:[]}],terms,[34,34,34],{fullPlan:true}),/data must be complete/);
});

test('exit-exam evidence requires the exit exam to resolve the blocked plan',()=>{
 const x={code:'X',creditHours:4,prerequisites:[],offeringSeasons:['Fall']};
 const y={code:'Y',creditHours:4,prerequisites:[],offeringSeasons:['Spring']};
 const assessment=assessExitExamPlacement('X',[x,y],[],[x,y],terms,[4,4,4]);
 assert.equal(assessment.eligible,true);assert.equal(assessment.evidence.type,'not-offered');
 assert.equal(assessment.evidence.terms.length,3);
 const bothBlocked={...y,offeringSeasons:['Fall']};
 assert.match(assessExitExamPlacement('X',[x,bothBlocked],[],[x,bothBlocked],terms,[4,4,4]).reason,/Other remaining courses/);
 const repeatable={...x,offeringSeasons:['Winter']};
 assert.match(assessExitExamPlacement('X',[repeatable,y],[],[repeatable,y],terms,[4,4,4]).reason,/can be repeated/);
 const onlyWinter={...y,offeringSeasons:['Winter']};
 const competition=assessExitExamPlacement('X',[repeatable,onlyWinter],[],[repeatable,onlyWinter],terms,[4,4,4]);
 assert.equal(competition.eligible,true);assert.equal(competition.evidence.type,'no-valid-placement');
 assert.throws(()=>assessExitExamPlacement('X',[{...x,offeringSeasons:[]}],[],[{...x,offeringSeasons:[]}],terms,[4,4,4]),/data must be complete/);
});
