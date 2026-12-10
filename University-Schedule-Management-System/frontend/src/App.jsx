import { AdvisorWorkspace } from './AdvisingStudentList.jsx';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import WorkspaceSidebar from './WorkspaceSidebar.jsx';
import WorkspaceAccountControls from './WorkspaceAccountControls.jsx';
import useUnreadNotificationCount from './useUnreadNotificationCount.js';
import UnifyLogo from './UnifyLogo.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import SignOutConfirmation from './SignOutConfirmation.jsx';
import { ClearActionProvider } from './ClearButton.jsx';
import OverviewPage from './OverviewPage.jsx';
import AccountManagementPage from './AccountManagementPage.jsx';
import AdvisorManagementPage from './AdvisorManagementPage.jsx';
import CoursesTermsPage from './CoursesTermsPage.jsx';
import {termDateFields,academicYearBounds,validateTermDates} from './termDates.js';
import workspaceFeatures from './workspaceFeatures.js';
import {commonFeatures,dashboards,normalizeRole,roleNames} from './features.js';
import NotificationsPage from './NotificationsPage.jsx';
import MandatoryCoursesPage from './MandatoryCoursesPage.jsx';
import FilteredAdvisingStudentList from './FilteredAdvisingStudentList.jsx';
import TranscriptPage from './TranscriptPage.jsx';
import AcademicHistoryPage from './AcademicHistoryPage.jsx';
import WalletPage from './WalletPage.jsx';
import ApprovedExtraHoursPage from './ApprovedExtraHoursPage.jsx';
import ExtraHoursPaymentHistoryPage from './ExtraHoursPaymentHistoryPage.jsx';
import ExtraHoursRequestHistoryPage from './ExtraHoursRequestHistoryPage.jsx';
import AcceptedGraduationPlanPage from './AcceptedGraduationPlanPage.jsx';
import MyExitExamRequestsPage from './MyExitExamRequestsPage.jsx';
import SwapPage from './SwapPage.jsx';
import AssignedAdvisorPage from './AssignedAdvisorPage.jsx';
import StudentDirectory from './StudentDirectory.jsx';
import AdministratorStudentDirectory from './AdministratorStudentDirectory.jsx';
import ScheduleTemplatesPage from './ScheduleTemplatesPage.jsx';
import AssignGroupForm from './AssignGroupForm.jsx';
import SchedulingPreferencesPage from './SchedulingPreferencesPage.jsx';
import SchedulePlannerPage from './SchedulePlannerPage.jsx';
import { requestLeave } from './leaveGuard.js';
import { SectionHelpContext, sectionHelpFor } from './sectionHelp.jsx';
import RegisteredCoursesPage from './RegisteredCoursesPage.jsx';
import SubmittedPreferencesPage from './SubmittedPreferencesPage.jsx';
import ScheduleDraftPreferencesPage from './ScheduleDraftPreferencesPage.jsx';
import ProfilePage from './ProfilePage.jsx';
import ExtraHoursFinancialRecordsPage from './Extrahoursfinancialrecordspage.jsx';
import ScheduleActivityHistoryPage from './ScheduleActivityHistoryPage.jsx';

import StudentScheduleListPage from './StudentScheduleListPage.jsx';
import ProcessedSchedulePage from './ProcessedSchedulePage.jsx';
import { ViewExamsButton } from './MyExamsWindow.jsx';

import PendingWorkPage from './PendingWorkPage.jsx';
import AdvisingSlotChangeRequests from './AdvisingSlotChangeRequests.jsx';
import AdvisingSummaryPage from './AdvisingSummaryPage.jsx';
import CalendarSyncPage from './Calendarsyncpage.jsx';
import AdvisingScheduleBuilderPage from './AdvisingScheduleBuilderPage.jsx';
import SubmittedGraduationPlansPage from './SubmittedGraduationPlansPage.jsx';
import StudentSlotChangePage from './StudentSlotChangePage.jsx';
import MandatoryCoursesHubPage from './MandatoryCoursesHubPage.jsx';
import TabHub from './TabHub.jsx';
import GraduationPlansPage from './GraduationPlansPage.jsx';
import ExitExamRequestsPage from './ExitExamRequestsPage.jsx';
import './role-header-typography.css';
import ExtraHoursPage from './ExtraHoursPage.jsx';
import BachelorProjectPage from './BachelorProjectPage.jsx';

import LoginStage, { skipOpening } from './LoginStage.jsx';
import { isDuplicateTab } from './tabSession.js';
import EnhancedHub from './EnhancedHub.jsx';
import { EnhancedContext, useEnhanced } from './Enhanced.jsx';
import { STANDALONE, enhancedAddress, hubAddress, parseHub } from './hubs.js';
import ClubsAdminPage from './ClubsAdminPage.jsx';
import ClubsStudentPage from './ClubsStudentPage.jsx';
import StudyPlannerPage from './StudyPlannerPage.jsx';
import StudyPlannerInsightsPage from './StudyPlannerInsightsPage.jsx';
import ExamSchedulingPage from './ExamSchedulingPage.jsx';
import OtpInput, {OTP_LENGTH} from './OtpInput.jsx';
import AdvisingMeetingsStudentPage from './AdvisingMeetingsStudentPage.jsx';
import AdvisingMeetingsAdvisorPage from './AdvisingMeetingsAdvisorPage.jsx';
import CoordinatorAdvisingMeetingsPage from './CoordinatorAdvisingMeetingsPage.jsx';
import MeetingReminder from './MeetingReminder.jsx';

// Clear credentials saved before sign-in became scoped to each browser tab.
localStorage.removeItem('ussmToken');
localStorage.removeItem('ussmUser');
const fmt=value=>JSON.stringify(value,null,2);
const titleCase=value=>String(value).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
const friendlyField=value=>String(value).replace(/MongoDB/gi,'').replace(/\(JSON array\)/gi,'').replace(/\(comma-separated\)/gi,'').replace(/\s+/g,' ').trim().replace(/\s*\(optional\)/gi,'');
function savedUser(){try{return JSON.parse(sessionStorage.getItem('ussmUser')||'null')}catch{return null}}
function fieldInitial(field,user){if(field.defaultUserId)return user?.studentId||user?.email||user?.id||'';if(field.defaultUserEmail)return user?.email||'';if(field.default!==undefined)return field.default;if(field.type==='checkbox')return false;if(field.type==='sessions')return [{...emptySession}];return '';}
function responseRows(data){if(Array.isArray(data))return data; if(!data||typeof data!=='object')return null;const found=Object.entries(data).find(([,value])=>Array.isArray(value)&&value.length);return found?found[1]:null;}
function readable(value){if(value===null||value===undefined||value==='')return '—';if(typeof value==='boolean')return value?'Yes':'No';if(Array.isArray(value))return value.map(readable).join(', ');if(typeof value==='object')return Object.entries(value).map(([key,item])=>`${titleCase(key)}: ${readable(item)}`).join(' · ');return String(value);}
function DataValue({label,value}){if(Array.isArray(value))return <section className="data-card" key={label}><h3>{titleCase(label)}</h3>{value.length?<ul className="result-list">{value.map((item,index)=><li key={item?.id||item?._id||index}>{item&&typeof item==='object'?<DataValue label={item.name||item.title||`Item ${index+1}`} value={item}/>:readable(item)}</li>)}</ul>:<p className="muted">Nothing to show yet.</p>}</section>;if(value&&typeof value==='object')return <section className="data-card" key={label}><h3>{titleCase(label)}</h3><div className="data-cards">{Object.entries(value).map(([key,nested])=><DataValue key={key} label={key} value={nested}/>)}</div></section>;return <div className="data-card data-pair" key={label}><span>{titleCase(label)}</span><b>{readable(value)}</b></div>}
function friendlyError(result){const data=result.data;const message=typeof data==='string'?data:data?.message||data?.error||'Please try again.';if(result.status===403&&/schedule has not been finalized/i.test(message))return 'Your schedule is not available yet. It will appear here once it has been finalized.';if(result.status===401)return 'Your session has expired. Please sign in again.';if(result.status===404)return message&&message!=='Not Found'&&message!=='Please try again.'?message:'We couldn’t find that information. Check the details and try again.';return message;}
function ResultPanel({ result, onPrint, showPrint = true }) {
  if (!result) return null;
  if (!result.ok)
    return (
      <div className="notice error-notice" role="alert">
        <span className="notice-icon">!</span>
        <div>
          <b>We couldn’t complete that request</b>
          <p>{friendlyError(result)}</p>
          {Array.isArray(result.data?.missingColumns) && (
            <p>Missing column(s): {result.data.missingColumns.join(', ')}</p>
          )}
          {Array.isArray(result.data?.rowErrors) && (
            <ul className="result-list">
              {result.data.rowErrors.slice(0, 50).map((item, i) => (
                <li key={i}>
                  Row {item.row}
                  {item.code ? ` (${item.code})` : ''}:{' '}
                  {(item.errors || []).join('; ')}
                </li>
              ))}
            </ul>
          )}
          {Array.isArray(result.data?.errors) && result.data.errors.length > 0 && (
            <section aria-label="Validation details">
              <b>Offerings that need attention</b>
              <ul className="result-list">
                {result.data.errors.map((item, i) => (
                  <li key={item.offeringId || i}>
                    {typeof item === 'string' ? item : <>
                      <b>{item.courseCode || 'Offering'}</b>
                      {Array.isArray(item.problems) && (
                        <ul className="result-list">
                          {item.problems.map((problem, problemIndex) => (
                            <li key={problemIndex}>{problem}</li>
                          ))}
                        </ul>
                      )}
                    </>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    );

  const rows = responseRows(result.data);
  const cols = rows?.length
    ? [...new Set(rows.flatMap((row) => (row && typeof row === 'object' ? Object.keys(row) : ['value'])))]
    : [];
  const message =
    result.successMessage ||
    (result.data &&
      typeof result.data === 'object' &&
      (result.data.message || result.data.notice));
  const advisor = result.data?.advisor;
  const advisorName = advisor?.name || advisor?.fullName;

  return (
    <section className="result-panel" aria-live="polite">
      {message && (
        <div className="notice success-notice">
          <span className="notice-icon">✓</span>
          <div>
            <b>{message}</b>
            {advisorName && <p>Advisor: {advisorName}</p>}
          </div>
        </div>
      )}
      {result.downloaded ? (
        <div className="notice success-notice">
          <span className="notice-icon">✓</span>
          <div>Your file has been downloaded.</div>
        </div>
      ) : null}

      {rows?.length ? (
        <>
          {result.data &&
            typeof result.data === 'object' &&
            !Array.isArray(result.data) && (
              <div className="data-cards">
                {Object.entries(result.data)
                  .filter(
                    ([key, value]) =>
                      !['message', 'notice', 'success'].includes(key) &&
                      (value === null || typeof value !== 'object')
                  )
                  .map(([key, value]) => (
                    <DataValue key={key} label={key} value={value} />
                  ))}
              </div>
            )}
          <div className="result-heading">
            <h3>Results</h3>
            <span>
              {rows.length} {rows.length === 1 ? 'item' : 'items'}
            </span>
            {showPrint && onPrint && (
              <button type="button" className="quiet-button" onClick={onPrint}>
                Print or save
              </button>
            )}
          </div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {cols.map((col) => (
                    <th key={col}>{titleCase(col)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row?.id || row?._id || index}>
                    {cols.map((col) => (
                      <td key={col}>
                        {readable(row && typeof row === 'object' ? row[col] : row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : !message && !result.downloaded && result.data && typeof result.data === 'object' ? (
        <div className="data-cards">
          {Object.entries(result.data)
            .filter(([key]) => !['message', 'notice', 'success'].includes(key))
            .map(([key, value]) => (
              <DataValue key={key} label={key} value={value} />
            ))}
        </div>
      ) : !message && !result.downloaded && typeof result.data === 'string' ? (
        <div className="notice success-notice">
          <span className="notice-icon">✓</span>
          <div>{result.data}</div>
        </div>
      ) : null}
    </section>
  );
}

const emptySession={courseCode:'',courseName:'',activityType:'lecture',groupNumber:'',day:'Sunday',startTime:'',endTime:'',room:''};
const sessionDays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function SessionsEditor({field,value,onChange,base,token}){
 const rows=Array.isArray(value)&&value.length?value:[{...emptySession}];
 const [courses,setCourses]=useState([]);
 useEffect(()=>{let live=true;fetch(`${base.replace(/\/$/,'')}/api/courses`,{headers:token?{Authorization:`Bearer ${token}`}:{}}).then(r=>r.json()).then(d=>{if(live)setCourses(Array.isArray(d.courses)?d.courses:[]);}).catch(()=>{});return()=>{live=false;};},[base,token]);
 const chooseCourse=(i,code)=>{const c=courses.find(x=>x.code===code);onChange(rows.map((r,j)=>j===i?{...r,courseCode:c?c.code:'',courseName:c?c.name:''}:r));};
 const set=(i,key,v)=>onChange(rows.map((r,j)=>j===i?{...r,[key]:v}:r));
 const input=(i,key,label,type='text')=><label className="form-field"><span>{label}</span><input type={type} required value={rows[i][key]} onChange={e=>set(i,key,e.target.value)}/></label>;
 const course=(i,key,label)=>courses.length?<label className="form-field"><span>{label}</span><select required value={rows[i].courseCode} onChange={e=>chooseCourse(i,e.target.value)}><option value="">Choose a course</option>{courses.map(c=><option key={c.code} value={c.code}>{key==='courseCode'?c.code:c.name}</option>)}</select></label>:input(i,key,label);
 const pick=(i,key,label,options)=><label className="form-field"><span>{label}</span><select required value={rows[i][key]} onChange={e=>set(i,key,e.target.value)}>{options.map(o=><option key={o} value={o}>{titleCase(o)}</option>)}</select></label>;
 return <div className="form-field span-2"><span>{friendlyField(field.label)}</span>
  {rows.map((row,i)=><div key={i} className="action-card" style={{padding:16,margin:'8px 0'}}>
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10}}><b>Session {i+1}</b><span style={{display:'flex',gap:8}}>
    <button type="button" className="secondary-button" onClick={()=>onChange([...rows.slice(0,i+1),{...row},...rows.slice(i+1)])}>Duplicate</button>
    <button type="button" className="secondary-button" disabled={rows.length===1} onClick={()=>onChange(rows.filter((_,j)=>j!==i))}>Remove</button></span></div>
   <div className="field-grid">
    {course(i,'courseCode','Course code')}{course(i,'courseName','Course name')}
    {pick(i,'activityType','Activity type',['lecture','tutorial','lab'])}{input(i,'groupNumber','Group number')}
    {pick(i,'day','Day',sessionDays)}{input(i,'room','Room')}
    {input(i,'startTime','Start time','time')}{input(i,'endTime','End time','time')}
   </div></div>)}
  <button type="button" className="secondary-button" style={{justifySelf:'start'}} onClick={()=>onChange([...rows,{...emptySession}])}>+ Add session</button></div>;
}

// A field whose choices are loaded from the API (e.g. eligible swap groups, open swap requests).
// field.optionsFrom = { path, map: (data) => [{ value, label }] }; field.multi lets several be ticked.
// The chosen value is kept as a comma-separated string, which the form already turns into an array.
function DynamicOptionsField({field,value,onChange,base,token,reloadKey}){
  const [state,setState]=useState({loading:true,options:[],error:'',note:''});
  useEffect(()=>{
    let live=true;
    setState(old=>({...old,loading:true,error:''}));
    fetch(`${base.replace(/\/$/,'')}${field.optionsFrom.path}`,{headers:token?{Authorization:`Bearer ${token}`}:{}})
      .then(async r=>{const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.message||d.error||'Could not load the choices');return d;})
      .then(d=>{if(live)setState({loading:false,options:field.optionsFrom.map(d)||[],error:'',note:d.message||''});})
      .catch(e=>{if(live)setState({loading:false,options:[],error:e.message,note:''});});
    return()=>{live=false;};
  },[base,token,field.optionsFrom,reloadKey]);
  const label=<span>{friendlyField(field.label)}{field.required&&<i className="required-mark">Required</i>}</span>;
  const {loading,options,error,note}=state;
  const chosen=String(value||'').split(',').map(x=>x.trim()).filter(Boolean);
  // drop a previous choice that is no longer on the list (e.g. after it was withdrawn or completed)
  useEffect(()=>{
    if(loading||error)return;
    const valid=new Set(options.map(o=>String(o.value)));
    const kept=chosen.filter(v=>valid.has(v));
    if(kept.length!==chosen.length)onChange(kept.join(','));
  },[loading,error,options]);// eslint-disable-line react-hooks/exhaustive-deps
  const toggle=v=>onChange((chosen.includes(v)?chosen.filter(x=>x!==v):[...chosen,v]).join(','));
  let control;
  if(loading)control=<div className="workflow-state">Loading choices…</div>;
  else if(error)control=<div className="notice error-notice"><span className="notice-icon">!</span><div>{error}</div></div>;
  else if(!options.length)control=<div className="workflow-state">{note||'Nothing to choose from right now.'}</div>;
  else if(field.multi)control=<div className="choice-list" role="group">{options.map(o=><label key={o.value} className="choice-item"><input type="checkbox" checked={chosen.includes(String(o.value))} onChange={()=>toggle(String(o.value))}/> {o.label}</label>)}</div>;
  else control=<select value={value??''} onChange={e=>onChange(e.target.value)} required={Boolean(field.required)}><option value="">Choose an option</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  return <div className={`form-field ${field.multi?'span-2':''}`}>{label}{control}</div>;
}
function FormField({field,value,onChange,base,token,values,reloadKey}){if(field.hidden)return null;if(field.optionsFrom)return <DynamicOptionsField field={field} value={value} onChange={onChange} base={base} token={token} reloadKey={reloadKey}/>;if(field.type==='sessions')return <SessionsEditor field={field} value={value} onChange={onChange} base={base} token={token}/>;const common={value:value??'',onChange:e=>onChange(field.type==='checkbox'?e.target.checked:e.target.value),required:Boolean(field.required),placeholder:field.placeholder||''};const label=<span>{friendlyField(field.label)}{field.required&&<i className="required-mark">Required</i>}</span>;const bounds=termDateFields.includes(field.key)?academicYearBounds(values?.academicYear||values?.currentYear):null;return <label className={`form-field ${field.type==='textarea'||field.type==='json'?'span-2':''}`}>{label}{field.type==='textarea'||field.type==='json'?<textarea {...common} rows={field.type==='json'?5:3} spellCheck="false"/>:field.type==='select'||field.type==='boolean-select'?<select {...common}><option value="">Choose an option</option>{(field.options||[]).filter(Boolean).map(option=><option key={option} value={option}>{field.rawOptions?option:titleCase(option)}</option>)}</select>:field.type==='checkbox'?<input type="checkbox" checked={Boolean(value)} onChange={common.onChange}/>:<input type={termDateFields.includes(field.key)?'date':['email','number'].includes(field.type)?field.type:'text'} min={bounds?.min} max={bounds?.max} {...common}/>}</label>}

function actionTitle(action){const first=String(action.help||'').split(/[.!?]/)[0].trim();return first?first.charAt(0).toUpperCase()+first.slice(1):'Update information';}
function buttonTitle(action){if(action.method==='GET')return action.fields.some(field=>field.key==='q'||field.key==='search')?'Search':'Load information';if(action.method==='POST')return action.upload?'Import file':/bachelor/i.test(action.help)?'Add bachelor project':/assign/i.test(action.help)?'Assign advisor':/add/i.test(action.help)?'Add advisor':/create/i.test(action.help)?'Create':'Submit';if(action.method==='DELETE')return 'Remove';return 'Save changes';}

function ActionForm({
  action,
  user,
  base,
  token,
  index,
  clearStamp,
  onSuccess,
  featureId,
}) {
  const init = useMemo(
    () => Object.fromEntries(action.fields.map((field) => [field.key, fieldInitial(field, user)])),
    [action, user]
  );
  const [values, setValues] = useState(init);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);

  useEffect(() => {
    if (clearStamp && clearStamp.index !== index) setResult(null);
  }, [clearStamp, index]);

  async function submit(event) {
    event.preventDefault();
    if (
      action.method === 'DELETE' &&
      !window.confirm('Remove this item? This change may not be reversible.')
    )
      return;
    setBusy(true);
    setResult(null);
    try {
      const termDateError = validateTermDates(values);
      if (termDateError) throw Error(termDateError);

      let path = action.path.replace(/:([A-Za-z0-9_]+)/g, (_, key) => {
        const value = values[key];
        if (value === undefined || value === '') throw Error(`Please enter ${key}.`);
        return encodeURIComponent(String(value));
      });
      const query = new URLSearchParams();
      if (action.viewerEmailFromUser && user?.email) query.set('viewerEmail', user.email);
      const body = {};
      let hasBody = false;

      for (const field of action.fields) {
        let value = values[field.key];
        if (value === '' || value === undefined || value === null) continue;
        if (field.where === 'path') continue;
        if (field.where === 'query') {
          query.set(field.key, String(value));
          continue;
        }
        if (field.where === 'body') {
          if (field.type === 'number') value = Number(value);
          else if (field.type === 'array')
            value = String(value)
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean);
          else if (field.type === 'json') {
            try {
              value = JSON.parse(value);
            } catch {
              throw Error(`Please check the format in “${field.label}”.`);
            }
          } else if (field.type === 'boolean-select') value = value === 'true';
          body[field.key] = value;
          hasBody = true;
        }
      }

      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const opts = { method: action.method, headers };

      if (action.upload) {
        if (!file) throw Error('Choose a CSV file to continue.');
        const form = new FormData();
        form.append('file', file);
        opts.body = form;
      } else if (hasBody) {
        headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }

      const response = await fetch(
        `${base.replace(/\/$/, '')}${path}${query.size ? `?${query}` : ''}`,
        opts
      );
      const type = response.headers.get('content-type') || '';

      if (response.ok && type.includes('application/pdf')) {
        const blob = await response.blob(),
          url = URL.createObjectURL(blob),
          link = document.createElement('a');
        link.href = url;
        link.download = 'academic-history.pdf';
        link.click();
        URL.revokeObjectURL(url);
        setResult({ ok: true, downloaded: true, data: null });
      } else {
        const data = type.includes('application/json') ? await response.json() : await response.text();
        let shown = data,
          message = response.ok ? action.successMessage : null;
        // My profile (feature 4): readable advisor name + schedule status, no grades
        if (featureId === 4 && response.ok && data && typeof data === 'object') {
          const adv = data.assignedAdvisor;
          const advName = adv && (adv.fullName || adv.name);
          shown = { ...data };
          if (advName) {
            shown.advisor = adv.email ? `${advName} (${adv.email})` : advName;
          }
          if (!shown.scheduleStatus && shown.workflowStatus) {
            shown.scheduleStatus = shown.workflowStatus;
          }
          // Every user sees a Major card: use the department when no major is stored (e.g. advisors)
          if (!shown.major) shown.major = shown.department || '—';
          [
            'completedCourses', 'currentCourses', 'remainingCourses',
            'academicHistory', 'gpa',
            'advisorHistory', 'schedule', 'schedulingPreferences', 'assignedAdvisor'
          ].forEach((key) => delete shown[key]);
        }
        if (response.ok && action.summaryOnly && data && typeof data === 'object') {
          const done = data.publishedCount ?? data.unpublishedCount;
          if (done !== undefined) {
            const word = data.publishedCount !== undefined ? 'published' : 'unpublished';
            message =
              `${done} offering${done === 1 ? '' : 's'} ${word}.` +
              (data.alreadyPublishedCount ? ` ${data.alreadyPublishedCount} already published.` : '');
            shown = null;
          }
        }
        setResult({
          ok: response.ok,
          status: response.status,
          data: shown,
          successMessage: message,
        });
        if (response.ok && action.refreshSiblingResults) onSuccess?.(index);
      }
    } catch (error) {
      setResult({ ok: false, status: 0, data: error.message });
    } finally {
      setBusy(false);
    }
  }

  const printResult = result?.ok && typeof result.data === 'object' && !result.downloaded;

  return (
    <article className="action-card">
      <div className="action-card-head">
        <div className="action-symbol">
          {action.method === 'GET' ? '⌕' : action.method === 'DELETE' ? '−' : '＋'}
        </div>
        <div>
          <h2>{actionTitle(action)}</h2>

        </div>
      </div>
      <form onSubmit={submit}>
        <div className="field-grid">
          {action.fields.map((field) => (
            <FormField
              key={field.key}
              field={field}
              value={values[field.key]}
              onChange={(value) =>
                setValues((old) => ({ ...old, [field.key]: value }))
              }
              values={values}
              base={base}
              token={token}
              reloadKey={`${clearStamp?.time||0}|${result?.ok??''}|${result?.status??''}`}
            />
          ))}
          {action.upload && (
            <label className="form-field span-2">
              <span>
                Course catalogue file<i className="required-mark">CSV</i>
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
          )}
        </div>
        <button
          className={`action-submit ${action.method === 'DELETE' ? 'danger-button' : ''}`}
          disabled={busy}
        >
          {busy ? 'Please wait…' : buttonTitle(action)}
        </button>
      </form>

      <ResultPanel
        result={result}
        onPrint={printResult ? () => window.print() : null}
        showPrint={featureId !== 31}
      />
    </article>
  );
}

export default function App(){
 const [showLoginSuccess,setShowLoginSuccess]=useState(false);
 const [showPassword,setShowPassword]=useState(false);
 const [sidebarOpen,setSidebarOpen]=useState(false);
 const [desktopWorkspace,setDesktopWorkspace]=useState(() => window.matchMedia('(min-width: 801px)').matches);
 const [sidebarPinnedExpanded,setSidebarPinnedExpanded]=useState(false);
 useEffect(() => {
   const updateDesktopWorkspace = () => setDesktopWorkspace(window.matchMedia('(min-width: 801px)').matches);
   window.addEventListener('resize', updateDesktopWorkspace);
   return () => window.removeEventListener('resize', updateDesktopWorkspace);
 }, []);
const [capsOn,setCapsOn]=useState(false);
 const [showSignOutConfirmation,setShowSignOutConfirmation]=useState(false);
 const dismissLoginSuccess=useCallback(()=>setShowLoginSuccess(false),[]);
 const [recoveryToast,setRecoveryToast]=useState('');
 const dismissRecoveryToast=useCallback(()=>setRecoveryToast(''),[]);
 const [resetFieldErrors,setResetFieldErrors]=useState({});
 const [resetEmailLocked,setResetEmailLocked]=useState(false);
  const signInEmailRef=useRef(null);
 const navigationHistory=useRef([]);
 const [signInErrors,setSignInErrors]=useState({});
 const [otpStatus,setOtpStatus]=useState('');
 const otpCheckRef=useRef(0); // only the latest code check may change the form
 const [base]=useState((import.meta.env.VITE_API_BASE_URL||'http://localhost:4000').replace(/\/$/,''));const [token,setToken]=useState(sessionStorage.getItem('ussmToken')||'');const [user,setUser]=useState(savedUser);
 const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [authError,setAuthError]=useState('');const [busy,setBusy]=useState(false);
 const [recovery,setRecovery]=useState(false);const [resetEmail,setResetEmail]=useState('');const [resetOtp,setResetOtp]=useState('');const [newPassword,setNewPassword]=useState('');const [resetSent,setResetSent]=useState(false);const [resetMessage,setResetMessage]=useState('');const [resetCode,setResetCode]=useState('');const [resetError,setResetError]=useState(false);
 const [active, setActive] = useState(() =>
  new URLSearchParams(window.location.search).has('calendar')
    ? enhancedAddress(normalizeRole(savedUser()?.role), '31')
    : new URLSearchParams(window.location.search).has('extraHoursPayment') ? enhancedAddress(normalizeRole(savedUser()?.role), '90')
    // A browser refresh reopens the page this tab was on.
    : (sessionStorage.getItem('ussmToken') && sessionStorage.getItem('ussmActive')) || 'home'
 );
 // Remember the open page for a refresh of this tab.
 useEffect(() => { if (user) sessionStorage.setItem('ussmActive', String(active)); }, [active, user]);
 // A duplicated tab copies this tab's session: it signs out of the copy and shows the login form (without the opening).
 const [tabChecked, setTabChecked] = useState(() => !sessionStorage.getItem('ussmToken'));
 useEffect(() => {
  if (tabChecked) return;
  let live = true;
  isDuplicateTab().then(duplicate => {
   if (!live) return;
   if (duplicate) {
    ['ussmToken', 'ussmUser', 'ussmActive'].forEach(key => sessionStorage.removeItem(key));
    skipOpening();
    setToken(''); setUser(null); setActive('home');
   }
   setTabChecked(true);
  });
  return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
 }, []);

 const [removalSelection, setRemovalSelection] = useState(null);
 const [scheduleStudent, setScheduleStudent] = useState(null); // student to open in Student schedules
 const [historyStudent, setHistoryStudent] = useState(null); // student to open in Academic history
 const [notificationsReturn, setNotificationsReturn] = useState('home'); // page to go back to from Notifications
 // Every in-app navigation passes the open page's leave guard first (unsaved changes prompt).
 const navigateFeature = next => requestLeave(() => {
   if (String(next) !== String(active)) navigationHistory.current.push(active);
   // Opening Notifications remembers the page it was opened from, so its back arrow returns there.
   if (String(next) === '5' && String(active) !== '5') setNotificationsReturn(active);
   setRemovalSelection(null); setScheduleStudent(null); setHistoryStudent(null); setActive(next);
 });
 const navigateBack = useCallback(() => requestLeave(() => {
   setActive(navigationHistory.current.pop() || 'home');
 }), []);
 const role = normalizeRole(user?.role);
 useEffect(() => {
   if (role) setSidebarOpen(desktopWorkspace);
 }, [role, desktopWorkspace]);
 const {unreadCount, updateUnreadCount} = useUnreadNotificationCount({base, token, user});

 const features = workspaceFeatures(role);
 const requestsTab = role === 'coordinator' ? { 61: 'candidates', 65: 'removal' }[String(active)] : undefined;
 const workspaceActive = requestsTab ? '61' : role === 'coordinator' && String(active) === '14' ? '11' : role === 'coordinator' && String(active) === '29' ? '28' : role === 'administrator' && String(active) === '17' ? '16' : role === 'administrator' && ['18', '20', '21'].includes(String(active)) ? '19' : role === 'administrator' && ['22', '25', '26'].includes(String(active)) ? '23' : active;
 const selected = features.find(item => String(item.id) === String(workspaceActive));
 const hub = parseHub(active, role);
 // Coordinator: a student opened from the Student directory opens in the Advising students workspace, on the schedule builder.
 const openAdvisingStudent = student => {
   const reference = student.id || student._id;
   if (reference) navigateFeature(hubAddress('advising-students', '64', undefined, String(reference)));
 };
 const standalone = useMemo(() => ({ onBack: navigateBack }), [navigateBack]);
 function openRecovery() {
   const enteredEmail = email.trim().toLowerCase();
   setResetEmail(enteredEmail);
   setResetEmailLocked(Boolean(enteredEmail && signInEmailRef.current?.validity.valid));
   setRecovery(true);
   setSignInErrors({});
   setResetSent(false);
   setResetOtp('');
   setOtpStatus('');
   otpCheckRef.current += 1;
   setNewPassword('');
   setResetCode('');
   setResetMessage('');
   setResetError(false);
   setResetFieldErrors({});
   setRecoveryToast('');
 }
  // Same checks the browser makes, shown in the page instead of in the browser's own bubble.
 function checkSignIn(event) {
   event.preventDefault();
   const fields = event.currentTarget.elements;
   const errors = {};
   if (fields.email.validity.valueMissing) errors.email = 'This field is required';
   else if (!fields.email.validity.valid) errors.email = 'Please enter a valid email address';
   if (fields.password.validity.valueMissing) errors.password = 'This field is required';
   setSignInErrors(errors);
   if (Object.keys(errors).length) { setAuthError(''); fields[Object.keys(errors)[0]].focus(); return; }
   signIn(event);
 }
async function signIn(event){event.preventDefault();setBusy(true);setAuthError('');try{const response=await fetch(`${base}/api/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:email.trim().toLowerCase(),password})});const data=await response.json();if(!response.ok)throw Error(data.message||data.error||'We couldn’t sign you in. Check your details and try again.');const account=data.user||{};const signedRole=normalizeRole(account.role);if(!dashboards[signedRole])throw Error('This account does not have a supported stakeholder role.');navigationHistory.current=[];setToken(data.token);setUser(account);setActive('home');sessionStorage.setItem('ussmToken',data.token);sessionStorage.setItem('ussmUser',JSON.stringify(account));setPassword('');setRecoveryToast('');setShowLoginSuccess(true);}catch(error){setAuthError(error.message);}finally{setBusy(false);}}
 // The code is checked as soon as its last digit is entered; the new password is asked for only when it is correct.
 async function enterOtp(value) {
   setResetOtp(value);
   setOtpStatus('');
   setResetFieldErrors(errors=>({...errors,resetOtp:''}));
   setResetMessage('');
   setResetError(false);
   if (value.length < OTP_LENGTH) return;
   const check = otpCheckRef.current += 1;
   setOtpStatus('checking');
   let wrong = false, problem = '';
   try {
     const response = await fetch(`${base}/api/auth/verify-otp`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:resetEmail.trim().toLowerCase(),otp:value})});
     const data = await response.json().catch(()=>({}));
     wrong = response.status === 400;
     if (!response.ok && !wrong) problem = data.message||'We couldn’t process that request. Please try again.';
   } catch (error) {
     problem = `Cannot reach the API at ${base}. Make sure the backend server is running, then try again.`;
   }
   if (check !== otpCheckRef.current) return;
   if (problem) {
     setOtpStatus('');
     setResetOtp('');
     setResetError(true);
     setResetMessage(problem);
   } else if (wrong) rejectOtp();
   else setOtpStatus('correct');
 }
 // Shows the rejected code in red while it shakes, then empties the cells so it can be entered again.
 function rejectOtp() {
   const check = otpCheckRef.current;
   setOtpStatus('wrong');
   setNewPassword('');
   setResetFieldErrors({resetOtp:'Incorrect One-time code'});
   window.setTimeout(()=>{ if (check === otpCheckRef.current) setResetOtp(code=>code.length === OTP_LENGTH ? '' : code); }, 900);
 }
 async function sendReset(event) {
   event.preventDefault();
   setResetMessage('');
   setResetError(false);
   const errors = {};
   if (!resetEmail.trim()) errors.resetEmail = 'This field is required';
   else if (event.currentTarget.elements.resetEmail.validity.typeMismatch) errors.resetEmail = 'Please enter a valid email address';
   if (resetSent) {
     if (!resetOtp.trim()) errors.resetOtp = 'This field is required';
     if (otpStatus === 'correct' && !newPassword) errors.newPassword = 'This field is required';
   }
   setResetFieldErrors(errors);
   if (Object.keys(errors).length) {
     event.currentTarget.elements[Object.keys(errors)[0]].focus();
     return;
   }
   if (resetSent && otpStatus !== 'correct') return;
   setBusy(true);
   try {
     const endpoint = resetSent ? '/api/auth/reset-password' : '/api/auth/forgot-password';
     const normalizedEmail = resetEmail.trim().toLowerCase();
     const body = resetSent ? {email:normalizedEmail,otp:resetOtp.trim(),newPassword} : {email:normalizedEmail};
     const response = await fetch(`${base}${endpoint}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
     const data = await response.json().catch(()=>({}));
     if (!response.ok) {
       if (!resetSent && response.status === 404) setResetEmailLocked(false);
       if (resetSent && response.status === 400 && ['Invalid OTP.', 'Invalid or expired OTP.'].includes(data.message)) {
         rejectOtp();
       } else {
         setResetError(true);
         setResetMessage(data.message||'We couldn’t process that request. Please try again.');
       }
     } else if (resetSent) {
       setRecovery(false);setResetSent(false);setResetEmail('');setResetOtp('');setOtpStatus('');setNewPassword('');setResetCode('');setResetMessage('');setAuthError('');
       setRecoveryToast('Your password has successfully been changed');
     } else {
       setResetEmail(normalizedEmail);
       setRecoveryToast(data.message||'Check your email for the reset code.');
       setResetCode(data.otp||'');
       setResetSent(true);
     }
   } catch (error) {
     setResetError(true);
     setResetMessage(`Cannot reach the API at ${base}. Make sure the backend server is running, then try again.`);
   } finally {
     setBusy(false);
   }
 }
 async function signOut(){skipOpening();setShowLoginSuccess(false);setBusy(true);try{await fetch(`${base}/api/auth/logout`,{method:'POST',headers:{Authorization:`Bearer ${token}`}});}catch{}finally{sessionStorage.removeItem('ussmToken');sessionStorage.removeItem('ussmUser');sessionStorage.removeItem('ussmActive');setToken('');setUser(null);setActive('home');setNotificationsReturn('home');setBusy(false);}}

if (!tabChecked) return null; // a moment while this tab checks it is not a duplicate
if (!user) return (
  <LoginStage>
    {recoveryToast && <LoginSuccessToast key={recoveryToast} message={recoveryToast} onDismiss={dismissRecoveryToast} dismissLabel={recovery?'Dismiss OTP notification':'Dismiss password change notification'} />}
    <main className="lgn-panel">
    <div className={`lgn-box${recovery?' is-recovery':''}${recovery&&resetSent?' is-long':''}`} key={recovery?'recovery':'sign-in'}>
       {!recovery ? <>
         <div className="lgn-kicker">UNIVERSITY SERVICES</div>
         <h1>Welcome back</h1>

         <form className="lgn-form" onSubmit={checkSignIn} noValidate>
           <label>Email address<span className="lgn-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7.5 8 6 8-6"/></svg><input ref={signInEmailRef} type="email" name="email" autoComplete="username" required placeholder="name@guc.edu.eg" value={email}
             aria-invalid={!!signInErrors.email} aria-describedby={signInErrors.email?'sign-in-email-error':undefined}
             onChange={e=>{setEmail(e.target.value);setSignInErrors(errors=>({...errors,email:''}));}}/></span>
             {signInErrors.email&&<small className="recovery-field-error" id="sign-in-email-error" role="alert">{signInErrors.email}</small>}</label>
           <label>Password
  <span className="lgn-field password-field">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="3"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2"/></svg>
    <input type={showPassword?'text':'password'} name="password" autoComplete="current-password" required value={password}
      aria-invalid={!!signInErrors.password} aria-describedby={signInErrors.password?'sign-in-password-error':undefined}
      onChange={e=>{setPassword(e.target.value);setSignInErrors(errors=>({...errors,password:''}));}}
      onKeyUp={e=>setCapsOn(e.getModifierState('CapsLock'))}
      onBlur={()=>setCapsOn(false)}/>
    <button type="button" className="password-toggle" aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword} onClick={()=>setShowPassword(v=>!v)}>
      {showPassword
        ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 6.1A9.7 9.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A16.7 16.7 0 0 0 2 12s3.5 7 10 7c1.6 0 3-.4 4.2-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>
        : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>}
    </button>
  </span>
  {capsOn&&<small className="login-caps">Caps Lock is on</small>}
  {signInErrors.password&&<small className="recovery-field-error" id="sign-in-password-error" role="alert">{signInErrors.password}</small>}
</label>
         <button type="button" className="lgn-forgot" onClick={openRecovery}>Forgot password?</button>
         <button className={`lgn-submit${busy?' is-busy':''}`} disabled={busy}>{busy?'Signing in…':<>Sign in<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></>}</button>
         </form>
         {authError&&<div className="error-banner" role="alert">{authError}</div>}
         <div className="lgn-help"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4.500" height="6" rx="2"/><rect x="16.500" y="13" width="4.500" height="6" rx="2"/><path d="M19 19c0 1.700-1.500 2.500-4 2.500h-2"/></svg><div><b>Use the account details provided by your university.</b><span>Need help signing in? Contact your university IT support.</span></div></div>
     </> : <>
         <div className="lgn-kicker">ACCOUNT RECOVERY</div>
         <h1>{resetSent?'Create a new password':'Reset your password'}</h1>
         <p>{resetSent?'Enter the code sent to your email and choose a new password.':'We’ll send a one-time code to your university email.'}</p>
         <div className="lgn-steps" aria-hidden="true"><i className="is-done"/><i className={resetSent?'is-done':''}/><i className={resetSent&&otpStatus==='correct'?'is-done':''}/></div>
         <form className="lgn-form" onSubmit={sendReset} noValidate>
           <label>
             Email address
             <span className="lgn-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7.5 8 6 8-6"/></svg><input type="email" name="resetEmail" autoComplete="email" required value={resetEmail} readOnly={resetEmailLocked || resetSent}
               aria-invalid={!!resetFieldErrors.resetEmail} aria-describedby={resetFieldErrors.resetEmail?'reset-email-error':undefined}
               onChange={e=>{setResetEmail(e.target.value);setResetFieldErrors(errors=>({...errors,resetEmail:''}));}}/></span>
             {resetFieldErrors.resetEmail&&<small className="recovery-field-error" id="reset-email-error" role="alert">{resetFieldErrors.resetEmail}</small>}
           </label>
           {resetSent&&<>
             <label>
               One-time code
               <OtpInput value={resetOtp} status={otpStatus} onChange={enterOtp} errorId={resetFieldErrors.resetOtp?'reset-otp-error':undefined}/>
               {resetFieldErrors.resetOtp&&<small className="recovery-field-error" id="reset-otp-error" role="alert">{resetFieldErrors.resetOtp}</small>}
             </label>
             {otpStatus==='correct'&&<div className="lgn-reveal"><div>
             <label>
               New password
               <span className="lgn-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="3"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2"/></svg><input autoFocus type="password" name="newPassword" autoComplete="new-password" required value={newPassword}
                 aria-invalid={!!resetFieldErrors.newPassword} aria-describedby={resetFieldErrors.newPassword?'reset-password-error':undefined}
                 onChange={e=>{setNewPassword(e.target.value);setResetFieldErrors(errors=>({...errors,newPassword:''}));}}/></span>
               {resetFieldErrors.newPassword&&<small className="recovery-field-error" id="reset-password-error" role="alert">{resetFieldErrors.newPassword}</small>}
             </label>
             </div></div>}
           </>}
           {(!resetSent||otpStatus==='correct')&&<button className={`lgn-submit${busy?' is-busy':''}`} disabled={busy}>{busy?'Please wait…':resetSent?'Update password':'Send reset code'}</button>}
         </form>
         {resetCode&&<div className="verification-code"><span>Your verification code</span><b>{resetCode}</b></div>}
         {resetMessage&&<div className={`notice ${resetError?'error-notice':'success-notice'}`} role="status">{resetMessage}</div>}
         <button type="button" className="recovery-back-button" onClick={()=>{setRecovery(false);setResetMessage('');setResetFieldErrors({});setRecoveryToast('');}}>
           <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m14 6-6 6 6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/></svg>
           Back to sign in
         </button>
       </>}
        </div>
        <div className="lgn-footer">© Unify</div>
     </main>
   </LoginStage>
 );

 // The page of one service. The same component is used from the sidebar and inside the page of its group.
 const renderPage = (selected, active, studentId, student) => (
        selected && role === 'administrator' && selected.id === 10 ? (
          <AccountManagementPage key={token} base={base} token={token} onBackToDashboard={navigateBack} />
        ) : selected && role === 'administrator' && [16, 19, 23, 128].includes(selected.id) ? (
          <CoursesTermsPage key={token} base={base} token={token} active={selected.id} onNavigate={navigateFeature} onBackToDashboard={navigateBack} />
        ) : selected && role === 'coordinator' && selected.id === 11 ? (
          <AdvisorManagementPage key={token} base={base} token={token} user={user} />
        ) : selected && role === 'coordinator' && selected.id === 'coordinator-advising-meetings' ? (
          <CoordinatorAdvisingMeetingsPage key={token} base={base} token={token} />
                ) : selected && role === 'advising-student' && selected.id === 'advising-meetings' ? (
          <AdvisingMeetingsStudentPage key={token} base={base} token={token} user={user} onBack={navigateBack} />
        ) : selected && role === 'advisor' && selected.id === 'advising-meetings' ? (
          <AdvisingMeetingsAdvisorPage key={token} base={base} token={token} user={user} onBack={navigateBack} />
        ) : selected &&
          role === 'advising-student' &&
          selected.id === 15 ? (
          <AssignedAdvisorPage
            base={base}
            token={token}
            user={user}
          />
        ) : selected &&
          role === 'advising-student' &&
          selected.id === 89 ? (
          <WalletPage base={base} token={token} user={user} />
        ) : selected &&
          role === 'advising-student' &&
          selected.id === 90 ? (
          <ApprovedExtraHoursPage base={base} token={token} />
        ) : selected && role === 'advising-student' && selected.id === 'extra-hours-payment-history' ? (
          <ExtraHoursPaymentHistoryPage key={token} base={base} token={token} />
        ) : selected &&
          role === 'advising-student' &&
          selected.id === 57 ? (
          <SchedulingPreferencesPage base={base} token={token} />
        ) : selected && role === 'administrator' && [6, 31, 123].includes(selected.id) ? (
          <TabHub key={selected.id} title="Student directory" hideBreadcrumb onBackToDashboard={navigateBack} initialTab={{6: 'students', 31: 'schedules', 123: 'activity'}[selected.id]} help={<span className="tab-hub-help-text">Find students, view schedules, or check schedule activity history.</span>} tabs={[
            ['students', 'All students', () => <AdministratorStudentDirectory base={base} token={token} user={user} embedded onOpenAdvisingStudent={role === 'coordinator' ? openAdvisingStudent : undefined} />],
            ['schedules', "Students' Schedules", () => <StudentScheduleListPage key={scheduleStudent || 'all'} base={base} token={token} user={user} embedded initialStudentId={scheduleStudent || null} />],
            ['activity', 'Schedule Activity history', () => <ScheduleActivityHistoryPage base={base} token={token} embedded />]
          ]} />
        ) : selected && role === 'normal-student' && [31, 34].includes(selected.id) ? (
          <TabHub key={selected.id} title="Scheduling" onBackToDashboard={navigateBack} initialTab={selected.id === 34 ? 'swap' : 'schedule'} tabsActions={<ViewExamsButton base={base} token={token} className="exv-tab-button" />} helpInHead help={<ol>
            <li><b>My Schedule:</b> View, print, download or sync your timetable.</li>
            <li><b>Schedule Swap:</b> Request or complete a swap; track it under My requests.</li>
            <li>After a swap, check your updated timetable in <b>My Schedule</b>.</li>
          </ol>} tabs={[
            ['schedule', 'My Schedule', () => <ProcessedSchedulePage base={base} token={token} user={user} mode="weekly" allowStudentSelection={false} embedded compactStudentView showExamsButton={false} />],
            ['swap', 'Schedule Swap', () => <SwapPage key={token} base={base} token={token} user={user} embedded />]
          ]} />
        ) : selected && selected.id === 34 ? (
          <SwapPage key={token} base={base} token={token} user={user} />
        ) : selected && role === 'advising-student' && selected.id === 119 ? (
          <StudentSlotChangePage key={token} base={base} token={token} user={user} />
        ) : selected && selected.id === 31 && ['advisor', 'coordinator', 'administrator'].includes(role) ? (
          <StudentScheduleListPage key={scheduleStudent || 'all'} base={base} token={token} user={user} initialStudentId={scheduleStudent} />
        ) : selected && selected.id === 31 ? (
          <ProcessedSchedulePage
            base={base}
            token={token}
            user={user}
            mode="weekly"
            allowStudentSelection={['advisor', 'coordinator', 'administrator'].includes(role)}
          />
        ) : selected &&
          selected.id === 58 &&
          ['advisor', 'coordinator'].includes(role) ? (
          <SubmittedPreferencesPage key={student?.studentId || 'all'} base={base} token={token} fixedStudent={student?.studentId || ''} />
        ) : selected &&
          role === 'advisor' &&
          selected.id === 50 ? (
          <FilteredAdvisingStudentList base={base} token={token} role={role} />
        ) : selected && role === 'advisor' && selected.id === 110 ? (
          <SubmittedGraduationPlansPage base={base} token={token} user={user} />
        ) : selected && role === 'coordinator' && selected.id === 61 ? (
          <MandatoryCoursesHubPage key={`${active}-${removalSelection?.requestId || ''}`} base={base} token={token} initialTab={requestsTab || 'candidates'} removalSelection={removalSelection} />
        ) : selected && ['advisor', 'coordinator'].includes(role) && selected.id === 60 ? (
          <BachelorProjectPage base={base} token={token} role={role} studentId={student?.studentId || undefined} />
        ) : selected && ['coordinator', 'advisor'].includes(role) && selected.id === 'extra-hours-request-history' ? (
          <ExtraHoursRequestHistoryPage key={token} base={base} token={token} role={role} studentCode={student?.studentId || undefined} />
        ) : selected && role === 'coordinator' && selected.id === 111 ? (
          <GraduationPlansPage base={base} token={token} studentCode={student?.studentId || undefined} />
        ) : selected && role === 'coordinator' && selected.id === 109 ? (
          <ExitExamRequestsPage base={base} token={token} studentCode={student?.studentId || undefined} />
        ) : selected && role === 'coordinator' && selected.id === 84 ? (
          <ExtraHoursPage base={base} token={token} studentCode={student?.studentId || undefined} />
        ) : selected && role === 'advisor' && selected.id === 84 ? (
          <ExtraHoursRequestHistoryPage key={token} base={base} token={token} role={role} studentCode={student?.studentId || undefined} />
        ) : selected && role === 'coordinator' && selected.id === 122 ? (
          <PendingWorkPage base={base} token={token} />
        ) : selected && role === 'coordinator' && hub?.key === 'advising-students' && selected.id === 6 ? (
          <FilteredAdvisingStudentList base={base} token={token} role={role} />
        ) : selected && selected.id === 6 ? (
          <StudentDirectory base={base} token={token} onBackToDashboard={navigateBack}
            onOpenAdvisingStudent={role === 'coordinator' ? openAdvisingStudent : undefined} />
        ) : selected && selected.id === 49 ? (
          <ProcessedSchedulePage base={base} token={token} user={user} />
        ) : selected &&
          selected.id === 129 &&
          ['normal-student', 'advising-student'].includes(role) ? (
          <CalendarSyncPage base={base} token={token} />
        ) : selected &&
          [32, 33].includes(selected.id) &&
          ['normal-student', 'advising-student'].includes(role) ? (
          <RegisteredCoursesPage base={base} token={token} itemId={selected.id} role={role} onBackToDashboard={navigateBack} />
        ) : selected &&
          selected.id === 54 &&
          ['advising-student', 'advisor', 'coordinator'].includes(role) ? (
          <AcademicHistoryPage
            key={historyStudent || 'all'}
            base={base}
            token={token}
            user={user}
            selfView={role === 'advising-student'}
            studentId={student?.studentId || studentId || undefined}
            initialStudent={student || null}
          />
        ) : selected &&
          (selected.id === 55 || selected.id === 56) ? (
          <TranscriptPage
            item={selected}
            base={base}
            token={token}
            user={user}
            selfView={role === 'advising-student'}
            studentId={studentId || undefined}
          />
        ) : selected && role === 'advising-student' && selected.id === 'accepted-graduation-plan' ? (
          <AcceptedGraduationPlanPage key={token} base={base} token={token} />
        ) : selected && role === 'advising-student' && selected.id === 'my-exit-exam-requests' ? (
          <MyExitExamRequestsPage key={token} base={base} token={token} />
        ) : selected && selected.id === 61 ? (
          <MandatoryCoursesPage base={base} token={token} />
        ) : selected && selected.id === 103 && role === 'advisor' ? (
          <AdvisorWorkspace base={base} token={token} />
        ) : selected && selected.id === 'advisee-graduation-plans' && role === 'advisor' ? (
          <AdvisorWorkspace key="plans" base={base} token={token} mode="plans" />
                ) : selected && selected.id === 62 ? (
          <ScheduleDraftPreferencesPage base={base} token={token} />
        ) : selected &&
          selected.id === 123 &&
          ['coordinator', 'administrator'].includes(role) ? (
          <ScheduleActivityHistoryPage base={base} token={token} studentId={student?.studentId || undefined} />
        ) : selected &&
          selected.id === 98 &&
          ['coordinator', 'administrator'].includes(role) ? (
          <ExtraHoursFinancialRecordsPage base={base} token={token} onBackToDashboard={navigateBack} studentCode={student?.studentId || undefined} />
        ) : selected &&
          selected.id === 63 &&
          ['advisor', 'coordinator'].includes(role) ? (
          <AdvisingSlotChangeRequests
            base={base}
            token={token}
            user={user}
            studentId={student?.studentId || undefined}
          />
        ) : selected && ((role === 'advisor' && selected.id === 'schedule-planner') || (role === 'coordinator' && selected.id === 64)) ? (
          <SchedulePlannerPage key={`${token}-${student?.id || ''}`} base={base} token={token} role={role} initialStudent={student?.id || ''} onOpenSchedule={studentId => requestLeave(() => { navigationHistory.current.push(active); setRemovalSelection(null); setScheduleStudent(studentId); setActive(enhancedAddress(role, '31')); })} />
        ) : selected &&
          selected.id === 64 &&
          ['advisor', 'coordinator'].includes(role) ? (
          <AdvisingScheduleBuilderPage
            base={base}
            token={token}
            user={user}
            initialStudent={student || null}
            onBack={hub?.key === 'advising-students'
              ? () => navigateFeature(hubAddress('advising-students'))
              : undefined}
            onOpenRemovalRequest={selection => {
              navigationHistory.current.push(active);
              setRemovalSelection(selection);
              setActive(enhancedAddress(role, '65'));
            }}
            onOpenSchedule={studentId => {
              navigationHistory.current.push(active);
              setRemovalSelection(null);
              setScheduleStudent(studentId);
              setActive(enhancedAddress(role, '31'));
            }}
            onOpenHistory={studentId => {
              navigationHistory.current.push(active);
              setRemovalSelection(null);
              setHistoryStudent(studentId);
              setActive(enhancedAddress(role, '54'));
            }}
          />
        ) : selected &&
          selected.id === 66 &&
          ['advisor', 'coordinator', 'administrator'].includes(role) ? (
          <AdvisingSummaryPage base={base} token={token} />
        ) : selected && role === 'coordinator' && selected.id === 28 ? (
          <ScheduleTemplatesPage base={base} token={token} />
        ) : selected && role === 'coordinator' && selected.id === 30 ? (
          <div className="action-stack"><AssignGroupForm base={base} token={token} /></div>
        ) : selected ? (
          <FeatureView
            item={selected}
            user={user}
            token={token}
            base={base}
          />
        ) : (
          <section className="not-found">
            <h2>Service unavailable</h2>
            <p>This service is not available for the current account.</p>
            <button
              className="secondary-button"
              onClick={() => setActive('home')}
            >
              Back to overview
            </button>
          </section>
        )
 );

return (
  <div className="app-shell" data-workspace-role={role}>
    <ClearActionProvider role={role}>

      <MeetingReminder base={base} token={token} role={role} />

      {showLoginSuccess && <LoginSuccessToast onDismiss={dismissLoginSuccess} />}
    {showLoginSuccess && <LoginSuccessToast onDismiss={dismissLoginSuccess} />}
    {showSignOutConfirmation && <SignOutConfirmation onCancel={()=>setShowSignOutConfirmation(false)} onConfirm={()=>{setShowSignOutConfirmation(false);signOut();}} />}
    <header className="top-header">
      <div className="header-brand">
        <button type="button" className="nav-toggle" onClick={() => {
          if (desktopWorkspace) setSidebarPinnedExpanded(expanded => !expanded);
          else setSidebarOpen(open => !open);
        }}
          aria-label={desktopWorkspace ? sidebarPinnedExpanded ? 'Collapse sidebar to icon rail' : 'Keep sidebar expanded' : sidebarOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={desktopWorkspace ? sidebarPinnedExpanded : sidebarOpen} aria-controls="workspace-sidebar">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <div className="logo" role="button" tabIndex={0} title="Go to overview" aria-label="Unify, go to overview"
          onClick={() => navigateFeature('home')}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigateFeature('home'); } }}>
          <UnifyLogo variant="header" />
        </div>
      </div>

      <WorkspaceAccountControls user={user} active={workspaceActive} unreadCount={unreadCount}
        onNavigate={navigateFeature} onSignOut={() => requestLeave(() => setShowSignOutConfirmation(true))} busy={busy} />
    </header>

    <div className="page-layout">
      <WorkspaceSidebar isOpen={sidebarOpen} isPinnedExpanded={desktopWorkspace && sidebarPinnedExpanded} features={features} active={role === 'normal-student' && String(active) === '34' ? '31' : role === 'administrator' && ['19', '23', '128'].includes(String(workspaceActive)) ? '16' : role === 'administrator' && ['31', '123'].includes(String(workspaceActive)) ? '6' : workspaceActive} onNavigate={navigateFeature} role={role} onSignOut={() => requestLeave(() => setShowSignOutConfirmation(true))} busy={busy} />

      <main className="workspace">
        <SectionHelpContext.Provider value={sectionHelpFor(role, hub, String(workspaceActive))}>
        {active === 'home' ? (
          <OverviewPage user={user} role={role} features={features} onNavigate={id => navigateFeature(enhancedAddress(role, id))} base={base} token={token} />
        ) : active === 'profile' || (selected && selected.id === 4) ? (
          <ProfilePage
            user={user}
            token={token}
            base={base}
            onBackToDashboard={navigateBack}
          />
        ) : selected && selected.id === 'clubs' && role === 'administrator' ? (
          <ClubsAdminPage key={token} base={base} token={token} onBack={navigateBack} />
        ) : selected && selected.id === 'clubs' && ['normal-student', 'advising-student'].includes(role) ? (
          <ClubsStudentPage key={token} base={base} token={token} onBack={navigateBack} />
        ) : selected && selected.id === 'exam-scheduling' && ['coordinator', 'administrator'].includes(role) ? (
          <ExamSchedulingPage key={token} base={base} token={token} onBack={navigateBack} />
        ) : selected && selected.id === 'study-planner-insights' && role === 'administrator' ? (
          <StudyPlannerInsightsPage key={token} base={base} token={token} />
        ) : selected && selected.id === 'study-planner' && ['normal-student', 'advising-student'].includes(role) ? (
          <StudyPlannerPage key={token} base={base} token={token} onOpenSchedule={() => navigateFeature(enhancedAddress(role, '31'))} onBack={navigateBack} />
        ) : selected && selected.id === 5 ? (
          <NotificationsPage
            base={base}
            token={token}
            user={user}
            onUnreadCountChange={updateUnreadCount}
            backLabel={notificationsReturn === 'home' ? 'Back to overview' : 'Back to previous page'}
            onBackToDashboard={navigateBack}
          />
        ) : hub ? (
          <EnhancedHub hub={hub} role={role} base={base} token={token} user={user} removalSelection={removalSelection} scheduleStudent={scheduleStudent} onNavigate={navigateFeature} onBack={navigateBack}
            renderPage={(id, studentId, student) => renderPage(features.find(item => String(item.id) === id), id, studentId, student)} />
        ) : selected && STANDALONE[role]?.includes(String(selected.id)) ? (
          <EnhancedContext.Provider value={standalone}>{renderPage(selected, active)}</EnhancedContext.Provider>
        ) : role === 'coordinator' && selected && ['61', '63', '65', '83', '84', '109', '111', 'extra-hours-request-history'].includes(String(selected.id)) ? (
          <div className="eh-coordinator-requests">{renderPage(selected, active)}</div>
        ) : renderPage(selected, active)}

        <footer>
          Unify <span>·</span>{' '}
          {roleNames[role]} workspace
        </footer>
        </SectionHelpContext.Provider>
      </main>
    </div>
    </ClearActionProvider>
  </div>
);}

function FeatureView({ item, user, token, base }) {
  const enhanced = useEnhanced();
  const [clearStamp, setClearStamp] = useState(null);

  if (!item) {
    return (
      <section className="not-found">
        <h2>Service unavailable</h2>
        <p>This service details could not be loaded.</p>
      </section>
    );
  }

  const actions = item.actions || [];
  const assignGroupAction = actions.find((action) => action.assignGroup);

  if (assignGroupAction) {
    return (
      <section className="feature-view">
        <div className="feature-view-head">
          <div>
            <div className="breadcrumb">University services › {item.title}</div>
            <h1>{item.title}</h1>

          </div>
          <span className="status-chip">Available</span>
        </div>
        <div className="action-stack">
          <AssignGroupForm
            base={base}
            token={token}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="feature-view">
      {!enhanced && <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › {item.title}</div>
          <h1>{item.title}</h1>

        </div>
        <span className={`status-chip ${item.status || ''}`}>
          {item.status === 'partial'
            ? 'Limited service'
            : item.status === 'indirect'
            ? 'Automatic service'
            : actions.length
            ? 'Available'
            : 'Unavailable'}
        </span>
      </div>}
      {actions.length ? (
        <div className="action-stack">
          {actions.map((action, index) => (
            <ActionForm
              key={`${item.id}-${index}`}
              action={action}
              user={user}
              base={base}
              token={token}
              index={index}
              clearStamp={clearStamp}
              onSuccess={(source) =>
                setClearStamp({ index: source, time: Date.now() })
              }
              featureId={item.id}
            />
          ))}
        </div>
      ) : (
        <div className="empty-feature">
          <div className="empty-icon">{item.status === 'indirect' ? '✓' : '!'}</div>
          <div>
            <b>
              {item.status === 'indirect'
                ? 'This happens automatically'
                : item.status === 'unavailable'
                ? 'This service is not available yet'
                : 'No service available'}
            </b>
            <p>
              {item.status === 'indirect'
                ? 'This happens when the related advisor membership is updated.'
                : 'This service is currently unavailable. Please contact your administrator.'}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}