import ClearButton from './ClearButton.jsx';
import {useEffect, useMemo, useRef, useState} from 'react';
import StudentDetailsDialog from './StudentDetailsDialog.jsx';
import ScheduleActivityHistory from './ScheduleActivityHistory.jsx';

const WORKFLOW=['Schedule Assigned','Swap Request Open','Swap Completed','Swap Withdrawn','Swap Expired','Not Started','Draft','Ready for Student Review','Change Request Pending','Pending Approval','Awaiting Payment Choice','Deferred to Next Installment','Ready to Process','Processed','Reopened'];
const EMPTY={q:'',studentType:'',assignedAdvisor:'',major:'',currentSemester:'',academicStanding:'',workflowStatus:'',blockingStep:'',accountStatus:''};
const api=async(base,path,token)=>{const r=await fetch(`${base.replace(/\/$/,'')}${path}`,{headers:{Authorization:`Bearer ${token}`}});const d=await r.json();if(!r.ok)throw Error(d.message||'Request failed');return d;};
const uniq=(list,key)=>[...new Set(list.map(s=>s[key]).filter(v=>v!==null&&v!==undefined&&v!==''))].sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true}));
const merge=(fixed,list)=>[...new Set([...fixed,...list])].sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true}));
const cap=v=>String(v).replace(/\b\w/g,c=>c.toUpperCase());

export default function StudentDirectory({base,token}){
 const [filters,setFilters]=useState(EMPTY);const [all,setAll]=useState([]);const [loading,setLoading]=useState(true);const [error,setError]=useState('');
 const [selected,setSelected]=useState(null);const [details,setDetails]=useState(null);const [detailError,setDetailError]=useState('');const cache=useRef(new Map());const selId=useRef(null);const [showMore,setShowMore]=useState(false);
 const [detailLoading,setDetailLoading]=useState(false);const [showDetails,setShowDetails]=useState(false);

 // Load every student once; filtering then happens in the browser, so changing a filter is instant.
 useEffect(()=>{let alive=true;
  const load=first=>api(base,'/api/students',token).then(d=>{if(alive){setAll(d.students||[]);setError('');}}).catch(e=>{if(alive&&first)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});
  load(true);const t=setInterval(()=>load(false),30000);const onFocus=()=>load(false);window.addEventListener('focus',onFocus);
  return()=>{alive=false;clearInterval(t);window.removeEventListener('focus',onFocus);};},[base,token]);

 const students=useMemo(()=>{const q=filters.q.trim().toLowerCase();const eq=(a,b)=>String(a??'').toLowerCase()===String(b).trim().toLowerCase();
  return all.filter(s=>(!q||[s.studentId,s.fullName,s.email].some(v=>String(v??'').toLowerCase().includes(q)))
   &&(!filters.studentType||s.studentType===filters.studentType)
   &&(!filters.assignedAdvisor||s.assignedAdvisor?._id===filters.assignedAdvisor)
   &&(!filters.major||eq(s.major,filters.major))
   &&(!filters.currentSemester||Number(s.currentSemester)===Number(filters.currentSemester))
   &&(!filters.academicStanding||eq(s.academicStanding,filters.academicStanding))
   &&(!filters.workflowStatus||s.workflowStatus===filters.workflowStatus)
   &&(!filters.blockingStep||(filters.blockingStep.toLowerCase()==='none'?!s.blockingStep:s.blockingStep===filters.blockingStep))
   &&(!filters.accountStatus||s.accountStatus===filters.accountStatus));},[all,filters]);

 const options=useMemo(()=>({
  studentType:['normal','advising'],
  assignedAdvisor:[...new Map(all.filter(s=>s.assignedAdvisor?._id).map(s=>[s.assignedAdvisor._id,{value:s.assignedAdvisor._id,label:s.assignedAdvisor.fullName}])).values()].sort((a,b)=>a.label.localeCompare(b.label)),
  major:merge(['CSEN','DMET','Undeclared'],uniq(all,'major')),
  currentSemester:merge([1,2,3,4,5,6,7,8,9,10],uniq(all,'currentSemester')),
  academicStanding:uniq(all,'academicStanding'),
  workflowStatus:[...WORKFLOW,...uniq(all,'workflowStatus').filter(x=>!WORKFLOW.includes(x))],
  blockingStep:['none',...uniq(all,'blockingStep')],
  accountStatus:['active','inactive']}),[all]);
 const primaryDropdowns=[['studentType','Student type'],['major','Major'],['currentSemester','Current semester']];
 const moreDropdowns=[['assignedAdvisor','Assigned advisor'],['academicStanding','Academic standing'],['workflowStatus','Workflow status'],['blockingStep','Blocking step'],['accountStatus','Account status']];
 const moreActive=moreDropdowns.filter(([key])=>filters[key]).length;
 const renderDropdown=([key,label])=><label key={key} className="form-field"><span>{label}</span><select value={filters[key]} onChange={e=>set(key,e.target.value)}><option value="">All</option>{options[key].map(o=>{const v=o.value??o;return <option key={v} value={v}>{o.label??(['studentType','accountStatus'].includes(key)||o==='none'?cap(o):o)}</option>;})}</select></label>;
 const set=(key,value)=>setFilters(f=>({...f,[key]:value}));

 async function choose(student){selId.current=student.id;setSelected(student);setDetailError('');setDetailLoading(true);setDetails(cache.current.get(student.id)||null);try{const full=await api(base,`/api/students/${encodeURIComponent(student.id)}`,token);cache.current.set(student.id,full);if(selId.current===student.id)setDetails(full);}catch(e){if(selId.current===student.id)setDetailError(e.message);}finally{if(selId.current===student.id)setDetailLoading(false);}}
 const d=details||selected;
 const facts=d?[['Student ID',d.studentId],['Student type',cap(d.studentType||'')],['Major',d.major],['Current semester',d.currentSemester],['Academic standing',d.academicStanding],['Workflow status',d.workflowStatus],['Blocking step',d.blockingStep],['Account status',cap(d.accountStatus||'')],['Assigned advisor',d.assignedAdvisor?.fullName],['Last update',d.lastUpdate?new Date(d.lastUpdate).toLocaleString():null]]:[];

 return <section className="advisor-workflow student-directory-page">
  <div className="feature-view-head student-directory-header"><div><div className="breadcrumb">University services <span>›</span> Student directory</div><div className="student-directory-title-row"><h1>Student directory</h1><p className="student-directory-count" role="status" aria-live="polite">{loading?'Loading students…':error?'Students unavailable':`${students.length} student${students.length===1?'':'s'}`}</p></div><p>Search and filter GUC students, then select one to open their details.</p></div></div>
  <section className="student-picker student-directory-filters" style={{marginTop:20}}>
   <label className="student-search"><span aria-hidden="true">⌕</span><input aria-label="Search students" placeholder="Search by student ID, full name or GUC email" value={filters.q} onChange={e=>set('q',e.target.value)}/></label>
   <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr)) auto',gap:12,alignItems:'end'}}>
    {primaryDropdowns.map(renderDropdown)}
    <button type="button" className="quiet-button" aria-expanded={showMore} aria-controls="more-filters-panel" onClick={()=>setShowMore(v=>!v)} style={{margin:0,height:42,padding:'0 16px',whiteSpace:'nowrap',display:'inline-flex',alignItems:'center',gap:8}}>
     <span>{showMore?'Fewer filters':'More filters'}</span>
     {moreActive>0&&<span style={{display:'inline-grid',placeItems:'center',minWidth:18,height:18,padding:'0 5px',borderRadius:9,background:'#294fae',color:'#fff',fontSize:'0.625rem',fontWeight:700}}>{moreActive}</span>}
     <span aria-hidden="true" style={{fontSize:11,transform:showMore?'rotate(180deg)':'none',transition:'transform .15s'}}>▾</span>
    </button>
   </div>
   {showMore&&<div id="more-filters-panel" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:12,marginTop:12,padding:14,border:'1px solid #e5e8ef',borderRadius:10,background:'#fbfcfe'}}>
    {moreDropdowns.map(renderDropdown)}
   </div>}
   <div className="picker-head" style={{marginTop:14}}><ClearButton className="quiet-button" onClear={()=>setFilters(EMPTY)}>Clear</ClearButton></div>
  </section>
  <div className="advisor-workflow-grid student-directory-grid">
   <section className="student-picker student-directory-list-card">{error?<div className="notice error-notice"><span className="notice-icon">!</span><div>{error}</div></div>:students.length?<div className="student-list" style={{alignContent:'start'}}>{students.map(s=><button key={s.id} className={`student-row ${selected?.id===s.id?'selected':''}`} onClick={()=>choose(s)}><span className="student-avatar">{(s.fullName||'?').split(/\s+/).slice(0,2).map(p=>p[0]).join('').toUpperCase()}</span><span className="student-row-info"><b>{s.fullName}</b><small>{s.studentId} · {s.major} · Sem {s.currentSemester}</small></span><span className="assignment-indicator">{s.workflowStatus}</span></button>)}</div>:<div className="workflow-state">{loading?'Loading students…':'No students match these filters.'}</div>}</section>
   <section className="student-detail-panel student-record-panel">{!selected?<div className="detail-placeholder"><span className="placeholder-icon">◎</span><h2>Select a student</h2><p>Student details will appear here.</p></div>:<><div className="detail-title"><div><div className="eyebrow">STUDENT DETAILS</div><h2>{d.fullName}</h2><p>{d.email}</p></div><button type="button" className="student-expand-button" aria-haspopup="dialog" onClick={()=>setShowDetails(true)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>Expand</button></div>{detailError&&<div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{detailError}</div></div>}<div className="student-facts">{facts.map(([k,v])=><div key={k}><span>{k}</span><b>{v===null||v===undefined||v===''?'—':v}</b></div>)}</div>{d.studentType==='advising'&&<ScheduleActivityHistory key={d.studentId} base={base} token={token} studentId={d.studentId} compact/>}</>}</section>
  </div>
  {showDetails&&d&&<StudentDetailsDialog student={d} loading={detailLoading} error={detailError} base={base} token={token} onRetry={()=>choose(selected)} onClose={()=>setShowDetails(false)}/>}
 </section>;
}
