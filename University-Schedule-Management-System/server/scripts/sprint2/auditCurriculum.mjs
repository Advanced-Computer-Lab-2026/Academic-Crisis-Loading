// Read-only: compares the courses collection with the official GUC MET/DMET curriculum PDF.
//   node scripts/sprint2/auditCurriculum.mjs
import 'dotenv/config';
import mongoose from 'mongoose';
// code, name, total hours, prerequisites (null = PDF gives none), semester, majors (B = both)
const P = [
 ['CSEN 102','Introduction to Computer Science',6,[],1,'B'],['MATH 103','Maths',8,[],1,'B'],['CHEMp 102','Chemistry',2,[],1,'B'],['CHEMt 102','Chemistry',4,[],1,'B'],['PHYS 101','Physics',5,[],1,'B'],['EDPT 201','Production Technology',3,[],1,'B'],
 ['MATH 203','Mathematics I',8,['MATH 103'],2,'B'],['PHYS 202','Physics II',5,['PHYS 101'],2,'B'],['CSEN 202','Introduction to Computer Programming',6,['CSEN 102'],2,'B'],['ENGD 301','Engineering Drawing & Design',3,[],2,'B'],['ELCT 201','Digital Logic Design',4,[],2,'B'],
 ['MATH 301','Mathematics III',8,['MATH 103','MATH 203'],3,'B'],['PHYSp 301','Physics III (p)',2,[],3,'B'],['PHYSt 301','Physics III (t)',5,['PHYS 101','PHYS 202'],3,'B'],['ELCT 301','Electric Circuits I',6,[],3,'B'],['CSEN 301','Data Structures and Algorithms',6,['CSEN 102','CSEN 202'],3,'B'],
 ['MATH 401','Mathematics IV Probability and Statistics',4,['MATH 103','MATH 203','MATH 301'],4,'B'],['CSEN 403','Concepts of Programming Languages',4,['CSEN 202'],4,'B'],['CSIS 402','Computer Organization and System Programming',4,['ELCT 201'],4,'B'],['CSEN 401','Computer Programming Lab',4,['CSEN 202','CSEN 301'],4,'B'],['ELCT 401','Electric Circuits II',6,['ELCT 301'],4,'B'],['COMM 401','Signal and System Theory',6,['MATH 103'],4,'B'],
 ['MATH 501','Mathematics V (Discrete Math)',4,[],5,'B'],['DMET 501','Introduction to Media Engineering',4,['CSEN 202'],5,'B'],['CSEN 501','Data Base I',6,[],5,'B'],['CSEN 503','Introduction to Communication Networks',4,['CSEN 301'],5,'B'],['CSEN 605','Digital System Design',4,[],5,'B'],['CSEN 502','Theory of Computation',6,['CSEN 202'],5,'CSEN'],['DMET 502','Computer Graphics','6 (PDF sem 5 row says 0)',['CSEN 202','CSEN 301'],'DMET 5 / CSEN 7','B'],
 ['CSEN 601','Computer System Architecture',6,['ELCT 201','CSIS 402'],6,'B'],['CSEN 602','Operating Systems',4,['CSEN 301'],6,'B'],['MNGT 601','Introduction to Management',2,[],6,'B'],['DMET 602','Network and Media lab',4,['CSEN 503'],6,'B'],['CSEN 603','Software Engineering',4,[],6,'CSEN'],['CSEN 604','Data Bases II',4,['CSEN 501'],6,'CSEN'],['DMET 601','Web Technologies and Usability',4,['CSEN 202'],6,'DMET'],['DMET 603','Digital Signal Processing',4,['COMM 401'],6,'DMET'],
 ['CSEN 701','Embedded System Architecture',5,[],7,'B'],['CSEN 703','Analysis and Design of Algorithms',4,[],7,'CSEN'],['CSEN 702','Microprocessors',5,['CSEN 601'],7,'CSEN'],['CSEN 704','Advanced Computer Lab',4,[],7,'CSEN'],['DMET 702','Visualization and Animation',7,['CSEN 202','CSEN 301','DMET 502'],7,'DMET'],['DMET 703','Video and Audio Technology',4,['DMET 603'],7,'DMET'],['DMET 704','Multimedia & Networking',4,['CSEN 503'],7,'DMET'],['DMET 706','Advanced Media Lab',4,[],7,'DMET'],
 ['DMET 901','Computer Vision',4,['DMET 502'],9,'B'],['CSEN 901','Artificial Intelligence',4,['CSEN 301'],9,'CSEN'],['CSEN 903','Advanced Computer Lab',4,[],9,'CSEN'],['DMET 902','Advanced Video Processing',4,['DMET 603','DMET 703'],9,'DMET'],['DMET 904','Advanced Media Lab',4,[],9,'DMET'],
 ['HUMA 1001','Project Management',4,[],10,'B'],['CSEN 1001','Computer and Network Security',4,[],10,'CSEN'],['CSEN 1002','Advanced Computer Lab',4,[],10,'CSEN'],['CSEN 1003','Compiler',4,['CSEN 502'],10,'CSEN'],['DMET 1001','Image Processing',4,['DMET 603'],10,'DMET'],['DMET 1002','Advanced Media Lab',4,[],10,'DMET'],['DMET 1003','Audio and Acoustics',4,['DMET 603','COMM 401'],10,'DMET'],
 ['AS 102','English for Academic Pruposes',2,null,'1-4','B'],['SM 101','Scientific Methods',2,null,'1-4','B'],['CPS 402','Communication and Presentation Skills',2,null,'1-4','B'],['RPW 401','Research Paper Writing',2,null,'1-4','B'],
 ['DE 101','German 1',4,null,'1-4','B'],['DE 202','German 2',4,null,'1-4','B'],['DE 303','German 3',4,null,'1-4','B'],['DE 404','German 4',4,null,'1-4','B']
];
const k = s => String(s).replace(/\s/g, '').toUpperCase();
await mongoose.connect(process.env.MONGODB_URI);
const courses = await mongoose.connection.db.collection('courses').find({}).toArray();
const byCode = new Map(courses.filter(c => c.code.includes(' ') || !courses.some(o => o !== c && k(o.code) === k(c.code))).map(c => [k(c.code), c]));
let issues = 0;
for (const [code, name, total, pre, sem, maj] of P) {
  const c = byCode.get(k(code));
  if (!c) { console.log(`MISSING  ${code} ${name}`); issues++; continue; }
  const out = [];
  if (c.name.trim().toLowerCase() !== name.toLowerCase()) out.push(`name "${c.name}" vs PDF "${name}"`);
  if (Number(c.creditHours) !== Number(String(total).split(' ')[0])) out.push(`hours ${c.creditHours} vs PDF ${total}`);
  if (pre && [...(c.prerequisites || [])].map(k).sort().join() !== pre.map(k).sort().join()) out.push(`prereq [${(c.prerequisites || []).join(', ')}] vs PDF [${pre.join(', ')}]`);
  if (!pre && (c.prerequisites || []).length) out.push(`prereq [${c.prerequisites.join(', ')}] (PDF lists none)`);
  const bySem = c.recommendedSemesterByMajor || {};
  if (typeof sem === 'number' && !(Object.keys(bySem).length ? Object.values(bySem).every(v => v === sem) : c.recommendedSemester === sem)) out.push(`semester ${JSON.stringify(Object.keys(bySem).length ? bySem : c.recommendedSemester)} vs PDF ${sem}`);
  if (typeof sem !== 'number') out.push(`(info) semester ${JSON.stringify(Object.keys(bySem).length ? bySem : c.recommendedSemester)}, PDF ${sem}`);
  const majors = (c.majors || []).join('/');
  if (maj !== 'B' && majors !== maj) out.push(`majors ${majors} vs PDF ${maj}`);
  if (maj === 'B' && !['CSEN/DMET', 'DMET/CSEN'].includes(majors)) out.push(`majors ${majors} vs PDF both`);
  if (out.some(o => !o.startsWith('(info)'))) issues++;
  if (out.length) console.log(`${out.some(o => !o.startsWith('(info)')) ? 'DIFF' : 'info'}  ${code}: ${out.join(' | ')}`);
}
// Lecture / tutorial / lab hours per the PDF (English and German courses give only a total).
const H = {
 'CSEN 102':[2,2,2],'MATH 103':[4,4,0],'CHEMp 102':[0,0,2],'CHEMt 102':[2,2,0],'PHYS 101':[3,2,0],'EDPT 201':[1,2,0],
 'MATH 203':[4,4,0],'PHYS 202':[3,2,0],'CSEN 202':[2,2,2],'ENGD 301':[1,2,0],'ELCT 201':[2,2,0],
 'MATH 301':[4,4,0],'PHYSp 301':[0,0,2],'PHYSt 301':[3,2,0],'ELCT 301':[2,2,2],'CSEN 301':[2,2,2],
 'MATH 401':[2,2,0],'CSEN 403':[2,2,0],'CSIS 402':[2,2,0],'CSEN 401':[2,0,2],'ELCT 401':[2,2,2],'COMM 401':[2,2,2],
 'MATH 501':[2,2,0],'DMET 501':[2,2,0],'CSEN 501':[2,2,2],'CSEN 503':[2,2,0],'CSEN 605':[2,2,0],'CSEN 502':[4,2,0],'DMET 502':[2,2,2],
 'CSEN 601':[2,2,2],'CSEN 602':[2,2,0],'MNGT 601':[2,0,0],'DMET 602':[2,0,2],'CSEN 603':[2,0,2],'CSEN 604':[2,0,2],'DMET 601':[2,0,2],'DMET 603':[2,2,0],
 'CSEN 701':[3,2,0],'CSEN 703':[2,2,0],'CSEN 702':[3,2,0],'CSEN 704':[0,0,4],'DMET 702':[3,2,2],'DMET 703':[2,2,0],'DMET 704':[2,2,0],'DMET 706':[0,0,4],
 'DMET 901':[2,2,0],'CSEN 901':[2,2,0],'CSEN 903':[0,0,4],'DMET 902':[2,2,0],'DMET 904':[0,0,4],
 'HUMA 1001':[2,2,0],'CSEN 1001':[2,2,0],'CSEN 1002':[0,0,4],'CSEN 1003':[2,2,0],'DMET 1001':[2,2,0],'DMET 1002':[0,0,4],'DMET 1003':[2,2,0],
 'SEM 1001':[2,0,0]
};
const hours = await mongoose.connection.db.collection('curriculum_hours').find({}).toArray();
const hByCode = new Map(hours.map(h => [k(h.code), h]));
let hIssues = 0;
for (const [code, [lec, tut, lab]] of Object.entries(H)) {
  const h = hByCode.get(k(code));
  if (!h) { hIssues++; console.log(`HOURS MISSING ${code}`); continue; }
  if (h.lectureHours !== lec || h.tutorialHours !== tut || h.labHours !== lab) { hIssues++; console.log(`HOURS DIFF ${code}: ${h.lectureHours}/${h.tutorialHours}/${h.labHours} vs PDF ${lec}/${tut}/${lab}`); }
}
console.log(`curriculum_hours: ${Object.keys(H).length} checked, ${hIssues} with differences; ${hours.length} rows, extra: ${hours.filter(h => !H[Object.keys(H).find(c => k(c) === k(h.code))]).map(h => h.code).join(', ')}`);
const dups = Object.entries(courses.reduce((m, c) => ((m[k(c.code)] ??= []).push(c.code), m), {})).filter(([, l]) => l.length > 1);
console.log(`duplicate course codes: ${dups.map(([c, l]) => `${c} x${l.length}`).join(', ') || 'none'}`);
const inPdf = new Set(P.map(p => k(p[0])));
const extra = courses.filter(c => !inPdf.has(k(c.code)));
console.log(`\n${P.length} curriculum courses checked, ${issues} with differences.`);
console.log(`Not in the curriculum PDF (${extra.length}): ${extra.map(c => `${c.code}${c.courseType === 'elective' ? ' [elective]' : ''}`).join(', ')}`);
await mongoose.disconnect();
