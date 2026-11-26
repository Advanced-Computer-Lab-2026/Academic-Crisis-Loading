import { DetailHead, DetailSection, Directory, FieldError, Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import SearchBar from './SearchBar.jsx';
import {useCallback, useEffect, useId, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import StudentDetailsDialog from './StudentDetailsDialog.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advisor-assignments.css';

async function request(base,path,token,options={}){
 const response=await fetch(`${base.replace(/\/$/,'')}${path}`,{...options,headers:{...(token?{Authorization:`Bearer ${token}`} :{}),...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});
 const type=response.headers.get('content-type')||'';const data=type.includes('application/json')?await response.json():await response.text();
 if(!response.ok)throw Error(data?.message||data?.error||'We could not complete that request. Please try again.');return data;
}

function errorText(error){return error?.message||'Please try again.';}
function assignmentErrorText(error){
 const message=errorText(error);
 return /advisorEmail|advisor not found|add the advisor to the advising system|advisor account must have a full name/i.test(message)?'Invalid advisor':message;
}

export default function AdvisorAssignments({base,token,embedded=false,onCountChange,membershipRevision=0}){
 const enhanced=useEnhanced();const [attempts,setAttempts]=useState(0);
 const [students,setStudents]=useState([]);const [listLoading,setListLoading]=useState(true);const [listError,setListError]=useState('');const [search,setSearch]=useState('');
 const [selected,setSelected]=useState(null);const [details,setDetails]=useState(null);const [assignment,setAssignment]=useState(null);const [detailLoading,setDetailLoading]=useState(false);const [detailError,setDetailError]=useState('');
 const [advisorEmail,setAdvisorEmail]=useState('');const [saving,setSaving]=useState(false);const [feedback,setFeedback]=useState(null);const [historyOpen,setHistoryOpen]=useState(false);const selectionVersion=useRef(0);
 const [showDetails,setShowDetails]=useState(false);
 const [studentDetailsOpen,setStudentDetailsOpen]=useState(false);
 const [confirmation,setConfirmation]=useState(null);
 const [refreshWarning,setRefreshWarning]=useState('');
 const studentDetailsId=useId();
 const assignmentHistoryId=useId();
 const savingRef=useRef(false);
 const dismissSuccess=useCallback(()=>setFeedback(current=>current?.ok?null:current),[]);

 async function loadStudents(){setListLoading(true);setListError('');try{const data=await request(base,'/api/advisors/students',token);const advisingStudents=(data.students||[]).map(student=>({...student,name:student.fullName||student.name,email:student.email||student.studentEmail,studentId:student.studentId,lastUpdate:student.lastUpdate}));setStudents(advisingStudents);}catch(error){setListError(errorText(error));}finally{setListLoading(false);}}
 useEffect(()=>{loadStudents();},[base,token,membershipRevision]);

 // Refresh membership-related changes while preserving the selected student and draft email.
 useEffect(()=>{
  if(!membershipRevision||!selected)return;
  let cancelled=false;
  const version=selectionVersion.current;
  setDetailLoading(true);setDetailError('');
  Promise.all([
   request(base,`/api/students/${encodeURIComponent(selected.studentId||selected.id)}`,token),
   request(base,`/api/advisors/assignments?studentEmail=${encodeURIComponent(selected.email)}`,token)
  ]).then(([detailData,assignmentData])=>{
   if(cancelled||version!==selectionVersion.current)return;
   setDetails(detailData.student||detailData);setAssignment(assignmentData.student||assignmentData);
  }).catch(error=>{if(!cancelled&&version===selectionVersion.current)setDetailError(errorText(error));})
   .finally(()=>{if(!cancelled&&version===selectionVersion.current)setDetailLoading(false);});
  return()=>{cancelled=true;};
 },[base,token,membershipRevision]);

 function clearSelectedStudent(){selectionVersion.current++;setSelected(null);setDetails(null);setAssignment(null);setDetailError('');setFeedback(null);setAdvisorEmail('');setHistoryOpen(false);setStudentDetailsOpen(false);setShowDetails(false);setConfirmation(null);setRefreshWarning('');setDetailLoading(false);}
 async function chooseStudent(student){const version=++selectionVersion.current;setSelected(student);setDetails(null);setAssignment(null);setDetailError('');setFeedback(null);setAdvisorEmail('');setHistoryOpen(false);setStudentDetailsOpen(false);setConfirmation(null);setRefreshWarning('');setDetailLoading(true);try{
  const [detailData,assignmentData]=await Promise.all([
   request(base,`/api/students/${encodeURIComponent(student.studentId||student.id)}`,token),
   request(base,`/api/advisors/assignments?studentEmail=${encodeURIComponent(student.email)}`,token)
  ]);if(version!==selectionVersion.current)return;setDetails(detailData.student||detailData);setAssignment(assignmentData.student||assignmentData);
 }catch(error){if(version===selectionVersion.current)setDetailError(errorText(error));}finally{if(version===selectionVersion.current)setDetailLoading(false);}}

 const filtered=useMemo(()=>{const term=search.trim().toLowerCase();if(!term)return students;return students.filter(student=>[student.name,student.email,student.studentId,student.major].some(value=>String(value||'').toLowerCase().includes(term)));},[students,search]);
 const studentCount=listLoading?'Loading students…':listError?'Students unavailable':`${filtered.length} student${filtered.length===1?'':'s'}`;
 useEffect(()=>{onCountChange?.(studentCount);},[studentCount,onCountChange]);
const studentIdPattern=/^\d{2}-\d{5}$/;
 const personal=details?.personalInfo||details||{};const advising=details?.advisingInfo||details||{};const studentEmail=selected?.email||personal.email;const listAdvisor=selected?.assignedAdvisor?{...selected.assignedAdvisor,name:selected.assignedAdvisor.fullName||selected.assignedAdvisor.name}:null;const currentAdvisor=assignment?(assignment.assignedAdvisor||null):(personal.assignedAdvisor||listAdvisor||null);

 function confirmAssignment(event){
  event.preventDefault();
  if(!selected||savingRef.current||detailLoading)return;
  const email=advisorEmail.trim();
  if(!email){setFeedback({ok:false,field:true,text:'This field is required'});setAttempts(count=>count+1);return;}
  if(!/^[^\s@]+@guc\.edu\.eg$/i.test(email)){setFeedback({ok:false,field:true,text:'Invalid advisor'});setAttempts(count=>count+1);return;}
  setFeedback(null);
  setConfirmation({method:currentAdvisor?'PATCH':'POST',studentEmail,advisorEmail:email,studentName:personal.name||personal.fullName||selected.name,studentId:selected.studentId||selected.id,version:selectionVersion.current});
 }

 async function saveAssignment(target){
  if(!target||savingRef.current||target.version!==selectionVersion.current)return;
  savingRef.current=true;setSaving(true);setFeedback(null);setRefreshWarning('');
  try{
  const data=await request(base,'/api/advisors/assignments',token,{method:target.method,body:JSON.stringify({studentEmail:target.studentEmail,advisorEmail:target.advisorEmail})});
  if(target.version!==selectionVersion.current)return;
  const saved=data.student||data;setAssignment(saved);setAdvisorEmail('');
  setFeedback({ok:true,text:`${saved.assignedAdvisor?.fullName||saved.assignedAdvisor?.name||'Advisor'} has been ${target.method==='PATCH'?'reassigned':'assigned'} to ${target.studentName}.`});
  try{
   const [assignmentData,detailData,listData]=await Promise.all([
    request(base,`/api/advisors/assignments?studentEmail=${encodeURIComponent(target.studentEmail)}`,token),
    request(base,`/api/students/${encodeURIComponent(target.studentId)}`,token),
    request(base,'/api/students?studentType=advising',token)
   ]);
   if(target.version!==selectionVersion.current)return;
   const persisted=assignmentData.student||assignmentData;setAssignment(persisted);setDetails(detailData.student||detailData);
   setStudents((listData.students||[]).filter(student=>student.studentType==='advising').map(student=>({...student,name:student.fullName||student.name,email:student.email||student.studentEmail})));
  }catch(refreshError){if(target.version===selectionVersion.current)setRefreshWarning(`The assignment was saved, but the student record could not be refreshed. ${errorText(refreshError)}`);}
 }catch(error){if(target.version===selectionVersion.current)setFeedback({ok:false,text:assignmentErrorText(error)});}finally{savingRef.current=false;setSaving(false);}}

 const successToast=feedback?.ok?<LoginSuccessToast key={feedback.text} message={feedback.text} onDismiss={dismissSuccess} dismissLabel="Dismiss advisor assignment notification"/>:null;
 const confirmDialog=confirmation&&<AccountStatusConfirmation message={confirmation.method==='PATCH'?'Are you sure you want to reassign this advisor?':'Are you sure you want to assign this advisor?'} dismissLabel="Close advisor assignment confirmation"
   onCancel={()=>setConfirmation(null)} onConfirm={()=>{const target=confirmation;setConfirmation(null);saveAssignment(target);}}/>;
 const detailsDialog=showDetails&&selected&&<StudentDetailsDialog student={{...selected,...personal,...advising,studentType:'advising',assignedAdvisor:currentAdvisor}} advisorHistory={assignment?.advisorHistory||[]} loading={detailLoading} error={detailError} base={base} token={token} onRetry={()=>chooseStudent(selected)} onClose={()=>setShowDetails(false)}/>;

 if(enhanced)return <section className="eh-page advisor-assignments-page">
  {successToast&&createPortal(successToast,document.body)}{confirmDialog}
  <SearchBar value={search} onChange={setSearch} ariaLabel="Search advising students" placeholder="Search by name, email, or student ID"/>
  <Directory label="Advising students" head={studentCount} loading={listLoading} loadingLabel="Loading advising students…" error={listError} onRetry={loadStudents} empty="No students match your search."
   actions={<button type="button" className="secondary-button" onClick={loadStudents} disabled={listLoading||saving}>Refresh list</button>}
   columns={['Student','Student ID','Major','Assigned advisor']} template="minmax(230px, 1.4fr) minmax(120px, .7fr) minmax(100px, .6fr) minmax(190px, 1fr)"
   rows={filtered.map(student=>({id:student.id,student,disabled:saving,name:student.name||'Student',sub:student.studentId||student.email,cells:[student.studentId||student.email,student.major||'—'],badge:[student.assignedAdvisor?.fullName||student.assignedAdvisor?.name||'Unassigned',student.assignedAdvisor?'green':'amber']}))}
   selectedId={selected?.id} onSelect={row=>chooseStudent(row.student)} onDeselect={clearSelectedStudent} detailLabel="Advisor assignment"
   detail={selected&&<>
    <DetailHead name={personal.name||personal.fullName||selected.name} kicker="ADVISOR ASSIGNMENT" sub={personal.email||selected.email} onClose={clearSelectedStudent} actions={<button type="button" className="secondary-button" aria-haspopup="dialog" onClick={()=>setShowDetails(true)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>Expand</button>}/>
    <div className="admin-directory-content" aria-busy={detailLoading}>
     {detailError?<p role="alert">{detailError}</p>:<>
      <DetailSection title="Student information" fields={[['Student ID',personal.studentId||selected.studentId||'—'],['Major',personal.major||selected.major||'—'],['Current semester',personal.currentSemester||(detailLoading?'…':'—')],['Workflow status',advising.workflowStatus||selected.workflowStatus||'—'],['Last update',advising.lastUpdate?new Date(advising.lastUpdate).toLocaleString():selected.lastUpdate?new Date(selected.lastUpdate).toLocaleString():'—']]}/>
      <DetailSection title="Assigned advisor" aside={currentAdvisor?'Current':''}>{currentAdvisor?<div className="advisor-identity"><span className="advisor-avatar">{(currentAdvisor.name||currentAdvisor.fullName||'?').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><div><b>{currentAdvisor.name||currentAdvisor.fullName}</b><a href={`mailto:${currentAdvisor.email}`}>{currentAdvisor.email}</a></div></div>:<p className="muted">No advisor is currently assigned to this student.</p>}</DetailSection>
      <div className="eh-assign"><section className="assignment-edit"><h3>{currentAdvisor?'Reassign advisor':'Assign an advisor'}</h3><form noValidate onSubmit={confirmAssignment}><label className="form-field"><span>Advisor email<i className="required-mark">Required</i></span><input type="email" required disabled={saving} placeholder="advisor@guc.edu.eg" value={advisorEmail} onChange={event=>{setAdvisorEmail(event.target.value);setFeedback(current=>current?.ok?current:null);}} aria-invalid={Boolean(feedback&&!feedback.ok)} aria-describedby={feedback&&!feedback.ok?'assignment-advisor-error':undefined}/>{feedback&&!feedback.ok&&feedback.field&&<FieldError key={attempts} id="assignment-advisor-error">{feedback.text}</FieldError>}</label><button className="action-submit" disabled={saving||detailLoading}>{saving?'Saving assignment…':currentAdvisor?'Reassign advisor':'Assign advisor'}</button></form>{feedback&&!feedback.ok&&!feedback.field&&<div id="assignment-advisor-error" className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{feedback.text}</div></div>}{refreshWarning&&<div className="notice error-notice" role="alert">{refreshWarning}</div>}</section></div>
      {(assignment?.advisorHistory||[]).length>0&&<section className="assignment-history"><button type="button" className="history-toggle assignment-history-toggle" aria-expanded={historyOpen} aria-controls={assignmentHistoryId} onClick={()=>setHistoryOpen(open=>!open)}>{historyOpen?'Hide':'View'} assignment history <span className="assignment-history-chevron" aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg></span></button><ol id={assignmentHistoryId} hidden={!historyOpen}>{[...assignment.advisorHistory].reverse().map((entry,index)=><li key={`${entry.assignedAt||''}-${index}`}><b>{entry.previousAdvisorName?`Reassigned from ${entry.previousAdvisorName} to ${entry.advisorName||'Advisor'}`:`Assigned to ${entry.advisorName||'Advisor'}`}</b>{entry.previousAdvisorEmail&&<span className="history-previous">Previous advisor: <a href={`mailto:${entry.previousAdvisorEmail}`}>{entry.previousAdvisorEmail}</a></span>}<a href={`mailto:${entry.advisorEmail}`}>{entry.advisorEmail}</a><time>{entry.assignedAt?new Date(entry.assignedAt).toLocaleString():'Date unavailable'}</time></li>)}</ol></section>}
     </>}
    </div>
   </>}/>
  {detailsDialog}
 </section>;

 return <section className="advisor-workflow advisor-assignments-page">
  {embedded&&successToast?createPortal(successToast,document.body):successToast}
  {confirmation&&<AccountStatusConfirmation message={confirmation.method==='PATCH'?'Are you sure you want to reassign this advisor?':'Are you sure you want to assign this advisor?'} dismissLabel="Close advisor assignment confirmation"
   onCancel={()=>setConfirmation(null)} onConfirm={()=>{const target=confirmation;setConfirmation(null);saveAssignment(target);}}/>}
  {!embedded&&<div className="feature-view-head student-directory-header"><div><div className="breadcrumb">University services <span>›</span> Advisor assignments</div><div className="student-directory-title-row"><h1>Advisor assignments</h1><p className="student-directory-count" role="status" aria-live="polite">{studentCount}</p></div></div></div>}
  <div className="ssl-search gp-form sb-host"><SearchBar value={search} onChange={setSearch} ariaLabel="Search advising students" placeholder="Search by name, email, or student ID" /></div>
  <div className="advisor-workflow-grid student-directory-grid student-assign-grid">
   <section className="student-picker student-assign-list-card"><div className="picker-head"><div><h2>Advising students</h2></div><button className="quiet-button" onClick={loadStudents} disabled={listLoading||saving}>Refresh list</button></div>
    {listLoading?<div className="workflow-state">Loading advising students…</div>:listError?<div className="notice error-notice"><span className="notice-icon">!</span><div>{listError}</div></div>:filtered.length?<div className="student-list">{filtered.map(student=><button key={student.id} disabled={saving} className={`student-row ${selected?.id===student.id?'selected':''}`} onClick={()=>{if(selected?.id===student.id){clearSelectedStudent();return;}if(studentIdPattern.test(student.studentId||'')&&student.studentId.toUpperCase()!==(student.studentId||'').toUpperCase()){setDetailError('Invalid entry: student ID must be in XX-XXXXX format.');return;}chooseStudent(student);}}><span className="student-avatar">{(student.name||'?').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><span className="student-row-info"><b>{student.name||'Student'}</b><small>{student.studentId||student.email}</small></span><span className={`assignment-indicator ${student.assignedAdvisor?'assigned':''}`}>{student.assignedAdvisor?'Assigned':'Unassigned'}</span><small style={{marginLeft:'auto',color:'#8892a4',fontSize:'0.625rem'}}>{student.lastUpdate?new Date(student.lastUpdate).toLocaleString():''}</small></button>)}</div>:<div className="workflow-state">{search?'No students match your search.':'No advising students are available.'}</div>}
   </section>
   <section className="student-detail-panel student-record-panel">{!selected?<div className="detail-placeholder"><span className="placeholder-icon">◎</span><h2>Select a student</h2><p>Student details and advisor assignment will appear here.</p></div>:<>
    <div className="detail-title assignment-student-heading"><h2>{personal.name||personal.fullName||selected.name}</h2><button type="button" className="assignment-student-toggle" aria-expanded={studentDetailsOpen} aria-controls={studentDetailsId} aria-label={studentDetailsOpen?'Hide student details':'Show student details'} title={studentDetailsOpen?'Hide student details':'Show student details'} onClick={()=>setStudentDetailsOpen(open=>!open)}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></div>
    {detailError?<div className="notice error-notice"><span className="notice-icon">!</span><div>{detailError}</div></div>:!selected?<div className="detail-placeholder"><span className="placeholder-icon">◎</span><h2>Select a student</h2><p>Student details and advisor assignment will appear here.</p></div>:<>
     <div id={studentDetailsId} className="assignment-student-details" hidden={!studentDetailsOpen}><div className="assignment-student-contact"><p>{personal.email||selected.email}</p><button type="button" className="student-expand-button" aria-haspopup="dialog" onClick={()=>setShowDetails(true)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>Expand</button></div><div className="student-facts"><div><span>Student ID</span><b>{personal.studentId||selected.studentId||'—'}</b></div><div><span>Major</span><b>{personal.major||selected.major||'—'}</b></div><div><span>Current semester</span><b>{personal.currentSemester||(detailLoading?'…':'—')}</b></div><div><span>Workflow status</span><b>{advising.workflowStatus||selected.workflowStatus||'—'}</b></div><div><span>Last update</span><b>{advising.lastUpdate?new Date(advising.lastUpdate).toLocaleString():selected.lastUpdate?new Date(selected.lastUpdate).toLocaleString():'—'}</b></div></div></div>
     <section className="assigned-advisor-card"><div className="advisor-card-title"><h3>Assigned advisor</h3>{currentAdvisor&&<span className="assignment-indicator assigned">Current</span>}</div>{currentAdvisor?<div className="advisor-identity"><span className="advisor-avatar">{(currentAdvisor.name||currentAdvisor.fullName||'?').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><div><b>{currentAdvisor.name||currentAdvisor.fullName}</b><a href={`mailto:${currentAdvisor.email}`}>{currentAdvisor.email}</a></div></div>:<p className="muted">No advisor is currently assigned to this student.</p>}</section>
     <section className="assignment-edit"><h3>{currentAdvisor?'Reassign advisor':'Assign an advisor'}</h3><form noValidate onSubmit={confirmAssignment}><label className="form-field"><span>Advisor email<i className="required-mark">Required</i></span><input type="email" required disabled={saving} placeholder="advisor@guc.edu.eg" value={advisorEmail} onChange={event=>{setAdvisorEmail(event.target.value);setFeedback(current=>current?.ok?current:null);}} aria-invalid={Boolean(feedback&&!feedback.ok)} aria-describedby={feedback&&!feedback.ok?'assignment-advisor-error':undefined}/>{feedback&&!feedback.ok&&feedback.field&&<FieldError key={attempts} id="assignment-advisor-error">{feedback.text}</FieldError>}</label><button className="action-submit" disabled={saving||detailLoading}>{saving?'Saving assignment…':currentAdvisor?'Reassign advisor':'Assign advisor'}</button></form>{feedback&&!feedback.ok&&!feedback.field&&<div id="assignment-advisor-error" className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{feedback.text}</div></div>}{refreshWarning&&<div className="notice error-notice" role="alert">{refreshWarning}</div>}</section>
     {(assignment?.advisorHistory||[]).length>0&&<section className="assignment-history"><button type="button" className="history-toggle assignment-history-toggle" aria-expanded={historyOpen} aria-controls={assignmentHistoryId} onClick={()=>setHistoryOpen(open=>!open)}>{historyOpen?'Hide':'View'} assignment history <span className="assignment-history-chevron" aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg></span></button><ol id={assignmentHistoryId} hidden={!historyOpen}>{[...assignment.advisorHistory].reverse().map((entry,index)=><li key={`${entry.assignedAt||''}-${index}`}><b>{entry.previousAdvisorName?`Reassigned from ${entry.previousAdvisorName} to ${entry.advisorName||'Advisor'}`:`Assigned to ${entry.advisorName||'Advisor'}`}</b>{entry.previousAdvisorEmail&&<span className="history-previous">Previous advisor: <a href={`mailto:${entry.previousAdvisorEmail}`}>{entry.previousAdvisorEmail}</a></span>}<a href={`mailto:${entry.advisorEmail}`}>{entry.advisorEmail}</a><time>{entry.assignedAt?new Date(entry.assignedAt).toLocaleString():'Date unavailable'}</time></li>)}</ol></section>}
    </>}
   </>}</section>
  </div>
  {showDetails&&selected&&<StudentDetailsDialog student={{...selected,...personal,...advising,studentType:'advising',assignedAdvisor:currentAdvisor}} advisorHistory={assignment?.advisorHistory||[]} loading={detailLoading} error={detailError} base={base} token={token} onRetry={()=>chooseStudent(selected)} onClose={()=>setShowDetails(false)}/>}
 </section>;
}