// import {codeKey} from './advisorPolicy.js';
// export function flattenPlan(plan){
//  // Legacy assignments remain readable, but new writes always use terms.
//  return plan.terms?.length?plan.terms.flatMap(t=>(t.courses||[]).map(c=>({code:c.code,term:t.term}))):(plan.assignments||[]);
// }
// export function presentPlan(plan){const p=plan.toObject?plan.toObject():plan;return {...p,assignments:flattenPlan(p)};}
// export function groupPlan(assignments,terms,courses){
//  const grouped=new Map(),seen=new Set();
//  for(const a of assignments){const key=codeKey(a.code),term=terms.find(t=>String(t._id)===String(a.term)),course=courses.find(c=>codeKey(c.code)===key);
//  if(!course||!term||seen.has(key))throw Error('Invalid or duplicate course or term');seen.add(key);
//  if(!grouped.has(String(a.term)))grouped.set(String(a.term),{term:term._id,season:term.season,academicYear:term.academicYear,totalCreditHours:0,courses:[]});
//  const entry=grouped.get(String(a.term));entry.courses.push({code:course.code,creditHours:course.creditHours});entry.totalCreditHours+=course.creditHours;
//  }
//  return [...grouped.values()];
// }
// export function termLimits(student,terms,approved=[],legacy=[]){
//  return terms.map(t=>{
//  const standard=student.standardCreditHours??34;
//  const totals=approved.filter(r=>r.decision==='approved'&&!['deferred','refunded','cancelled'].includes(r.settlementStatus)&&r.term?.academicYear?.replaceAll('/','-')===t.academicYear.replaceAll('/','-')&&r.term?.season===t.season).map(r=>r.eligibility?.totalHoursAfter);
//  const old=legacy.filter(r=>r.type==='extra-hours'&&['approved','paid'].includes(r.status)&&String(r.term)===String(t._id)).map(r=>r.totalHours);
//  return Math.min(34,Math.max(standard,...[...totals,...old].filter(Number.isFinite)));
//  });
// }
// // Checks the course and its prerequisite closure across the three upcoming terms.
// // Unknown metadata is an error, never evidence supporting exit-exam eligibility.
// export function canRepeatCourse(target,remaining,completed,courses,terms,limits,{fullPlan=false}={}){
//  if(terms.length!==3||terms.some(t=>!['Winter','Spring','Summer'].includes(t.season))||new Set(terms.map(t=>t.season)).size!==3)throw Error('The next Winter, Spring and Summer terms must be configured');
//  if(!Array.isArray(limits)||limits.length!==terms.length||limits.some(n=>!Number.isFinite(n)||n<0))throw Error('Credit-hour limits must be recorded');
//  const passed=new Set(completed.map(codeKey)),needed=new Map(),visiting=new Set(),order=[];
//  function visit(code){const key=codeKey(code);if(passed.has(key)||needed.has(key))return;if(visiting.has(key))throw Error('Cyclic prerequisite data');
//  const c=courses.find(c=>codeKey(c.code)===key);if(!c||!Array.isArray(c.prerequisites)||!c.offeringSeasons?.length||!Number.isFinite(c.creditHours))throw Error('Course offering, hour and prerequisite data must be complete');
//  if(!remaining.some(r=>codeKey(r.code||r.courseCode)===key))throw Error('Prerequisite completion data is incomplete');
//  visiting.add(key);for(const p of c.prerequisites)visit(p);visiting.delete(key);needed.set(key,c);order.push(c);
//  }
//  if(target) visit(target);
//  if(fullPlan)for(const c of remaining)visit(c.code||c.courseCode);
//  const placement=new Map(),used=terms.map(()=>0);let attempts=0;
//  function search(i){if(++attempts>50000)throw Error('Placement search is inconclusive; review the graduation plan');if(i===order.length)return true;const c=order[i];
//  for(let t=0;t<terms.length;t++){if(!c.offeringSeasons.some(s=>s.toLowerCase()===terms[t].season.toLowerCase())||used[t]+c.creditHours>limits[t]||c.prerequisites.some(p=>!passed.has(codeKey(p))&&!(placement.has(codeKey(p))&&placement.get(codeKey(p))<t)))continue;
//  placement.set(codeKey(c.code),t);used[t]+=c.creditHours;if(search(i+1))return true;used[t]-=c.creditHours;placement.delete(codeKey(c.code));
//  }return false;}return search(0);
// }

// // Compare a complete plan with the failed course against one where an exit exam
// // satisfies it. The latter must itself be feasible, including prerequisites.
// export function assessExitExamPlacement(target, remaining, completed, courses, terms, limits) {
//   if (canRepeatCourse(target, remaining, completed, courses, terms, limits, { fullPlan: true })) {
//     return { eligible: false, reason: 'The failed course can be repeated in a valid graduation plan.' };
//   }
//   const withoutTarget = remaining.filter(course => codeKey(course.code || course.courseCode) !== codeKey(target));
//   if (!canRepeatCourse(null, withoutTarget, [...completed, target], courses, terms, limits, { fullPlan: true })) {
//     return { eligible: false, reason: 'Other remaining courses cannot be placed even if the failed course is covered by an exit exam.' };
//   }
//   const course = courses.find(item => codeKey(item.code) === codeKey(target));
//   const offered = terms.some(term => course.offeringSeasons.some(season => season.toLowerCase() === term.season.toLowerCase()));
//   return { eligible: true, evidence: {
//     type: offered ? 'no-valid-placement' : 'not-offered',
//     explanation: offered
//       ? 'No valid graduation plan can place this failed course in the next Winter, Spring and Summer terms under the recorded prerequisites, offerings and credit-hour limits; the other courses can be placed when the exit exam covers it.'
//       : 'This failed course is not offered in any of the next Winter, Spring and Summer terms; the other remaining courses can be placed when the exit exam covers it.',
//     checkedAt: new Date(),
//     terms: terms.map((term, index) => ({ season: term.season, academicYear: term.academicYear, termStart: term.termStart, creditHourLimit: limits[index] }))
//   } };
// }

import {codeKey} from './advisorPolicy.js';
export function flattenPlan(plan){
 // Legacy assignments remain readable, but new writes always use terms.
 return plan.terms?.length?plan.terms.flatMap(t=>(t.courses||[]).map(c=>({code:c.code,term:t.term}))):(plan.assignments||[]);
}
export function presentPlan(plan){const p=plan.toObject?plan.toObject():plan;return {...p,assignments:flattenPlan(p)};}
export function groupPlan(assignments,terms,courses){
 const grouped=new Map(),seen=new Set();
 for(const a of assignments){const key=codeKey(a.code),term=terms.find(t=>String(t._id)===String(a.term)),course=courses.find(c=>codeKey(c.code)===key);
 if(!course||!term||seen.has(key))throw Error('Invalid or duplicate course or term');seen.add(key);
 if(!grouped.has(String(a.term)))grouped.set(String(a.term),{term:term._id,season:term.season,academicYear:term.academicYear,totalCreditHours:0,courses:[]});
 const entry=grouped.get(String(a.term));entry.courses.push({code:course.code,creditHours:course.creditHours});entry.totalCreditHours+=course.creditHours;
 }
 return [...grouped.values()];
}
export function termLimits(student,terms,approved=[],legacy=[]){
 return terms.map(t=>{
 const standard=student.standardCreditHours??34;
 const totals=approved.filter(r=>r.decision==='approved'&&!['deferred','refunded','cancelled'].includes(r.settlementStatus)&&r.term?.academicYear?.replaceAll('/','-')===t.academicYear.replaceAll('/','-')&&r.term?.season===t.season).map(r=>r.eligibility?.totalHoursAfter);
 const old=legacy.filter(r=>r.type==='extra-hours'&&['approved','paid'].includes(r.status)&&String(r.term)===String(t._id)).map(r=>r.totalHours);
 return Math.min(34,Math.max(standard,...[...totals,...old].filter(Number.isFinite)));
 });
}
// Checks the course and its prerequisite closure across the three upcoming terms.
// Unknown metadata is an error, never evidence supporting exit-exam eligibility.
export function canRepeatCourse(target,remaining,completed,courses,terms,limits,{fullPlan=false,offeringOverrides}={}){
 if(terms.length!==3||terms.some(t=>!['Winter','Spring','Summer'].includes(t.season))||new Set(terms.map(t=>t.season)).size!==3)throw Error('The next Winter, Spring and Summer terms must be configured');
 if(!Array.isArray(limits)||limits.length!==terms.length||limits.some(n=>!Number.isFinite(n)||n<0))throw Error('Credit-hour limits must be recorded');
 const passed=new Set(completed.map(codeKey)),needed=new Map(),visiting=new Set(),order=[];
 function visit(code){const key=codeKey(code);if(passed.has(key)||needed.has(key))return;if(visiting.has(key))throw Error('Cyclic prerequisite data');
 const c=courses.find(c=>codeKey(c.code)===key);if(!c||!Array.isArray(c.prerequisites)||!c.offeringSeasons?.length||!Number.isFinite(c.creditHours))throw Error('Course offering, hour and prerequisite data must be complete');
 if(!remaining.some(r=>codeKey(r.code||r.courseCode)===key))throw Error('Prerequisite completion data is incomplete');
 const offeringSeasons=offeringOverrides?.has(key)?offeringOverrides.get(key):c.offeringSeasons;
 visiting.add(key);for(const p of c.prerequisites)visit(p);visiting.delete(key);needed.set(key,{...c,offeringSeasons});order.push(needed.get(key));
 }
 if(target) visit(target);
 if(fullPlan)for(const c of remaining)visit(c.code||c.courseCode);
 const placement=new Map(),used=terms.map(()=>0);let attempts=0;
 function search(i){if(++attempts>50000)throw Error('Placement search is inconclusive; review the graduation plan');if(i===order.length)return true;const c=order[i];
 for(let t=0;t<terms.length;t++){if(!c.offeringSeasons.some(s=>s.toLowerCase()===terms[t].season.toLowerCase())||used[t]+c.creditHours>limits[t]||c.prerequisites.some(p=>!passed.has(codeKey(p))&&!(placement.has(codeKey(p))&&placement.get(codeKey(p))<t)))continue;
 placement.set(codeKey(c.code),t);used[t]+=c.creditHours;if(search(i+1))return true;used[t]-=c.creditHours;placement.delete(codeKey(c.code));
 }return false;}return search(0);
}

// Compare a complete plan with the failed course against one where an exit exam
// satisfies it. The latter must itself be feasible, including prerequisites.
export function assessExitExamPlacement(target, remaining, completed, courses, terms, limits, { offeringOverrides } = {}) {
  if (canRepeatCourse(target, remaining, completed, courses, terms, limits, { fullPlan: true, offeringOverrides })) {
    return { eligible: false, reason: 'The failed course can be repeated in a valid graduation plan.' };
  }
  const withoutTarget = remaining.filter(course => codeKey(course.code || course.courseCode) !== codeKey(target));
  if (!canRepeatCourse(null, withoutTarget, [...completed, target], courses, terms, limits, { fullPlan: true })) {
    return { eligible: false, reason: 'Other remaining courses cannot be placed even if the failed course is covered by an exit exam.' };
  }
  const course = courses.find(item => codeKey(item.code) === codeKey(target));
  const offeringSeasons=offeringOverrides?.has(codeKey(target))?offeringOverrides.get(codeKey(target)):course.offeringSeasons;
  const offered = terms.some(term => offeringSeasons.some(season => season.toLowerCase() === term.season.toLowerCase()));
  return { eligible: true, evidence: {
    type: offered ? 'no-valid-placement' : 'not-offered',
    explanation: offered
      ? 'No valid graduation plan can place this failed course in the next Winter, Spring and Summer terms under the recorded prerequisites, offerings and credit-hour limits; the other courses can be placed when the exit exam covers it.'
      : 'This failed course is not offered in any of the next Winter, Spring and Summer terms; the other remaining courses can be placed when the exit exam covers it.',
    checkedAt: new Date(),
    terms: terms.map((term, index) => ({ season: term.season, academicYear: term.academicYear, termStart: term.termStart, creditHourLimit: limits[index] }))
  } };
}
