import { DetailHead, Directory, Loading, PageHead, Segments, useEnhanced } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import { createPortal } from 'react-dom';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import SearchBar from './SearchBar.jsx';
import { useEffect, useRef, useState } from 'react';
import './advisor-workspace.css';
import './advisee-requests.css';
import './gp-flow.css';
import './advisee-plans.css';
import { RemovalBasisSelect, StudentRemovalFacts, removalReasons } from './RemovalEligibility.jsx';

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
    if (selected?.id === student.id) {
      setSelected(null);
      setDetails(null);
      setDetailError('');
      return;
    }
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

      <section className="student-picker sb-host" style={{ marginTop: 20 }}>
        <SearchBar value={search} onChange={setSearch} ariaLabel="Search students" placeholder="Search by student ID, full name or GUC email" />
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

// Label and colour of a graduation plan's status.
const planStatus = status => ({ draft: { label: 'Private draft', tone: 'violet' }, submitted: { label: 'Awaiting Coordinator', tone: 'amber' }, approved: { label: 'Accepted', tone: 'green' }, rejected: { label: 'Returned', tone: 'red' } })[status] || { label: status || '—', tone: 'neutral' };

// Sections of Advisee requests: [request type, section name].
const REQUEST_SECTIONS = [['mandatory-removal', 'Mandatory course removal'], ['extra-hours', 'Extra credit hours'], ['exit-exam', 'Exit exam']];

// mode: 'requests' (course requests) or 'plans' (graduation plans). Each is its own tab of People.
export function AdvisorWorkspace({base,token,mode='requests'}){
 const plansMode=mode==='plans';
 const enhanced=useEnhanced();
 const [student,setStudent]=useState(''),[data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[plan,setPlan]=useState(null),[assignments,setAssignments]=useState({}),[type,setType]=useState('mandatory-removal'),[course,setCourse]=useState(''),[term,setTerm]=useState(''),[reason,setReason]=useState(''),[reasonType,setReasonType]=useState(''),[selected,setSelected]=useState([]);
 const [studentSearch,setStudentSearch]=useState(''),[studentsOpen,setStudentsOpen]=useState(false),[requestHistoryOpen,setRequestHistoryOpen]=useState(false),[confirmation,setConfirmation]=useState(null),[toast,setToast]=useState(null);
 const toastTimer=useRef(null);
 const [draftSaveAttempted,setDraftSaveAttempted]=useState(false);
 const draftEditor=useRef(null);
 const [planFeedback,setPlanFeedback]=useState('');
 const [editorOpen,setEditorOpen]=useState(false);
 const draftBaseline=useRef('{}');
 function openDraft(draft=null){const next=Object.fromEntries((draft?.assignments||[]).map(a=>[a.code,a.term]));draftBaseline.current=JSON.stringify(next);setDraftSaveAttempted(false);setPlan(draft);setAssignments(next);setPlanFeedback('');setEditorOpen(true);requestAnimationFrame(()=>{draftEditor.current?.scrollIntoView({behavior:'smooth',block:'start'});draftEditor.current?.focus({preventScroll:true});});}
 function closeDraft(){setEditorOpen(false);setPlan(null);setAssignments({});setDraftSaveAttempted(false);setPlanFeedback('');}
 const tab=plansMode?'plans':'requests';
 const [success,setSuccess]=useState('');
 const [requestFeedback,setRequestFeedback]=useState(null);
 const [fieldErrors,setFieldErrors]=useState({});
 const [students,setStudents]=useState([]),[studentsLoading,setStudentsLoading]=useState(true),[studentsError,setStudentsError]=useState(''),[reloadStudents,setReloadStudents]=useState(0);
  function notify(kind,message){window.clearTimeout(toastTimer.current);setToast({kind,message,stamp:Date.now()});if(!(enhanced&&kind==='error'))toastTimer.current=window.setTimeout(()=>setToast(null),5000);}
  function askConfirmation(message,action){setConfirmation({message,action});}
  useEffect(()=>()=>window.clearTimeout(toastTimer.current),[]);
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
  setFieldErrors({});setDraftSaveAttempted(false);setPlanFeedback('');setRequestFeedback(null);setStudent(id);setData(null);setPlan(null);setAssignments({});setEditorOpen(false);setSelected([]);setCourse('');setTerm('');setReason('');setReasonType('');setRequestHistoryOpen(false);setError('');setSuccess('');setBusy(true);
  try{const response=await fetch(`${base}/api/advisors/students/${encodeURIComponent(id)}/sprint2/workspace`,{headers:{Authorization:`Bearer ${token}`}});const result=await response.json();if(!response.ok)throw Error(result.message||'Unable to load this student');setData(result);}
   catch(e){setError(e.message);notify('error',e.message||'Unable to load this student.');}finally{setBusy(false);}
 }
 const visibleStudents=students.filter(s=>`${s.fullName||s.name||''} ${s.studentId||''} ${s.studentEmail||s.email||''} ${s.major||''}`.toLowerCase().includes(studentSearch.trim().toLowerCase()));
 const root=`${base}/api/advisors/students/${encodeURIComponent(student)}/sprint2`;
 async function call(path,method='GET',body){const r=await fetch(root+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const result=await r.json();if(!r.ok)throw Error(result.message||'Request failed');return result;}
  async function run(fn,message='Your information is up to date.'){setBusy(true);setError('');setSuccess('');setPlanFeedback('');try{await fn();if(tab!=='plans')setSuccess(message);notify('success',message);}catch(e){setError(e.message);notify('error',e.message||'The action could not be completed.');}finally{setBusy(false);}}
 async function load(){const workspace=await call('/workspace');setData(workspace);return workspace;}
 async function refreshExitExamCourses(){
  setBusy(true);setRequestFeedback(null);
  try{const workspace=await load();
   const current=new Set((workspace.failed||[]).map(record=>String(record.course?.code||'').replace(/\s+/g,'').toUpperCase()));
   setCourse(previous=>current.has(String(previous).replace(/\s+/g,'').toUpperCase())?previous:'');
  }catch(e){setRequestFeedback({ok:false,message:e.message||'Could not refresh student courses.'});}
  finally{setBusy(false);}
 }
  async function sendRequest(event,confirmed=false){
   event?.preventDefault();setRequestFeedback(null);
  const errors={};
  if(type==='exit-exam'&&failedCourses.length!==1){notify('error','An exit exam can only be requested for a student with exactly one remaining failed course.');return;}
  if(type!=='exit-exam'&&!term)errors.term='Please select a term.';
  if(type==='extra-hours'){
   if(!selected.length)errors.courses='Please select at least one course.';
  }else if(!course)errors.course=type==='exit-exam'?'Please select a failed course.':'Please select a course.';
  if(type==='mandatory-removal'&&!removalReasons(data?.removalEligibility,course,term).some(option=>option.value===reasonType&&option.eligible))errors.reasonType='Choose an applicable removal basis.';
  if(reason.trim().length<5)errors.reason='Please enter a reason of at least 5 characters.';
  else if(reason.length>2000)errors.reason='Please keep the reason within 2,000 characters.';
  else if(type==='exit-exam'&&!/\p{L}/u.test(reason))errors.reason='Explain why this failed course cannot be placed in the upcoming terms.';
  setFieldErrors(errors);
  if(Object.keys(errors).length){event?.currentTarget?.querySelector('[name="'+Object.keys(errors)[0]+'"]')?.focus();return;}
  if(!confirmed){const actionName=type==='mandatory-removal'?'submit this mandatory course removal request':type==='extra-hours'?'submit this extra credit-hours request':'submit this exit-exam request';askConfirmation(`Are you sure you want to ${actionName}?`,()=>sendRequest(null,true));return;}
  setBusy(true);setError('');setSuccess('');
  try{
   await call('/requests','POST',{type,...(type==='exit-exam'?{}:{term}),reason,...(type==='extra-hours'?{courses:selected}:{courseCode:course,...(type==='mandatory-removal'?{reasonType}:{})})});
   setRequestFeedback({ok:true,message:'Request submitted successfully. It is now awaiting review.'});notify('success','Request submitted successfully. It is now awaiting review.');
   try{await load();}catch(e){setRequestFeedback({ok:true,message:'Request submitted successfully, but the history could not be refreshed. Reload the page to view it.'});notify('error','Request submitted, but request history could not be refreshed.');}
  }catch(e){setRequestFeedback({ok:false,message:e.message||'Unable to submit the request. Please try again.'});notify('error',e.message||'Unable to submit the request. Please try again.');if(type==='exit-exam'){try{const workspace=await load();if(!(workspace.failed||[]).some(record=>String(record.course?.code||'').replace(/\s+/g,'').toUpperCase()===String(course).replace(/\s+/g,'').toUpperCase()))setCourse('');}catch{/* Preserve the submission error. */}}}
  finally{setBusy(false);}
 }
 const code=c=>c.code||c.courseCode;
 const draftIssues=data?graduationIssues(data,assignments):null;
 const draftIssueCount=draftIssues?Object.keys(draftIssues.fields).length+draftIssues.termErrors.length:0;
 // Steps reached: 0 none, 1 every course placed, 2 a valid draft saved, 3 submitted for review.
 const planStage=!data?0:data.plans.some(p=>p.status!=='draft')?3:data.plans.some(p=>graduationIssues(data,Object.fromEntries(p.assignments.map(x=>[x.code,x.term]))).valid)?2:editorOpen&&draftIssues?.valid?1:0;
 const placedCount=data?data.remaining.filter(c=>assignments[code(c)]).length:0;
 const draftDirty=JSON.stringify(Object.fromEntries(Object.entries(assignments).filter(([,t])=>t)))!==JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(draftBaseline.current)).filter(([,t])=>t)));
 const failedCourses=data?[...new Map((data.failed||[]).filter(record=>record.course).map(record=>[code(record.course),record.course])).values()]:[];
 const mandatoryCourses=data?(data.removalEligibility?.courses||[]).map(item=>data.courses.find(c=>code(c)===item.code)||item):[];
 const requestCourses=type==='exit-exam'?failedCourses:type==='mandatory-removal'?mandatoryCourses:(data?.remaining||[]);
 const requestHistory=(data?.requests||[]).filter(request=>request.type===type);
 const section=REQUEST_SECTIONS.find(([key])=>key===type)||REQUEST_SECTIONS[0];
 // An exit exam needs exactly one remaining failed course (Req. 108); otherwise the section is blocked.
 const exitExamBlocked=type==='exit-exam'&&Boolean(data)&&failedCourses.length!==1;
 // Each request type is its own section; switching resets the form of the previous one.
 function chooseSection(next){if(next===type||busy)return;setType(next);setCourse('');setReason('');setReasonType('');setSelected([]);setFieldErrors({});setRequestFeedback(null);setRequestHistoryOpen(false);if(next==='exit-exam')refreshExitExamCourses();}
 const visibleCourseErrors=courseCode=>(draftIssues?.fields[courseCode]||[]).filter(message=>draftSaveAttempted||message!=='Assign this course to a term.');
 const workspace=<>{busy&&!data&&<Loading label="Loading student information…"><p role="status">Loading student information…</p></Loading>}{!enhanced&&error&&<p role="alert" className="notice error-notice">{error}</p>}{!enhanced&&success&&<p className="notice success-notice" role="status">{success}</p>}{data&&<><section className="advisor-selected-student"><div><h3>{data.student.fullName||data.student.name}</h3><p>Standard allowance: {data.standardAllowance??'Not recorded'} hours. Registered hours: {data.student.registeredCreditHours??'Not recorded'}.</p></div></section><StudentRemovalFacts key={student} eligibility={data.removalEligibility}/>{tab==='requests'&&<div className="advising-panel advisee-requests">
  <Segments className="eh-request-subtabs advisee-request-sections" label="Request sections" value={type} onChange={chooseSection} options={REQUEST_SECTIONS}/>
  {exitExamBlocked?<section className="advisee-blocked" role="status" aria-labelledby="advisee-blocked-title">
    <span className="advisee-blocked-icon" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></span>
    <div className="advisee-blocked-copy">
      <span className="advisee-blocked-kicker">NOT ELIGIBLE</span>
      <h3 id="advisee-blocked-title">An exit exam can’t be requested for this student</h3>
      <p>An exit exam covers exactly <b>one</b> remaining failed course that cannot be repeated before graduation. {failedCourses.length?<>This student has <b>{failedCourses.length} failed courses</b>, so each of them must be placed in an upcoming Winter, Spring or Summer term instead.</>:<>This student has <b>no failed courses</b>, so there is nothing an exit exam could replace.</>}</p>
      {failedCourses.length>0&&<ul className="advisee-blocked-courses" aria-label="Failed courses">{failedCourses.map(c=><li key={code(c)}><b>{code(c)}</b>{c.name||c.title?<span>{c.name||c.title}</span>:null}</li>)}</ul>}
    </div>
  </section>
  :<form className={`advising-form advisee-request-form is-${type}`} noValidate onSubmit={sendRequest} onChange={e=>{setRequestFeedback(null);const name=e.target.name;setFieldErrors(previous=>{const next={...previous};delete next[name];return next;});}}>
    <div className={`advisee-request-row${type==='mandatory-removal'?' has-three':''}`}>
      {type==='exit-exam'?<div className="form-field"><span>Terms checked</span><p className="muted" style={{margin:0}}>The course must have no valid placement in any of the next terms: <b>{data.terms.map(t=>`${t.season} ${t.academicYear}`).join(', ')||'none configured'}</b>.</p></div>
      :<label className="form-field">Term<select name="term" aria-invalid={Boolean(fieldErrors.term)} aria-describedby={fieldErrors.term?'request-term-error':undefined} required value={term} onChange={e=>{setTerm(e.target.value);setReasonType('');}}><option value="">Choose term</option>{(type==='extra-hours'?(data.extraHoursTerms||data.terms):data.terms).map(t=><option key={t._id} value={t._id}>{t.season} {t.academicYear}{type==='extra-hours'&&data.extraHoursTerms?.[0]?._id===t._id&&!data.terms.some(n=>n._id===t._id)?' (current term)':''}</option>)}</select>{fieldErrors.term&&<span id="request-term-error" className="advising-field-error" role="alert">{fieldErrors.term}</span>}</label>}
      {type!=='extra-hours'&&<label className="form-field">Course<select name="course" aria-invalid={Boolean(fieldErrors.course)} aria-describedby={fieldErrors.course?'request-course-error':undefined} required disabled={!requestCourses.length} value={course} onChange={e=>{setCourse(e.target.value);setReasonType('');}}><option value="">{type==='exit-exam'?'Choose the failed course':requestCourses.length?'Choose a mandatory course':'No mandatory courses'}</option>{requestCourses.map(c=><option key={code(c)} value={code(c)}>{code(c)}{c.name||c.title?` — ${c.name||c.title}`:''}</option>)}</select>{fieldErrors.course&&<span id="request-course-error" className="advising-field-error" role="alert">{fieldErrors.course}</span>}</label>}
      {type==='mandatory-removal'&&<RemovalBasisSelect eligibility={data.removalEligibility} courseCode={course} termId={term} value={reasonType} onChange={setReasonType} error={fieldErrors.reasonType} disabled={busy}/>}
    </div>
    {type==='mandatory-removal'&&!mandatoryCourses.length&&<p className="advisee-inline-note" role="status"><span aria-hidden="true">i</span>No mandatory courses are recorded for this student, so there is nothing to remove.</p>}
    {type==='extra-hours'&&(!term?<div className="advisee-course-placeholder"><span aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/></svg></span><div><b>Choose a term first</b><p>The courses available for extra hours appear once a term is selected.</p></div></div>
    :<section className="advisee-course-picker" aria-labelledby="advisee-course-picker-title">
      <header><div><h4 id="advisee-course-picker-title">Courses</h4><p>Select the courses the extra hours are for.</p></div><div className="advisee-price-chips"><span>Repeated · EGP 1,000 / hour</span><span>New · EGP 800 / hour</span></div></header>
      {data.remaining.length?<div className="advisee-course-grid">{data.remaining.map(c=>{const id=code(c);const hours=data.courses.find(x=>x.code===id)?.creditHours??c.creditHours;const checked=selected.includes(id);return <label className={`advisee-course-option${checked?' is-checked':''}`} key={id}><input type="checkbox" name="courses" aria-invalid={Boolean(fieldErrors.courses)} aria-describedby={fieldErrors.courses?'request-courses-error':undefined} checked={checked} onChange={e=>setSelected(e.target.checked?[...selected,id]:selected.filter(x=>x!==id))}/><span className="advisee-course-copy"><b>{id}</b><span>{c.name||c.title||'Course title unavailable'}</span></span>{hours!=null&&<span className="advisee-course-hours">{hours} h</span>}</label>;})}</div>:<p className="advisee-inline-note"><span aria-hidden="true">i</span>No remaining courses are available for extra hours.</p>}
      {fieldErrors.courses&&<p id="request-courses-error" className="advising-field-error" role="alert">{fieldErrors.courses}</p>}
      <div className="advisee-course-total" role="status"><span>{selected.length} {selected.length===1?'course':'courses'} selected</span><b>{selected.reduce((total,selectedCode)=>total+(data.courses.find(c=>c.code===selectedCode)?.creditHours||0),0)} requested hours</b></div>
    </section>)}
    <label className="form-field">Reason<textarea name="reason" aria-invalid={Boolean(fieldErrors.reason)} aria-describedby={fieldErrors.reason?'request-reason-error':undefined} rows={4} placeholder={type==='exit-exam'?'Explain why this failed course cannot fit in the next Winter, Spring or Summer term…':'Explain the reason for this request…'} minLength={5} maxLength={2000} required value={reason} onChange={e=>setReason(e.target.value)}/><span className="advisee-char-count" aria-hidden="true">{reason.length} / 2000</span>{fieldErrors.reason&&<span id="request-reason-error" className="advising-field-error" role="alert">{fieldErrors.reason}</span>}</label>
    <div className="advising-request-submit"><button className="action-submit" disabled={busy||(type==='mandatory-removal'&&!mandatoryCourses.length)} aria-describedby={requestFeedback?'request-feedback':undefined}>{busy?'Sending…':'Send request'}</button>{!enhanced&&requestFeedback&&<p id="request-feedback" role={requestFeedback.ok?'status':'alert'} className={`notice ${requestFeedback.ok?'success-notice':'error-notice'}`}>{requestFeedback.message}</p>}</div>
  </form>}
  <section className="advisor-request-history advisee-history">
    <button type="button" className="advisor-history-toggle" aria-expanded={requestHistoryOpen} onClick={()=>setRequestHistoryOpen(open=>!open)}>
      <span className="advisee-history-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5M12 7v5l3 2"/></svg></span>
      <span className="advisee-history-title"><b>Request history</b><small>{section[1]} requests for this student</small></span>
      <span className="advisee-history-count">{requestHistory.length}</span>
      <span className={`advisor-history-chevron${requestHistoryOpen?' expanded':''}`} aria-hidden="true"></span>
    </button>
    {requestHistoryOpen&&<div className="advisor-request-history-list">{!requestHistory.length?<div className="advisor-history-empty"><span aria-hidden="true">i</span><div><b>No requests yet</b><p>No {section[1].toLowerCase()} requests have been submitted for this student.</p></div></div>:requestHistory.map(r=>{const tone=scheduleStatusTone(r.status);const subject=courseCode=>data.courses.find(c=>String(c.code).replace(/\s/g,'').toUpperCase()===String(courseCode||'').replace(/\s/g,'').toUpperCase());return <article className={`advisor-request-history-card advisee-history-card tone-${tone}`} key={r._id}>
      <header><div><b>{r.courseCode?`${r.courseCode}${subject(r.courseCode)?.name?` · ${subject(r.courseCode).name}`:''}`:section[1]}</b><small>{r.createdAt?`Submitted ${new Date(r.createdAt).toLocaleString()}`:'Submission date unavailable'}</small></div><span className={`admin-directory-badge ${tone}`}>{String(r.status||'—').replace(/^\w/,c=>c.toUpperCase())}</span></header>
      <dl className="advisee-history-facts">
        <div><dt>Term</dt><dd>{r.term?.season?[r.term.season,r.term.academicYear].filter(Boolean).join(' '):'Not recorded'}</dd></div>
        {r.reasonType&&<div><dt>Removal basis</dt><dd>{({'first-makeup':'First makeup eligibility','second-makeup':'Second makeup eligibility','completed-hours':'Completed more than 157 hours','restricted-pair':'Restricted course pair','deferral-157-hours':'Completed more than 157 hours','deferral-restricted-courses':'Restricted course pair'})[r.reasonType]||r.reasonType}</dd></div>}
        {r.requestedHours!=null&&<div><dt>Requested hours</dt><dd>{r.requestedHours} hours</dd></div>}
        {r.totalHours!=null&&<div><dt>Total after request</dt><dd>{r.totalHours} hours</dd></div>}
        {r.feeEGP!=null&&<div><dt>Estimated fee</dt><dd>EGP {r.feeEGP}</dd></div>}
      </dl>
      {r.type==='extra-hours'&&<div className="advisee-history-courses"><span>Requested courses</span>{r.courses?.length?<ul>{r.courses.map((item,index)=><li key={`${item.code}-${index}`}><b>{item.code}</b>{subject(item.code)?.name?<span>{subject(item.code).name}</span>:null}{item.hours!=null&&<em>{item.hours} h{item.repeated?' · repeated':''}</em>}</li>)}</ul>:<p>Course details were not recorded for this request.</p>}</div>}
      <div className="advisor-request-history-reason"><span>Reason</span><p>{r.reason||'No reason provided.'}</p></div>
      {r.type==='exit-exam'&&r.placementEvidence?.explanation&&<div className="advisor-request-history-reason"><span>Placement assessment</span><p>{r.placementEvidence.explanation}</p></div>}
      {(r.decisionNote||r.decidedAt)&&<div className="advisor-request-history-response"><span>Coordinator response</span><p>{r.decisionNote||'No response note was added.'}{r.decidedAt?` · ${new Date(r.decidedAt).toLocaleString()}`:''}</p></div>}
      {r.type==='extra-hours'&&r.status==='pending'&&<button type="button" className="secondary-button advisee-history-withdraw" disabled={busy} onClick={()=>askConfirmation('Are you sure you want to withdraw this extra-hours request?',()=>run(async()=>{await call(`/requests/${r._id}/withdraw`,'POST');await load();},'Extra-hours request withdrawn.'))}>Withdraw request</button>}
    </article>;})}</div>}
  </section>
</div>}{tab==='plans'&&<div className="advising-panel gp-panel">
  <ol className="gp-flow" aria-label={`Graduation plan progress: ${planStage} of 3 steps completed`}>
    {['Place every course','Save a private draft','Submit for review'].map((stage,index)=>{const state=index<planStage?'done':index===planStage?'current':'upcoming';return <li className={`gp-flow-step is-${state}`} key={stage} aria-current={state==='current'?'step':undefined}>
      <span className="gp-flow-mark" aria-hidden="true">{state==='done'?<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>:index+1}</span>
      <b>{stage}</b>
      <small>{state==='done'?'Completed':state==='current'?'Next step':'Upcoming'}</small>
    </li>;})}
  </ol>

  <section className="gp-section" aria-labelledby="gp-saved-title">
    <header className="gp-section-head">
      <div><h3 id="gp-saved-title">Saved plans</h3><span className="gp-count">{data.plans.length}</span></div>
      {!editorOpen&&<button type="button" className="action-submit gp-new" disabled={busy} onClick={()=>openDraft()}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>New draft</button>}
    </header>
    {!data.plans.length?<div className="gp-empty"><span aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4h6l1 2h3v15H5V6h3z"/><path d="M9 12h6M9 16h4"/></svg></span><div><b>No graduation plans yet</b><p>Start a draft to place this student’s {data.remaining.length} remaining {data.remaining.length===1?'course':'courses'} into upcoming terms.</p></div></div>
    :<div className="gp-plans">{data.plans.map(p=>{
      const placed=Object.fromEntries(p.assignments.map(a=>[a.code,a.term]));
      const check=graduationIssues(data,placed);
      const meta=planStatus(p.status);
      const byTerm=data.terms.map(t=>({term:t,codes:p.assignments.filter(a=>String(a.term)===String(t._id)).map(a=>a.code)}));
      const editing=editorOpen&&plan?._id===p._id;
      const issueCount=Object.keys(check.fields).length+check.termErrors.length;
      return <article className={`gp-plan tone-${meta.tone}${editing?' is-editing':''}`} key={p._id}>
        <header>
          <div className="gp-plan-title"><span className={`admin-directory-badge ${meta.tone}`}>{meta.label}</span><small>{p.assignments.length} of {data.remaining.length} courses placed{p.updatedAt?` · Updated ${new Date(p.updatedAt).toLocaleDateString()}`:''}</small></div>
          {p.status==='draft'?<div className="gp-plan-actions">
            <button type="button" className="quiet-button gp-danger" disabled={busy} onClick={()=>askConfirmation('Are you sure you want to delete this draft graduation plan?',()=>run(async()=>{await call(`/plans/${p._id}`,'DELETE');setData(previous=>({...previous,plans:previous.plans.filter(saved=>saved._id!==p._id)}));if(plan?._id===p._id)closeDraft();},'Draft deleted successfully.'))}>Delete</button>
            <button type="button" className="secondary-button" disabled={busy||editing} onClick={()=>openDraft(p)}>{editing?'Editing…':'Edit'}</button>
            <button type="button" className="action-submit" disabled={busy||!check.valid||editing} title={check.valid?'Submit this plan to the Coordinator':'Resolve the issues in this draft before submitting'} onClick={()=>askConfirmation('Are you sure you want to submit this graduation plan? It will be locked while the Coordinator reviews it.',()=>run(async()=>{const result=await call(`/plans/${p._id}/submit`,'POST');setData(previous=>({...previous,plans:previous.plans.map(saved=>saved._id===p._id?result.plan:saved)}));if(plan?._id===p._id)closeDraft();},'Plan submitted successfully.'))}>Submit</button>
          </div>:<span className="gp-locked"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>Locked</span>}
        </header>
        <div className="gp-plan-terms">{byTerm.map(({term:t,codes})=><div key={t._id}><span>{t.season} {t.academicYear}</span>{codes.length?<ul>{codes.map(c=><li key={c}>{c}</li>)}</ul>:<em>No courses</em>}</div>)}</div>
        {p.status==='draft'&&!check.valid&&<p className="gp-plan-hint"><span aria-hidden="true">!</span>{issueCount} {issueCount===1?'issue':'issues'} to resolve before this draft can be submitted. Open it with Edit to see them.</p>}
        {p.decisionNote&&<div className="gp-plan-note"><span>Coordinator response</span><p>{p.decisionNote}</p></div>}
      </article>;
    })}</div>}
  </section>

  {editorOpen&&<form ref={draftEditor} tabIndex={-1} className="gp-editor" noValidate onSubmit={e=>{e.preventDefault();if(busy)return;askConfirmation(plan?'Are you sure you want to save these graduation plan changes?':'Are you sure you want to save this graduation plan?',()=>{setDraftSaveAttempted(true);setPlanFeedback('');run(async()=>{const result=await call(plan?`/plans/${plan._id}`:'/plans',plan?'PATCH':'POST',{assignments:Object.entries(assignments).filter(([,t])=>t).map(([code,term])=>({code,term}))});setData(previous=>({...previous,plans:[result.plan,...previous.plans.filter(saved=>saved._id!==result.plan._id)]}));closeDraft();},'Draft saved successfully.');});}}>
    <header className="gp-editor-head">
      <div><span className="gp-kicker">{plan?'EDITING DRAFT':'NEW DRAFT'}</span><h3>Place the remaining courses</h3></div>
      <button type="button" className="gp-close" aria-label="Close the draft editor" disabled={busy} onClick={()=>{if(draftDirty)askConfirmation('Discard the unsaved changes to this draft?',closeDraft);else closeDraft();}}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    </header>

    <div className="gp-terms">{data.terms.map((t,i)=>{const total=draftIssues.totals[i];const limit=data.limits?.[i];const over=Number.isFinite(limit)&&total>limit;return <div className={`gp-term${over?' is-over':''}`} key={t._id}>
      <div className="gp-term-top"><b>{t.season}</b><small>{t.academicYear}</small></div>
      <div className="gp-term-hours"><strong>{total}</strong><span>/ {Number.isFinite(limit)?limit:'—'} hours</span></div>
      <span className="gp-meter" aria-hidden="true"><i style={{width:`${Number.isFinite(limit)&&limit>0?Math.min(100,total/limit*100):0}%`}}/></span>
      {over&&<small className="gp-term-warn">Over the limit by {total-limit} {total-limit===1?'hour':'hours'}</small>}
    </div>;})}</div>
    {draftIssues.termErrors.filter(m=>!/exceeds/.test(m)).map(message=><p key={message} className="advising-field-error" role="alert">{message}</p>)}

    <div className="gp-progress" role="status"><span><b>{placedCount}</b> of {data.remaining.length} courses placed</span><span className="gp-meter is-wide" aria-hidden="true"><i style={{width:`${data.remaining.length?placedCount/data.remaining.length*100:0}%`}}/></span></div>
    {(data.approvedExitCodes||[]).length>0&&<p className="advisee-inline-note"><span aria-hidden="true">i</span>Approved exit exam: {data.approvedExitCodes.join(', ')}. That course may be left unplaced if it is the only one.</p>}

    <ul className="gp-courses">{data.remaining.map(c=>{
      const id=code(c);
      const subject=data.courses.find(item=>item.code.replace(/\s/g,'').toUpperCase()===id.replace(/\s/g,'').toUpperCase());
      const offeredTerms=data.terms.filter(t=>subject?.offeringSeasons?.some(season=>season.toLowerCase()===t.season.toLowerCase()));
      const assignedTerm=assignments[id]||'';
      const unavailableAssignment=assignedTerm&&!offeredTerms.some(t=>String(t._id)===String(assignedTerm));
      const errors=visibleCourseErrors(id);
      const state=errors.length||unavailableAssignment||!offeredTerms.length?'error':assignedTerm?'ok':'idle';
      const fieldId=`plan-course-${id.replace(/\s/g,'')}`;
      return <li className={`gp-course is-${state}`} key={id}>
        <span className="gp-course-state" aria-hidden="true">{state==='ok'?'✓':state==='error'?'!':''}</span>
        <div className="gp-course-copy"><label htmlFor={`${fieldId}-select`}><b>{id}</b><span>{c.name||c.title||'Course title unavailable'}</span></label><small>{subject?.creditHours!=null?`${subject.creditHours} credit hours`:'Credit hours unavailable'}{subject?.prerequisites?.length?` · Requires ${subject.prerequisites.join(', ')}`:''}</small>
          <span id={fieldId} className="gp-course-errors">{!offeredTerms.length&&<span>Not offered in any upcoming term. Contact the Coordinator.</span>}{errors.map(m=><span key={m}>{m}</span>)}</span></div>
        <select id={`${fieldId}-select`} aria-invalid={Boolean(unavailableAssignment)||errors.length>0} aria-describedby={fieldId} disabled={busy||!offeredTerms.length} value={assignedTerm} onChange={e=>{setPlanFeedback('');setAssignments({...assignments,[id]:e.target.value});}}><option value="">Not placed</option>{unavailableAssignment&&<option value={assignedTerm} disabled>Previous term unavailable — choose again</option>}{offeredTerms.map(t=><option key={t._id} value={t._id}>{t.season} {t.academicYear}</option>)}</select>
      </li>;
    })}</ul>

    <footer className="gp-editor-foot">
      <span className={`gp-readiness${draftIssues.valid?' is-ready':''}`}>{draftIssues.valid?'Ready to submit after saving':`${draftIssueCount} ${draftIssueCount===1?'issue':'issues'} left — you can still save the draft`}</span>
      <div><button type="button" className="secondary-button" disabled={busy} onClick={()=>{if(draftDirty)askConfirmation('Discard the unsaved changes to this draft?',closeDraft);else closeDraft();}}>Cancel</button><button type="submit" className="action-submit" disabled={busy||!draftDirty}>{busy?'Saving…':plan?'Save changes':'Save draft'}</button></div>
    </footer>
  </form>}
</div>}</>}</>;

 if(enhanced){
  const chosen=students.find(s=>String(s.id||s._id)===student);
  const nameOf=s=>s.fullName||s.name||'Student';
  return <section className="eh-page advisor-student-workspace">
   <PageHead title={plansMode?'Advisee graduation plans':'Advisee requests'}/>
   {/* While an advisee is open, the search and the list step aside so the advisee's page uses the full width. */}
   <SearchBar className={`eh-sb-collapsible${chosen?' is-hidden':''}`} value={studentSearch} onChange={setStudentSearch} ariaLabel="Search assigned advisees" placeholder="Search by student ID, full name, GUC email or major"/>
   <Directory label="Assigned advisees" className="eh-workspace eh-advisee-focus" head={studentsLoading?'Loading your students…':`${visibleStudents.length} ${visibleStudents.length===1?'student':'students'}`} note={`${students.length} assigned`} loading={studentsLoading} loadingLabel="Loading your students…" error={studentsError} onRetry={()=>setReloadStudents(n=>n+1)} empty={studentSearch?`No assigned advisees match “${studentSearch}”.`:'No assigned advisees.'}
    columns={['Student','Student ID','Major','Semester','Workflow status']}
    rows={visibleStudents.map(s=>({id:String(s.id||s._id),name:nameOf(s),sub:[s.studentId||'—',s.major||'—',`Sem ${s.currentSemester??'—'}`].join(' · '),disabled:busy,cells:[s.studentId||'—',s.major||'—',s.currentSemester??'—'],badge:[s.workflowStatus||s.scheduleStatus||'—',scheduleStatusTone(s.workflowStatus||s.scheduleStatus)]}))}
    selectedId={student} onSelect={row=>chooseStudent(row.id)} onDeselect={()=>{if(!busy){setStudent('');setData(null);}}} detailLabel={plansMode?'Advisee graduation plans':'Advisee requests'}
    detail={chosen&&<>
     <DetailHead name={nameOf(chosen)} kicker="SELECTED ADVISEE" sub={[chosen.studentId,chosen.studentEmail||chosen.email,chosen.major].filter(Boolean).join(' · ')} onClose={()=>{if(!busy){setStudent('');setData(null);}}}/>
     <div className="admin-directory-content">{workspace}</div>
    </>}/>
   {confirmation&&<AccountStatusConfirmation message={confirmation.message} dismissLabel="Close confirmation" onCancel={()=>setConfirmation(null)} onConfirm={()=>{const action=confirmation.action;setConfirmation(null);action?.();}}/>}
   {toast&&(toast.kind==='error'?<ErrorDialog key={toast.stamp} message={toast.message} onClose={()=>setToast(null)}/>:createPortal(<LoginSuccessToast key={toast.stamp} message={toast.message} dismissLabel="Dismiss message" onDismiss={()=>setToast(null)}/>,document.body))}
  </section>;
 }

 return <section className="feature-view advisor-student-workspace"><div className="feature-view-head"><div><div className="breadcrumb">University services <span>›</span> Advising</div><h1>{plansMode?'Advisee graduation plans':'Advisee requests'}</h1><p className="advisor-page-intro">{plansMode?'Choose an assigned advisee to manage a graduation plan.':'Choose an assigned advisee to submit course requests.'}</p></div></div><section className="advising-student-picker" aria-label="My advising students"><div className="advising-student-picker-head"><div><h2>Assigned advisees</h2><p>Choose a student to manage their academic requests and graduation plans.</p></div><span className="status-chip">{students.length} assigned</span></div>{studentsLoading?<p role="status">Loading your students…</p>:studentsError?<div className="notice error-notice" role="alert"><p>{studentsError}</p><button className="quiet-button" onClick={()=>setReloadStudents(n=>n+1)}>Try again</button></div>:<div className="advisor-advisee-search"><label htmlFor="advisor-advisee-search">Search assigned advisees</label><form className="advisor-advisee-search-row" onSubmit={event=>{event.preventDefault();setStudentsOpen(true);}}><div className="advisor-advisee-combobox" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setStudentsOpen(false);}}><input id="advisor-advisee-search" type="search" role="combobox" aria-autocomplete="list" aria-expanded={studentsOpen} aria-controls="advisor-advisee-options" value={studentSearch} onFocus={()=>setStudentsOpen(true)} onChange={e=>{setStudentSearch(e.target.value);setStudentsOpen(true);}} onKeyDown={e=>{if(e.key==='Escape')setStudentsOpen(false);if(e.key==='ArrowDown')setStudentsOpen(true);}} placeholder="Search by student name, ID, email or major"/><span className="advisor-advisee-match-count">{visibleStudents.length} matching</span>{studentsOpen&&<div className="advisor-advisee-options" id="advisor-advisee-options" role="listbox">{visibleStudents.length?visibleStudents.map(s=>{const id=String(s.id||s._id);return <button type="button" role="option" aria-selected={student===id} className={`advisor-advisee-option${student===id?' selected':''}`} key={id} disabled={busy} onClick={()=>{setStudentSearch(s.fullName||s.name||'');setStudentsOpen(false);chooseStudent(id);}}><span className="advising-student-avatar" aria-hidden="true">{(s.fullName||s.name||'?').split(/\s+/).slice(0,2).map(n=>n[0]).join('')}</span><span className="advising-student-info"><b>{s.fullName||s.name||'Student'}</b><small>{s.studentId}{s.studentEmail||s.email?` · ${s.studentEmail||s.email}`:''}{s.major?` · ${s.major}`:''}</small></span>{student===id&&<span className="advising-student-selected">Selected</span>}</button>;}):<p className="advisor-advisee-no-results">No assigned advisees match “{studentSearch}”.</p>}</div>}</div><button type="submit" className="action-submit advisor-advisee-search-button" disabled={busy}>Search</button></form></div>}</section>{workspace}{confirmation&&<div className="advisor-confirm-backdrop"><section className="advisor-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="advisor-confirm-title"><button type="button" className="advisor-confirm-x" aria-label="Close confirmation" onClick={()=>setConfirmation(null)}>&times;</button><span className="advisor-confirm-kicker">CONFIRM ACTION</span><h2 id="advisor-confirm-title">Confirm this action?</h2><p>{confirmation.message}</p><div className="advisor-confirm-actions"><button type="button" className="secondary-button" onClick={()=>setConfirmation(null)}>No</button><button type="button" className="action-submit" onClick={()=>{const action=confirmation.action;setConfirmation(null);action?.();}}>Yes</button></div></section></div>}{toast&&<div key={toast.stamp} className={`advisor-toast ${toast.kind}`} role={toast.kind==='error'?'alert':'status'}><span aria-hidden="true">{toast.kind==='error'?'!':<>&#10003;</>}</span><b>{toast.message}</b><button type="button" aria-label="Dismiss message" onClick={()=>setToast(null)}>&times;</button></div>}</section>;
}