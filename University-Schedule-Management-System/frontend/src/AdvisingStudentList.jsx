import { useEffect, useRef, useState } from 'react';

const api = async (base, path, token) => {
  const r = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.message || 'Request failed');
  return d;
};

const formatValue = (value, fallback = '—') => {
  if (value === null || value === undefined || value === '') return fallback;
  return value;
};

const formatLastUpdate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
};

export default function AdvisingStudentList({ base, token }) {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError('');
      try {
        const data = await api(base, '/api/advisors/students', token);
        setStudents(data.students || []);
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [base, token]);

  const filteredStudents = students.filter(s =>
    (s.fullName || '').toLowerCase().includes(search.toLowerCase()) ||
    (s.studentId || '').toLowerCase().includes(search.toLowerCase()) ||
    (s.studentEmail || '').toLowerCase().includes(search.toLowerCase())
  );

  async function choose(student) {
    setSelected(student);
    setDetails(null);
    setDetailError('');
    try {
      const data = await api(base, `/api/students/${encodeURIComponent(student.id)}`, token);
      setDetails(data);
    } catch (e) {
      setDetailError(e.message);
    }
  }

  const d = details || selected;

  const facts = d ? [
    ['Student ID', formatValue(d.studentId)],
    ['Full Name', formatValue(d.fullName)],
    ['Major', formatValue(d.major)],
    ['Workflow status', formatValue(d.workflowStatus)],
    ['Blocking step', formatValue(d.blockingStep, 'None')],
    ['Assigned advisor', formatValue(d.assignedAdvisor?.fullName || d.assignedAdvisor)],
    ['Last update', formatLastUpdate(d.lastUpdate)],
  ] : [];

  // --- New: Transcript view function ---
  const viewTranscript = () => {
    if (!d?.id) return;
    // This is a dummy implementation to show how it would be linked.
    // In a real app, you would use a router (e.g., react-router-dom)
    // to navigate to /transcripts?studentId=...
    window.location.href = `${base}/transcripts?studentId=${encodeURIComponent(d.id)}`;
  };


  return (
    <section className="advisor-workflow">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Advising student list</div>
          <h1>Advising student list</h1>
        </div>
      </div>

      <section className="student-picker" style={{ marginTop: 20 }}>
        <label className="student-search">
          <span aria-hidden="true">⌕</span>
          <input
            aria-label="Search students"
            placeholder="Search by student ID, full name or GUC email"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <div className="picker-head" style={{ marginTop: 14 }}>
          <p>
            {loading
              ? 'Loading...'
              : `${filteredStudents.length} student${filteredStudents.length === 1 ? '' : 's'}`}
          </p>
        </div>
      </section>

      <div className="advisor-workflow-grid">
        <section className="student-picker">
          {error ? (
            <div className="notice error-notice">
              <span className="notice-icon">!</span>
              <div>{error}</div>
            </div>
          ) : (
            <div className="student-list">
              {filteredStudents.length > 0 ? (
                filteredStudents.map((s, i) => (
                  <button
                    key={s.id || i}
                    className={`student-row ${selected?.id === s.id ? 'selected' : ''}`}
                    onClick={() => choose(s)}
                  >
                    <span className="student-avatar">
                      {(s.fullName || '?')
                        .split(/\s+/)
                        .slice(0, 2)
                        .map(p => p[0])
                        .join('')
                        .toUpperCase()}
                    </span>

                    <span className="student-row-info">
                      <b>{s.fullName}</b>

                      <small className="student-row-meta">
                        <span>
                          <span className="meta-label">Workflow:</span>{' '}
                          {formatValue(s.workflowStatus)}
                        </span>
                        <span>
                          <span className="meta-label">Blocking:</span>{' '}
                          {formatValue(s.blockingStep, 'None')}
                        </span>
                      </small>
                    </span>

                    <span className="assignment-indicator">
                      <span className="meta-label">Updated:</span>{' '}
                      {formatLastUpdate(s.lastUpdate)}
                    </span>
                  </button>
                ))
              ) : (
                <div className="workflow-state">
                  {loading ? 'Loading students...' : 'No students match these filters.'}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="student-detail-panel">
          {!selected ? (
            <div className="detail-placeholder">
              <span className="placeholder-icon">◎</span>
              <h2>Select a student</h2>
              <p>Student details will appear here.</p>
            </div>
          ) : (
            <>
              <div className="detail-title">
                <div>
                  <div className="eyebrow">STUDENT DETAILS</div>
                  <h2>{d.fullName}</h2>
                  <p>{d.email || d.studentEmail}</p>
                </div>
              </div>

              {detailError && (
                <div className="notice error-notice">
                  <span className="notice-icon">!</span>
                  <div>{detailError}</div>
                </div>
              )}

              <div className="student-facts">
                {facts.map(([k, v]) => (
                  <div key={k} className="fact-item">
                    <span className="fact-label">{k}</span>
                    <b className="fact-value">{v}</b>
                  </div>
                ))}
              </div>
             
            </>
          )}
        </section>
      </div>
    </section>
  );
}

function graduationIssues(data,assignments){
 const key=value=>String(value||'').toUpperCase().replace(/\s/g,'');
 const fields={},terms=data.terms,completed=new Set(data.completed.map(key));
 const placements=new Map(Object.entries(assignments).filter(([,term])=>term).map(([code,term])=>[key(code),terms.findIndex(t=>String(t._id)===String(term))]));
 const missing=data.remaining.filter(c=>!placements.has(key(c.code||c.courseCode)));
 const exitAllowed=missing.length===1&&(data.approvedExitCodes||[]).includes(key(missing[0].code||missing[0].courseCode));
 const totals=terms.map(()=>0);
 for(const c of data.remaining){
  const code=c.code||c.courseCode,index=placements.get(key(code)),course=data.courses.find(item=>key(item.code)===key(code));
  const errors=[];
  if(index===undefined){if(!(exitAllowed&&missing[0]===c))errors.push('Assign this course to a term.');}
  else if(index<0)errors.push('Choose one of the upcoming terms.');
  else if(!course||!Array.isArray(course.offeringSeasons)||!Array.isArray(course.prerequisites)||!Number.isFinite(course.creditHours))errors.push('Course details are incomplete. Contact the coordinator.');
  else{
   totals[index]+=course.creditHours;
   if(!course.offeringSeasons.some(season=>season.toLowerCase()===terms[index].season.toLowerCase()))errors.push(`${code} is not offered in ${terms[index].season}.`);
   const prerequisites=course.prerequisites.filter(p=>!completed.has(key(p))&&!(placements.has(key(p))&&placements.get(key(p))>=0&&placements.get(key(p))<index));
   if(prerequisites.length)errors.push(`Complete ${prerequisites.join(', ')} in an earlier term.`);
  }
  if(errors.length)fields[code]=errors;
 }
 const termErrors=terms.map((term,i)=>!Number.isFinite(data.limits?.[i])?`${term.season}: credit-hour limit is unavailable.`:totals[i]>data.limits[i]?`${term.season}: ${totals[i]} hours exceeds the approved limit of ${data.limits[i]}.`:null).filter(Boolean);
 return {fields,totals,termErrors,valid:Object.keys(fields).length===0&&termErrors.length===0};
}

export function AdvisorWorkspace({base,token}){
 const [student,setStudent]=useState(''),[data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[plan,setPlan]=useState(null),[assignments,setAssignments]=useState({}),[type,setType]=useState('mandatory-removal'),[course,setCourse]=useState(''),[term,setTerm]=useState(''),[reason,setReason]=useState(''),[reasonType,setReasonType]=useState('first-makeup'),[selected,setSelected]=useState([]);
 const [draftSaveAttempted,setDraftSaveAttempted]=useState(false);
 const draftEditor=useRef(null);
 const planNotice=useRef(null);
 const [planFeedback,setPlanFeedback]=useState('');
 function openDraft(draft=null){setDraftSaveAttempted(false);setPlan(draft);setAssignments(Object.fromEntries((draft?.assignments||[]).map(a=>[a.code,a.term])));setPlanFeedback('');draftEditor.current?.scrollIntoView({behavior:'smooth',block:'start'});draftEditor.current?.focus({preventScroll:true});}
 const [tab,setTab]=useState('requests');
 useEffect(()=>{if(tab==='plans'&&planFeedback&&!busy){planNotice.current?.scrollIntoView({behavior:'smooth',block:'center'});planNotice.current?.focus({preventScroll:true});}},[planFeedback,busy,tab]);
 const [success,setSuccess]=useState('');
 const [requestFeedback,setRequestFeedback]=useState(null);
 const [fieldErrors,setFieldErrors]=useState({});
 const [students,setStudents]=useState([]),[studentsLoading,setStudentsLoading]=useState(true),[studentsError,setStudentsError]=useState(''),[reloadStudents,setReloadStudents]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setStudentsLoading(true);setRequestFeedback(null);setStudentsError('');setStudents([]);setData(null);setStudent('');
  async function fetchStudents(){
   try{const response=await fetch(`${base}/api/advisors/students?advisor=me`,{headers:{Authorization:`Bearer ${token}`},signal:controller.signal});const result=await response.json();if(!response.ok)throw Error(result.message||'Unable to load your students');if(!controller.signal.aborted)setStudents(result.students||[]);}
   catch(e){if(!controller.signal.aborted)setStudentsError(e.message);}
   finally{if(!controller.signal.aborted)setStudentsLoading(false);}
  }
  fetchStudents();return ()=>controller.abort();
 },[base,token,reloadStudents]);
 async function chooseStudent(id){
  setFieldErrors({});setDraftSaveAttempted(false);setPlanFeedback('');setRequestFeedback(null);setStudent(id);setData(null);setPlan(null);setAssignments({});setSelected([]);setCourse('');setTerm('');setReason('');setError('');setSuccess('');setBusy(true);
  try{const response=await fetch(`${base}/api/advisors/students/${encodeURIComponent(id)}/sprint2/workspace`,{headers:{Authorization:`Bearer ${token}`}});const result=await response.json();if(!response.ok)throw Error(result.message||'Unable to load this student');setData(result);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 }
 const root=`${base}/api/advisors/students/${encodeURIComponent(student)}/sprint2`;
 async function call(path,method='GET',body){const r=await fetch(root+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const result=await r.json();if(!r.ok)throw Error(result.message||'Request failed');return result;}
 async function run(fn,message='Your information is up to date.'){setBusy(true);setError('');setSuccess('');setPlanFeedback('');try{await fn();if(tab!=='plans')setSuccess(message);}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function load(){setData(await call('/workspace'));}
 async function sendRequest(event){
  event.preventDefault();setRequestFeedback(null);
  const errors={};
  if(!term)errors.term='Please select a term.';
  if(type==='extra-hours'){
   if(!selected.length)errors.courses='Please select at least one course.';
  }else if(!course)errors.course=type==='exit-exam'?'Please select a failed course.':'Please select a course.';
  if(reason.trim().length<5)errors.reason='Please enter a reason of at least 5 characters.';
  else if(reason.length>2000)errors.reason='Please keep the reason within 2,000 characters.';
  setFieldErrors(errors);
  if(Object.keys(errors).length){event.currentTarget.querySelector('[name="'+Object.keys(errors)[0]+'"]')?.focus();return;}
  setBusy(true);setError('');setSuccess('');
  try{
   await call('/requests','POST',{type,term,reason,...(type==='extra-hours'?{courses:selected}:{courseCode:course,...(type==='mandatory-removal'?{reasonType}:{})})});
   setRequestFeedback({ok:true,message:'Request submitted successfully. It is now awaiting review.'});
   try{await load();}catch(e){setRequestFeedback({ok:true,message:'Request submitted successfully, but the history could not be refreshed. Reload the page to view it.'});}
  }catch(e){setRequestFeedback({ok:false,message:e.message||'Unable to submit the request. Please try again.'});}
  finally{setBusy(false);}
 }
 const code=c=>c.code||c.courseCode;
 const draftIssues=data?graduationIssues(data,assignments):null;
 const failedCourses=data?[...new Map((data.failed||[]).filter(record=>record.course).map(record=>[code(record.course),record.course])).values()]:[];
 const mandatoryCourses=data?[...new Map((data.records||[]).filter(record=>record.course&&['failed','unattended'].includes(record.status)&&!record.hasApprovedRemoval).map(record=>[code(record.course),record.course])).values()]:[];
 const requestCourses=type==='exit-exam'?failedCourses:type==='mandatory-removal'?mandatoryCourses:(data?.remaining||[]);
 const requestHistory=(data?.requests||[]).filter(request=>request.type===type);
 const visibleCourseErrors=courseCode=>(draftIssues?.fields[courseCode]||[]).filter(message=>draftSaveAttempted||message!=='Assign this course to a term.');
 return <section className="feature-view advising-workspace"><div className="feature-view-head"><div><div className="breadcrumb">University services <span>›</span> Advising</div><h1>Student advising</h1><p>Manage course requests and build a graduation plan for your assigned students.</p></div></div><section className="advising-student-picker" aria-label="My advising students"><div className="advising-student-picker-head"><div><h2>My advising students</h2><p>Select a student to manage their requests and graduation plan.</p></div><span className="status-chip">{students.length} assigned</span></div>{studentsLoading?<p role="status">Loading your students…</p>:studentsError?<div className="notice error-notice" role="alert"><p>{studentsError}</p><button className="quiet-button" onClick={()=>setReloadStudents(n=>n+1)}>Try again</button></div>:students.length?<div className="advising-student-grid">{students.map(s=>{const id=String(s.id||s._id);return <button type="button" className={`advising-student-option${student===id?' selected':''}`} key={id} aria-pressed={student===id} disabled={busy} onClick={()=>chooseStudent(id)}><span className="advising-student-avatar" aria-hidden="true">{(s.fullName||s.name||'?').split(/\s+/).slice(0,2).map(n=>n[0]).join('')}</span><span className="advising-student-info"><b>{s.fullName||s.name||'Student'}</b><small>{s.studentId}{s.major?` · ${s.major}`:''}</small></span>{student===id&&<span className="advising-student-selected">Selected</span>}</button>;})}</div>:<p className="advising-empty">No advising students are currently assigned to you.</p>}</section>{busy&&!data&&<p role="status">Loading student information…</p>}{error&&<p role="alert" className="notice error-notice">{error}</p>}{success&&<p className="notice success-notice" role="status">{success}</p>}{!data&&!busy&&!studentsLoading&&!studentsError&&students.length>0&&<div className="advising-empty"><h3>Start with an assigned student</h3><p>Select a student above to view their requests, credit hours and graduation plans.</p></div>}{data&&<><h3>{data.student.fullName||data.student.name}</h3><p>Standard allowance: {data.student.standardCreditHours??'Not recorded'} hours. Registered hours: {data.student.registeredCreditHours??'Not recorded'}.</p><div className="advising-tabs" aria-label="Advising sections"><button className={tab==='requests'?'selected':''} aria-pressed={tab==='requests'} onClick={()=>setTab('requests')}>Course requests</button><button className={tab==='plans'?'selected':''} aria-pressed={tab==='plans'} onClick={()=>setTab('plans')}>Graduation plans</button></div>{tab==='requests'&&<div className="advising-panel"><h2>New course request</h2><p className="muted">Choose a request type and explain why it is needed.</p><form className="advising-form" noValidate onSubmit={sendRequest} onChange={e=>{setRequestFeedback(null);const name=e.target.name;setFieldErrors(previous=>{const next={...previous};delete next[name];if(name==='type')return {};return next;});}}><label className="form-field">Request type<select name="type" value={type} onChange={e=>{setType(e.target.value);setCourse('');setReason('');}}><option value="mandatory-removal">Mandatory course removal</option><option value="extra-hours">Extra credit hours</option><option value="exit-exam">Exit exam</option></select></label><label className="form-field">Term<select name="term" aria-invalid={Boolean(fieldErrors.term)} aria-describedby={fieldErrors.term?'request-term-error':undefined} required value={term} onChange={e=>setTerm(e.target.value)}><option value="">Choose term</option>{data.terms.map(t=><option key={t._id} value={t._id}>{t.season} {t.academicYear}</option>)}</select>{fieldErrors.term&&<span id="request-term-error" className="advising-field-error" role="alert">{fieldErrors.term}</span>}</label>{type==='extra-hours'?<><p>Repeated courses: EGP 1,000 per hour. New courses: EGP 800 per hour.</p>{data.remaining.map(c=><label className="form-field" key={code(c)}><input type="checkbox" name="courses" aria-invalid={Boolean(fieldErrors.courses)} aria-describedby={fieldErrors.courses?'request-courses-error':undefined} checked={selected.includes(code(c))} onChange={e=>setSelected(e.target.checked?[...selected,code(c)]:selected.filter(x=>x!==code(c)))}/>{code(c)} — {c.name||c.title}</label>)}{fieldErrors.courses&&<p id="request-courses-error" className="advising-field-error" role="alert">{fieldErrors.courses}</p>}<p className="extra-hours-calculated-total" role="status"><b>Requested hours:</b> {selected.reduce((total,selectedCode)=>total+(data.courses.find(c=>c.code===selectedCode)?.creditHours||0),0)}</p></>:<label className="form-field">Course<select name="course" aria-invalid={Boolean(fieldErrors.course)} aria-describedby={fieldErrors.course?'request-course-error':undefined} required value={course} onChange={e=>setCourse(e.target.value)}><option value="">{type==='exit-exam'?'Choose a failed course':type==='mandatory-removal'?'Choose a mandatory course':'Choose course'}</option>{requestCourses.map(c=><option key={code(c)} value={code(c)}>{code(c)}{c.name||c.title?` — ${c.name||c.title}`:''}</option>)}</select>{fieldErrors.course&&<span id="request-course-error" className="advising-field-error" role="alert">{fieldErrors.course}</span>}</label>}{type==='exit-exam'&&!failedCourses.length&&<p className="muted">No failed courses are recorded for this student.</p>}{type==='mandatory-removal'&&!mandatoryCourses.length&&<p className="muted">No mandatory courses are recorded for this student.</p>}{type==='mandatory-removal'&&<label className="form-field">Removal basis<select value={reasonType} onChange={e=>setReasonType(e.target.value)}><option value="first-makeup">First makeup eligibility</option><option value="second-makeup">Second makeup eligibility</option><option value="completed-hours">Completed more than 157 hours</option><option value="restricted-pair">Restricted course pair</option></select></label>}<label className="form-field">Reason<textarea name="reason" aria-invalid={Boolean(fieldErrors.reason)} aria-describedby={fieldErrors.reason?'request-reason-error':undefined} rows={4} placeholder={type==='exit-exam'?'Explain why this failed course cannot fit in the next Winter, Spring or Summer term…':'Explain the reason for this request…'} minLength={5} maxLength={2000} required value={reason} onChange={e=>setReason(e.target.value)}/>{fieldErrors.reason&&<span id="request-reason-error" className="advising-field-error" role="alert">{fieldErrors.reason}</span>}</label><div className="advising-request-submit"><button className="action-submit" disabled={busy||(type==='exit-exam'&&!failedCourses.length)||(type==='mandatory-removal'&&!mandatoryCourses.length)} aria-describedby={requestFeedback?'request-feedback':undefined}>{busy?'Sending…':'Send request'}</button>{requestFeedback&&<p id="request-feedback" role={requestFeedback.ok?'status':'alert'} className={`notice ${requestFeedback.ok?'success-notice':'error-notice'}`}>{requestFeedback.message}</p>}</div></form><h2>Request history</h2>{!requestHistory.length&&<p className="advising-empty">No requests of this type yet for this student.</p>}{requestHistory.map(r=><article className="data-card" key={r._id}><b>{{'mandatory-removal':'Mandatory course removal','extra-hours':'Extra credit hours','exit-exam':'Exit exam'}[r.type]||r.type}</b><span className="status-chip">{r.status}</span><p>{r.reason}</p>{r.type==='extra-hours'&&<div className="extra-hours-history-details"><p><b>Semester:</b> {r.term?.season?[r.term.season,r.term.academicYear].filter(Boolean).join(' '):'Not recorded'}</p><b>Courses</b>{r.courses?.length?<ul>{r.courses.map((item,index)=>{const subject=data.courses.find(c=>c.code.replace(/\s/g,'').toUpperCase()===String(item.code||'').replace(/\s/g,'').toUpperCase());return <li key={`${item.code}-${index}`}>{item.code}{subject?.name?` — ${subject.name}`:''}{item.hours!=null?` · ${item.hours} hours`:''}</li>;})}</ul>:<p>Course details were not recorded for this request.</p>}</div>}{r.feeEGP!=null&&<p>{r.requestedHours} extra hours · {r.totalHours} total hours · EGP {r.feeEGP}</p>}{r.type==='extra-hours'&&r.status==='pending'&&<button className="quiet-button" disabled={busy} onClick={()=>run(async()=>{await call(`/requests/${r._id}/withdraw`,'POST');await load();})}>Withdraw</button>}</article>)}</div>}{tab==='plans'&&<div className="advising-panel"><h2>Graduation plans</h2><p>Drafts are private. Submission locks the plan for Coordinator review.</p>
{planFeedback&&<p ref={planNotice} tabIndex={-1} className="notice success-notice graduation-plan-notice" role="status">{planFeedback}</p>}
<button type="button" className="quiet-button" disabled={busy} onClick={()=>openDraft()}>New draft</button>
{data.plans.map(p=><article className="data-card" key={p._id}>
<div className="graduation-plan-header"><span className="status-chip">{p.status}</span>
{p.status==='draft'?<div className="graduation-plan-actions">
<button type="button" className="action-submit plan-edit-button" disabled={busy} onClick={()=>openDraft(p)}>Edit</button>
<button type="button" className="action-submit danger-button" disabled={busy} onClick={()=>run(async()=>{await call(`/plans/${p._id}`,'DELETE');setData(previous=>({...previous,plans:previous.plans.filter(saved=>saved._id!==p._id)}));if(plan?._id===p._id){setPlan(null);setAssignments({});}setPlanFeedback('Draft deleted successfully.');},'Draft deleted successfully.')}>Delete</button>
<button type="button" className="action-submit plan-submit-button" disabled={busy||!graduationIssues(data,Object.fromEntries(p.assignments.map(a=>[a.code,a.term]))).valid} title="Submit when all courses, prerequisites and term limits are valid" onClick={()=>run(async()=>{const result=await call(`/plans/${p._id}/submit`,'POST');setData(previous=>({...previous,plans:previous.plans.map(saved=>saved._id===p._id?result.plan:saved)}));if(plan?._id===p._id){setPlan(null);setAssignments({});}setPlanFeedback('Plan submitted successfully.');},'Plan submitted successfully.')}>Submit saved plan</button>
</div>:null}</div>{p.status==='draft'&&!graduationIssues(data,Object.fromEntries(p.assignments.map(a=>[a.code,a.term]))).valid&&<p className="muted">Edit this draft to resolve course assignments, seasons, prerequisites or credit limits before submitting.</p>}<p>{p.assignments.length} assigned courses</p>{p.status!=='draft'&&<p className="muted">This plan has been submitted and is locked for review.</p>}
{p.assignments.map(a=><p key={a.code}>{a.code}: {data.terms.find(t=>String(t._id)===String(a.term))?.season||'Assigned term'}</p>)}
</article>)}
<form ref={draftEditor} tabIndex={-1} className="advising-form graduation-draft-editor" onSubmit={e=>{e.preventDefault();if(busy)return;setDraftSaveAttempted(true);setPlanFeedback('');run(async()=>{const result=await call(plan?`/plans/${plan._id}`:'/plans',plan?'PATCH':'POST',{assignments:Object.entries(assignments).filter(([,t])=>t).map(([code,term])=>({code,term}))});setPlan(result.plan);setData(previous=>({...previous,plans:[result.plan,...previous.plans.filter(saved=>saved._id!==result.plan._id)]}));setPlanFeedback('Draft saved successfully.');},'Draft saved successfully.');}}>
<h4>{plan?'Edit draft':'New private draft'}</h4>
<p>Assign this student's remaining courses to the next Winter, Spring or Summer term. Drafts may be saved while you resolve warnings.</p>
<div className="graduation-term-summary">{data.terms.map((t,i)=><span className="status-chip" key={t._id}>{t.season}: {draftIssues.totals[i]} / {data.limits?.[i]??'—'} hours</span>)}</div>
{draftIssues.termErrors.map(message=><p key={message} className="advising-field-error" role="alert">{message}</p>)}
{data.remaining.map(c=>{
 const subject=data.courses.find(item=>item.code.replace(/\s/g,'').toUpperCase()===code(c).replace(/\s/g,'').toUpperCase());
 const offeredTerms=data.terms.filter(t=>subject?.offeringSeasons?.some(season=>season.toLowerCase()===t.season.toLowerCase()));
 const assignedTerm=assignments[code(c)]||'';
 const unavailableAssignment=assignedTerm&&!offeredTerms.some(t=>String(t._id)===String(assignedTerm));
 return <label className="form-field" key={code(c)}>{code(c)} — {c.name||c.title}<select aria-invalid={Boolean(unavailableAssignment)||visibleCourseErrors(code(c)).length>0} aria-describedby={`plan-course-${code(c).replace(/\s/g,'')}`} disabled={busy} value={assignedTerm} onChange={e=>{setPlanFeedback('');setAssignments({...assignments,[code(c)]:e.target.value});}}><option value="">Unassigned</option>{unavailableAssignment&&<option value={assignedTerm} disabled>Previous term unavailable — choose again</option>}{offeredTerms.map(t=><option key={t._id} value={t._id}>{t.season} {t.academicYear}</option>)}</select><span id={`plan-course-${code(c).replace(/\s/g,'')}`}>{!offeredTerms.length&&<span className="advising-field-error">No offered terms are recorded for this course. Contact the coordinator.</span>}{visibleCourseErrors(code(c)).length>0&&<span className="advising-field-error">{visibleCourseErrors(code(c)).join(' ')}</span>}</span></label>;
})}
<button type="submit" className="action-submit" disabled={busy}>{busy?'Saving…':'Save private draft'}</button>

</form></div>}</>}</section>;
}
