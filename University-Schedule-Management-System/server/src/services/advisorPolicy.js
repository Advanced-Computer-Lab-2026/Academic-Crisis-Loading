export const codeKey=value=>String(value||'').toUpperCase().replace(/\s/g,'');
export function extraHoursPolicy(student,courses,requestedHours,baseHours){
 if(/probation/i.test(student.academicStanding||'')) throw Error('Probation students cannot receive extra hours');
 const allowance=student.standardCreditHours;
 if(!Number.isFinite(allowance)||!Number.isFinite(baseHours)) throw Error('Student standard allowance and registered hours must be recorded');
 if(!(requestedHours>0)||courses.reduce((n,c)=>n+c.hours,0)!==requestedHours) throw Error('Requested hours must equal the selected course hours');
 const total=baseHours+requestedHours;
 if(total>34||total>allowance+(student.graduatingWithinOneYear===true?34-allowance:3)) throw Error('Requested hours exceed the permitted allowance');
 return {totalHours:total,feeEGP:courses.reduce((n,c)=>n+c.hours*(c.repeated?1000:800),0)};
}
export function validatePlan(assignments,remaining,completed,courses,terms,limits,exitCodes=[]){
 const seen=new Set(),used=new Map(),completedSet=new Set(completed.map(codeKey));
 const placement=new Map(assignments.map(a=>[codeKey(a.code),terms.findIndex(t=>String(t._id)===String(a.term))]));
 for(const a of assignments){
 const key=codeKey(a.code),course=courses.find(c=>codeKey(c.code)===key),index=placement.get(key);
 if(seen.has(key)||!remaining.some(c=>codeKey(c.code||c.courseCode)===key)||!course||index<0) throw Error('Invalid, duplicate or non-remaining course assignment');
 seen.add(key);
 if(!course.offeringSeasons.some(s=>s.toLowerCase()===terms[index].season.toLowerCase())) throw Error(`${course.code} is not offered in that season`);
 if(course.prerequisites.some(p=>!completedSet.has(codeKey(p))&&!(placement.has(codeKey(p))&&placement.get(codeKey(p))<index))) throw Error(`${course.code} prerequisites must be completed in an earlier term`);
 const hours=(used.get(index)||0)+course.creditHours;used.set(index,hours);
 if(!Number.isFinite(limits[index])||hours>limits[index]) throw Error('Term exceeds the standard or separately approved hour limit');
 }
 const missing=remaining.filter(c=>!seen.has(codeKey(c.code||c.courseCode)));
 if(missing.length&&!(missing.length===1&&exitCodes.includes(codeKey(missing[0].code||missing[0].courseCode)))) throw Error('Every remaining course must be assigned, except the single course with an approved exit exam');
}
