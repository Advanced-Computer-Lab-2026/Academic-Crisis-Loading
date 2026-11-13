import {useEffect, useMemo, useRef, useState} from 'react';
import StudentDetailsDialog from './StudentDetailsDialog.jsx';

async function request(base,path,token,options={}){
 const response=await fetch(`${base.replace(/\/$/,'')}${path}`,{...options,headers:{...(token?{Authorization:`Bearer ${token}`} :{}),...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});
 const type=response.headers.get('content-type')||'';const data=type.includes('application/json')?await response.json():await response.text();
 if(!response.ok)throw Error(data?.message||data?.error||'We could not complete that request. Please try again.');return data;
}

function errorText(error){return error?.message||'Please try again.';}

export default function AdvisorAssignments({base,token}){
 const [students,setStudents]=useState([]);const [listLoading,setListLoading]=useState(true);const [listError,setListError]=useState('');const [search,setSearch]=useState('');
 const [selected,setSelected]=useState(null);const [details,setDetails]=useState(null);const [assignment,setAssignment]=useState(null);const [detailLoading,setDetailLoading]=useState(false);const [detailError,setDetailError]=useState('');
 const [advisorEmail,setAdvisorEmail]=useState('');const [saving,setSaving]=useState(false);const [feedback,setFeedback]=useState(null);const [historyOpen,setHistoryOpen]=useState(false);const selectionVersion=useRef(0);
 const [showDetails,setShowDetails]=useState(false);

 async function loadStudents(){setListLoading(true);setListError('');try{const data=await request(base,'/api/advisors/students',token);const advisingStudents=(data.students||[]).map(student=>({...student,name:student.fullName||student.name,email:student.email||student.studentEmail,studentId:student.studentId,lastUpdate:student.lastUpdate}));setStudents(advisingStudents);}catch(error){setListError(errorText(error));}finally{setListLoading(false);}}
 useEffect(()=>{loadStudents();},[base,token]);

 async function chooseStudent(student){const version=++selectionVersion.current;setSelected(student);setDetails(null);setAssignment(null);setDetailError('');setFeedback(null);setAdvisorEmail('');setHistoryOpen(false);setDetailLoading(true);try{
  const [detailData,assignmentData]=await Promise.all([
   request(base,`/api/students/${encodeURIComponent(student.studentId||student.id)}`,token),
   request(base,`/api/advisors/assignments?studentEmail=${encodeURIComponent(student.email)}`,token)
  ]);if(version!==selectionVersion.current)return;setDetails(detailData.student||detailData);setAssignment(assignmentData.student||assignmentData);
 }catch(error){if(version===selectionVersion.current)setDetailError(errorText(error));}finally{if(version===selectionVersion.current)setDetailLoading(false);}}

 const filtered=useMemo(()=>{const term=search.trim().toLowerCase();if(!term)return students;return students.filter(student=>[student.name,student.email,student.studentId,student.major].some(value=>String(value||'').toLowerCase().includes(term)));},[students,search]);
const studentIdPattern=/^\d{2}-\d{5}$/;
 const personal=details?.personalInfo||details||{};const advising=details?.advisingInfo||details||{};const studentEmail=selected?.email||personal.email;const listAdvisor=selected?.assignedAdvisor?{...selected.assignedAdvisor,name:selected.assignedAdvisor.fullName||selected.assignedAdvisor.name}:null;const currentAdvisor=assignment?(assignment.assignedAdvisor||null):(personal.assignedAdvisor||listAdvisor||null);

 async function saveAssignment(event){event.preventDefault();if(!selected||!advisorEmail.trim())return;setSaving(true);setFeedback(null);try{
  const method=currentAdvisor?'PATCH':'POST';const data=await request(base,'/api/advisors/assignments',token,{method,body:JSON.stringify({studentEmail,advisorEmail:advisorEmail.trim()})});
  const saved=data.student||data;setAssignment(saved);setAdvisorEmail('');setFeedback({ok:true,text:'Assignment saved. Refreshing the student record…'});
  try{
   const [assignmentData,detailData,listData]=await Promise.all([
    request(base,`/api/advisors/assignments?studentEmail=${encodeURIComponent(studentEmail)}`,token),
    request(base,`/api/students/${encodeURIComponent(selected.studentId||selected.id)}`,token),
    request(base,'/api/students?studentType=advising',token)
   ]);
   const persisted=assignmentData.student||assignmentData;setAssignment(persisted);setDetails(detailData.student||detailData);
   setStudents((listData.students||[]).filter(student=>student.studentType==='advising').map(student=>({...student,name:student.fullName||student.name,email:student.email||student.studentEmail})));
   setFeedback({ok:true,text:`${persisted.assignedAdvisor?.name||'Advisor'} is saved as the advisor for ${personal.name||selected.name}.`});
  }catch(refreshError){setFeedback({ok:true,text:`The assignment was saved, but the refreshed student record could not be loaded: ${errorText(refreshError)}`});}
 }catch(error){setFeedback({ok:false,text:errorText(error)});}finally{setSaving(false);}}

 return <section className="advisor-workflow">
  <div className="feature-view-head student-directory-header"><div><div className="breadcrumb">University services <span>›</span> Advisor assignments</div><div className="student-directory-title-row"><h1>Advisor assignments</h1><p className="student-directory-count" role="status" aria-live="polite">{listLoading?'Loading students…':listError?'Students unavailable':`${filtered.length} student${filtered.length===1?'':'s'}`}</p></div><p>Choose an advising student to review their profile and assign or change their advisor.</p></div></div>
  <div className="advisor-workflow-grid student-directory-grid student-assign-grid">
   <section className="student-picker student-assign-list-card"><div className="picker-head"><div><h2>Advising students</h2></div><button className="quiet-button" onClick={loadStudents} disabled={listLoading}>Refresh list</button></div>
    <label className="student-search" style={{display:'inline-flex', gap:'8px', width:'100%'}}>
      <div style={{position:'relative', flex:1, display:'flex', alignItems:'center'}}>
        <span aria-hidden="true" style={{position:'absolute', left:'12px'}}>⌕</span>
        <input aria-label="Search advising students" placeholder="Search by name, email, or student ID" value={search} onChange={event=>setSearch(event.target.value)} style={{paddingLeft:'30px'}}/>
      </div>
    <button type="button" className="quiet-button" onClick={()=>{setSearch('');loadStudents();}} disabled={listLoading}>See all</button>
    </label>
    <p className="muted" style={{marginTop:6,fontSize:'0.6875rem'}}>Search by student ID (XX-XXXXX), name, or email</p>
    {listLoading?<div className="workflow-state">Loading advising students…</div>:listError?<div className="notice error-notice"><span className="notice-icon">!</span><div>{listError}</div></div>:filtered.length?<div className="student-list">{filtered.map(student=><button key={student.id} className={`student-row ${selected?.id===student.id?'selected':''}`} onClick={()=>{if(studentIdPattern.test(student.studentId||'')&&student.studentId.toUpperCase()!==(student.studentId||'').toUpperCase()){setDetailError('Invalid entry: student ID must be in XX-XXXXX format.');return;}chooseStudent(student);}}><span className="student-avatar">{(student.name||'?').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><span className="student-row-info"><b>{student.name||'Student'}</b><small>{student.studentId||student.email}</small></span><span className={`assignment-indicator ${student.assignedAdvisor?'assigned':''}`}>{student.assignedAdvisor?'Assigned':'Unassigned'}</span><small style={{marginLeft:'auto',color:'#8892a4',fontSize:'0.625rem'}}>{student.lastUpdate?new Date(student.lastUpdate).toLocaleString():''}</small></button>)}</div>:<div className="workflow-state">{search?'No students match your search.':'No advising students are available.'}</div>}
   </section>
   <section className="student-detail-panel student-record-panel">{!selected?<div className="detail-placeholder"><span className="placeholder-icon">◎</span><h2>Select a student</h2><p>Student details and advisor assignment will appear here.</p></div>:<>
    <div className="detail-title"><div><div className="eyebrow">STUDENT PROFILE</div><h2>{personal.name||personal.fullName||selected.name}</h2><p>{personal.email||selected.email}</p></div><div className="student-detail-actions"><span className={`status-chip ${currentAdvisor?'':'unavailable'}`}>{currentAdvisor?'Advisor assigned':'No advisor assigned'}</span><button type="button" className="student-expand-button" aria-haspopup="dialog" onClick={()=>setShowDetails(true)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>Expand</button></div></div>
    {detailError?<div className="notice error-notice"><span className="notice-icon">!</span><div>{detailError}</div></div>:!selected?<div className="detail-placeholder"><span className="placeholder-icon">◎</span><h2>Select a student</h2><p>Student details and advisor assignment will appear here.</p></div>:<>
     <div className="student-facts"><div><span>Student ID</span><b>{personal.studentId||selected.studentId||'—'}</b></div><div><span>Major</span><b>{personal.major||selected.major||'—'}</b></div><div><span>Current semester</span><b>{personal.currentSemester||(detailLoading?'…':'—')}</b></div><div><span>Workflow status</span><b>{advising.workflowStatus||selected.workflowStatus||'—'}</b></div><div><span>Last update</span><b>{advising.lastUpdate?new Date(advising.lastUpdate).toLocaleString():selected.lastUpdate?new Date(selected.lastUpdate).toLocaleString():'—'}</b></div></div>
     <section className="assigned-advisor-card"><div className="advisor-card-title"><h3>Assigned advisor</h3>{currentAdvisor&&<span className="assignment-indicator assigned">Current</span>}</div>{currentAdvisor?<div className="advisor-identity"><span className="advisor-avatar">{(currentAdvisor.name||currentAdvisor.fullName||'?').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><div><b>{currentAdvisor.name||currentAdvisor.fullName}</b><a href={`mailto:${currentAdvisor.email}`}>{currentAdvisor.email}</a></div></div>:<p className="muted">No advisor is currently assigned to this student.</p>}</section>
     <section className="assignment-edit"><h3>{currentAdvisor?'Reassign advisor':'Assign an advisor'}</h3><p>{currentAdvisor?'Enter the new advisor’s university email. The student’s assignment history will be retained.':'Enter the university email of an advisor who is already part of the advising system.'}</p><form onSubmit={saveAssignment}><label className="form-field"><span>Advisor email<i className="required-mark">Required</i></span><input type="email" required placeholder="advisor@guc.edu.eg" value={advisorEmail} onChange={event=>setAdvisorEmail(event.target.value)}/></label><button className="action-submit" disabled={saving||detailLoading}>{saving?'Saving assignment…':currentAdvisor?'Reassign advisor':'Assign advisor'}</button></form>{feedback&&<div className={`notice ${feedback.ok?'success-notice':'error-notice'}`} role="status"><span className="notice-icon">{feedback.ok?'✓':'!'}</span><div>{feedback.text}</div></div>}</section>
     {(assignment?.advisorHistory||[]).length>0&&<section className="assignment-history"><button className="history-toggle" onClick={()=>setHistoryOpen(open=>!open)}>{historyOpen?'Hide':'View'} assignment history <span>{historyOpen?'−':'+'}</span></button>{historyOpen&&<ol>{[...assignment.advisorHistory].reverse().map((entry,index)=><li key={`${entry.assignedAt||''}-${index}`}><b>{entry.previousAdvisorName?`Reassigned from ${entry.previousAdvisorName} to ${entry.advisorName||'Advisor'}`:`Assigned to ${entry.advisorName||'Advisor'}`}</b>{entry.previousAdvisorEmail&&<span className="history-previous">Previous advisor: <a href={`mailto:${entry.previousAdvisorEmail}`}>{entry.previousAdvisorEmail}</a></span>}<a href={`mailto:${entry.advisorEmail}`}>{entry.advisorEmail}</a><time>{entry.assignedAt?new Date(entry.assignedAt).toLocaleString():'Date unavailable'}</time></li>)}</ol>}</section>}
    </>}
   </>}</section>
  </div>
  {showDetails&&selected&&<StudentDetailsDialog student={{...selected,...personal,...advising,studentType:'advising',assignedAdvisor:currentAdvisor}} advisorHistory={assignment?.advisorHistory||[]} loading={detailLoading} error={detailError} base={base} token={token} onRetry={()=>chooseStudent(selected)} onClose={()=>setShowDetails(false)}/>}
 </section>;
}
