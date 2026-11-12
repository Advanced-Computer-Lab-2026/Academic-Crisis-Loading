import { AdvisorWorkspace } from './AdvisingStudentList.jsx';
import {useEffect, useMemo, useState} from 'react';
import {commonFeatures,dashboards,normalizeRole,roleNames,coordinatorParts} from './features.js';
import NotificationsPage from './NotificationsPage.jsx';
import MandatoryCoursesPage from './MandatoryCoursesPage.jsx';
import AdvisorAssignments from './AdvisorAssignments.jsx';
import AdvisorMembershipPage from './AdvisorMembershipPage.jsx';
import AdvisorRequestsPage from './AdvisorRequestsPage.jsx';
import FilteredAdvisingStudentList from './FilteredAdvisingStudentList.jsx';
import TranscriptPage from './TranscriptPage.jsx';
import AcademicHistoryPage from './AcademicHistoryPage.jsx';
import WalletPage from './WalletPage.jsx';
import ApprovedExtraHoursPage from './ApprovedExtraHoursPage.jsx';
import ExtraHoursPaymentHistoryPage from './ExtraHoursPaymentHistoryPage.jsx';
import ExtraHoursRequestHistoryPage from './ExtraHoursRequestHistoryPage.jsx';
import AcceptedGraduationPlanPage from './AcceptedGraduationPlanPage.jsx';
import MyExitExamRequestsPage from './MyExitExamRequestsPage.jsx';
import SwapPage from './Swappage.jsx';
import SlotChangePage from './Slotchangepage.jsx';
import SectionHub from './Sectionhub.jsx';
import AssignedAdvisorPage from './AssignedAdvisorPage.jsx';
import CreateOfferingPage from './CreateOfferingPage.jsx';
import OfferingsBrowserPage from './OfferingsBrowserPage.jsx';
import UpdateOfferingPage from './UpdateOfferingPage.jsx';
import StudentDirectory from './StudentDirectory.jsx';
import ScheduleTemplateForm from './ScheduleTemplateForm.jsx';
import AssignGroupForm from './AssignGroupForm.jsx';
import DeleteOfferingPage from './DeleteOfferingPage.jsx';
import SchedulingPreferencesPage from './SchedulingPreferencesPage.jsx';
import RegisteredCoursesPage from './RegisteredCoursesPage.jsx';
import SubmittedPreferencesPage from './SubmittedPreferencesPage.jsx';
import ScheduleDraftPreferencesPage from './ScheduleDraftPreferencesPage.jsx';
import CourseCataloguePage from './CourseCataloguePage.jsx';
import ProfilePage from './ProfilePage.jsx';
import ExtraHoursFinancialRecordsPage from './Extrahoursfinancialrecordspage.jsx';
import ScheduleActivityHistoryPage from './ScheduleActivityHistoryPage.jsx';

import GraduationPlansPage from './GraduationPlansPage.jsx';
import RemovalRequestsPage from './RemovalRequestsPage.jsx';
import ExtraHoursPage from './ExtraHoursPage.jsx';
import ExitExamRequestsPage from './ExitExamRequestsPage.jsx';
import ProcessedSchedulePage from './ProcessedSchedulePage.jsx';

import PendingWorkPage from './PendingWorkPage.jsx';
import AdvisingSlotChangeRequests from './AdvisingSlotChangeRequests.jsx';
import AdvisingSummaryPage from './AdvisingSummaryPage.jsx';
import CalendarSyncPage from './Calendarsyncpage.jsx';
import AdvisingScheduleBuilderPage from './AdvisingScheduleBuilderPage.jsx';
import SubmittedGraduationPlansPage from './SubmittedGraduationPlansPage.jsx';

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
  if(field.multi&&!loading&&!error&&options.length)control=<div className="choice-list" role="group">{options.map(o=><label key={o.value} className="choice-item"><input type="checkbox" checked={chosen.includes(String(o.value))} onChange={()=>toggle(String(o.value))}/> {o.label}</label>)}</div>;
  else{
    // always a normal dropdown; loading / error / empty states are shown inside it
    const placeholder=loading?'Loading…':error?'Could not load the choices':!options.length?(note||'Nothing to choose from right now'):'Choose an option';
    control=<select value={value??''} onChange={e=>onChange(e.target.value)} required={Boolean(field.required)} disabled={loading||Boolean(error)||!options.length} title={error||undefined}><option value="">{placeholder}</option>{!loading&&!error&&options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  }
  return <div className={`form-field ${field.multi?'span-2':''}`}>{label}{control}</div>;
}
function FormField({field,value,onChange,base,token,values,reloadKey}){if(field.hidden)return null;if(field.optionsFrom)return <DynamicOptionsField field={field} value={value} onChange={onChange} base={base} token={token} reloadKey={reloadKey}/>;if(field.type==='sessions')return <SessionsEditor field={field} value={value} onChange={onChange} base={base} token={token}/>;const common={value:value??'',onChange:e=>onChange(field.type==='checkbox'?e.target.checked:e.target.value),required:Boolean(field.required),placeholder:field.placeholder||''};const label=<span>{friendlyField(field.label)}{field.required&&<i className="required-mark">Required</i>}</span>;const bounds=termDateFields.includes(field.key)?academicYearBounds(values?.academicYear||values?.currentYear):null;return <label className={`form-field ${field.type==='textarea'||field.type==='json'?'span-2':''}`}>{label}{field.type==='textarea'||field.type==='json'?<textarea {...common} rows={field.type==='json'?5:3} spellCheck="false"/>:field.type==='select'||field.type==='boolean-select'?<select {...common}><option value="">Choose an option</option>{(field.options||[]).filter(Boolean).map(option=><option key={option} value={option}>{field.rawOptions?option:titleCase(option)}</option>)}</select>:field.type==='checkbox'?<input type="checkbox" checked={Boolean(value)} onChange={common.onChange}/>:<input type={termDateFields.includes(field.key)?'date':['email','number'].includes(field.type)?field.type:'text'} min={bounds?.min} max={bounds?.max} {...common}/>}</label>}

function actionTitle(action){const first=String(action.help||'').split(/[.!?]/)[0].trim();return first?first.charAt(0).toUpperCase()+first.slice(1):'Update information';}
function buttonTitle(action){if(action.method==='GET')return action.fields.some(field=>field.key==='q'||field.key==='search')?'Search':'Load information';if(action.method==='POST')return action.upload?'Import file':/bachelor/i.test(action.help)?'Add bachelor project':/assign/i.test(action.help)?'Assign advisor':/add/i.test(action.help)?'Add advisor':/create/i.test(action.help)?'Create':'Submit';if(action.method==='DELETE')return 'Remove';return 'Save changes';}
const termDateFields=['termStart','termEnd','teachingStart','teachingEnd','advisingDeadline','swapDeadline'];
function academicYearBounds(year){const match=/^(\d{4})-(\d{4})$/.exec(String(year||'').trim());if(!match)return null;const start=Number(match[1]);const end=Number(match[2]);if(end!==start+1)return null;return {min:`${start}-01-01`,max:`${end}-12-31`};}
function validateTermDates(values){if(!values||!termDateFields.some(key=>values[key]))return null;const academicYear=values.academicYear||values.currentYear;const bounds=academicYearBounds(academicYear);if(!bounds)return 'Academic year must use consecutive years, like 2029-2030.';for(const key of termDateFields){const value=values[key];if(value&&(value<bounds.min||value>bounds.max))return `${friendlyField(key)} must be between ${bounds.min} and ${bounds.max}.`;}if(values.termStart&&values.termEnd&&values.termStart>=values.termEnd)return 'Term starts must be before term ends.';if(values.teachingStart&&values.teachingEnd&&values.teachingStart>=values.teachingEnd)return 'Teaching starts must be before teaching ends.';if(values.termStart&&values.termEnd&&values.teachingStart&&(values.teachingStart<values.termStart||values.teachingStart>values.termEnd))return 'Teaching starts must fall within the term.';if(values.termStart&&values.termEnd&&values.teachingEnd&&(values.teachingEnd<values.termStart||values.teachingEnd>values.termEnd))return 'Teaching ends must fall within the term.';for(const key of ['advisingDeadline','swapDeadline']){if(values.termStart&&values.termEnd&&values[key]&&(values[key]<values.termStart||values[key]>values.termEnd))return `${friendlyField(key)} must fall within the term.`;}return null;}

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
          <p>{action.help}</p>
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
 const [base]=useState((import.meta.env.VITE_API_BASE_URL||'http://localhost:4000').replace(/\/$/,''));const [token,setToken]=useState(sessionStorage.getItem('ussmToken')||'');const [user,setUser]=useState(savedUser);
 const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [authError,setAuthError]=useState('');const [busy,setBusy]=useState(false);
 const [recovery,setRecovery]=useState(false);const [resetEmail,setResetEmail]=useState('');const [resetOtp,setResetOtp]=useState('');const [newPassword,setNewPassword]=useState('');const [resetSent,setResetSent]=useState(false);const [resetMessage,setResetMessage]=useState('');const [resetCode,setResetCode]=useState('');const [resetError,setResetError]=useState(false);
 const [active, setActive] = useState(() =>
  new URLSearchParams(window.location.search).has('calendar')
    ? '31'
    : new URLSearchParams(window.location.search).has('extraHoursPayment') ? '90' : 'home'
 );

 const role = normalizeRole(user?.role);

 const features = (dashboards[role] || [])
  .filter(item => !(role === 'coordinator' && [85, 86, 112].includes(item.id)))
  .map(item =>
    role === 'coordinator' && item.id === 111
      ? { ...item, title: 'Search / filter submitted graduation plans' }
      : item
  );

 // Advising students: the old page ids now live as tabs inside four hub pages, so anything that
 // still opens an old id (notifications, payment return links) lands on the right tab.
 const HUB_ALIAS = {
  '31': ['hub-schedule', 'weekly'], '33': ['hub-schedule', 'courses'], '49': ['hub-schedule', 'processed'],
  '54': ['hub-transcript', 'history'], '55': ['hub-transcript', 'transcript'], '56': ['hub-transcript', 'transcript'],
  '84': ['hub-extra-hours', 'history'], 'extra-hours-request-history': ['hub-extra-hours', 'history'], '90': ['hub-extra-hours', 'approved'],
  '89': ['hub-wallet', 'wallet'], 'extra-hours-payment-history': ['hub-extra-hours', 'payments'],
  'accepted-graduation-plan': ['hub-graduation', 'plan'], 'my-exit-exam-requests': ['hub-graduation', 'exit']
 };
 // Coordinator: the same idea. Old page ids open the matching tab of the new hub pages.
 const COORD_ALIAS = {
  '6': ['hub-c-students', 'directory'], '11': ['hub-c-students', 'membership'], '14': ['hub-c-students', 'assignment'], '83': ['hub-c-students', 'requests'],
  '28': ['hub-c-templates', 'create'], '29': ['hub-c-templates', 'update'], '30': ['hub-c-templates', 'assign'],
  '31': ['hub-c-records', 'weekly'], '54': ['hub-c-records', 'history'], '55': ['hub-c-records', 'transcript'], '56': ['hub-c-records', 'transcript'],
  '58': ['hub-c-records', 'preferences'], '61': ['hub-c-records', 'mandatory'],
  '64': ['hub-c-advising', 'builder'], '60': ['hub-c-advising', 'bachelor'], '63': ['hub-c-advising', 'slots'], '66': ['hub-c-advising', 'summary'], '123': ['hub-c-advising', 'activity'],
  '103': ['hub-c-graduation', 'filter'], '110': ['hub-c-graduation', 'filter'], '111': ['hub-c-graduation', 'filter'], '112': ['hub-c-graduation', 'filter'], '109': ['hub-c-graduation', 'exit'],
  '84': ['hub-c-extra-hours', 'requests'], 'extra-hours-request-history': ['hub-c-extra-hours', 'history'], '98': ['hub-c-extra-hours', 'finance'],
  '122': ['hub-c-pending', 'pending'], '65': ['hub-c-pending', 'removals']
 };
 const hubAlias = role === 'advising-student' ? HUB_ALIAS[String(active)] : role === 'coordinator' ? COORD_ALIAS[String(active)] : null;
 const activeId = hubAlias ? hubAlias[0] : String(active);
 const selected = features.find(item => String(item.id) === activeId);
 async function signIn(event){event.preventDefault();setBusy(true);setAuthError('');try{const response=await fetch(`${base}/api/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:email.trim().toLowerCase(),password})});const data=await response.json();if(!response.ok)throw Error(data.message||data.error||'We couldn’t sign you in. Check your details and try again.');const account=data.user||{};const signedRole=normalizeRole(account.role);if(!dashboards[signedRole])throw Error('This account does not have a supported stakeholder role.');setToken(data.token);setUser(account);setActive('home');sessionStorage.setItem('ussmToken',data.token);sessionStorage.setItem('ussmUser',JSON.stringify(account));setPassword('');}catch(error){setAuthError(error.message);}finally{setBusy(false);}}
 async function sendReset(event){event.preventDefault();setBusy(true);setResetMessage('');setResetError(false);try{const endpoint=resetSent?'/api/auth/reset-password':'/api/auth/forgot-password';const normalizedEmail=resetEmail.trim().toLowerCase();const body=resetSent?{email:normalizedEmail,otp:resetOtp.trim(),newPassword}:{email:normalizedEmail};const response=await fetch(`${base}${endpoint}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await response.json().catch(()=>({}));if(!response.ok){setResetError(true);setResetMessage(data.message||'We couldn’t process that request. Please try again.');}else if(resetSent){setRecovery(false);setResetSent(false);setResetEmail('');setResetOtp('');setNewPassword('');setResetCode('');setResetMessage('');setAuthError('');}else{setResetEmail(normalizedEmail);setResetMessage(data.message||'Check your email for the reset code.');setResetCode(data.otp||'');setResetSent(true);}}catch(error){setResetError(true);setResetMessage(`Cannot reach the API at ${base}. Make sure the backend server is running, then try again.`);}finally{setBusy(false);}}
 async function signOut(){setBusy(true);try{await fetch(`${base}/api/auth/logout`,{method:'POST',headers:{Authorization:`Bearer ${token}`}});}catch{}finally{sessionStorage.removeItem('ussmToken');sessionStorage.removeItem('ussmUser');setToken('');setUser(null);setActive('home');setBusy(false);}}

 if(!user)return <div className="login-shell"><div className="login-box"><div className="logo"><span>US</span><div><b>University Schedule</b><small>Management System</small></div></div>{!recovery?<><div className="login-kicker">UNIVERSITY SERVICES</div><h1>Welcome back</h1><p>Sign in to continue to your stakeholder workspace.</p><form onSubmit={signIn}><label>Email address<input type="email" autoComplete="username" required placeholder="name@guc.edu.eg" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary-button" disabled={busy}>{busy?'Signing in…':'Sign in'}</button></form><button className="text-button" onClick={()=>{setRecovery(true);setResetSent(false);setResetMessage('');}}>Forgot password?</button>{authError&&<div className="error-banner" role="alert">{authError}</div>}<div className="login-hint">Use the account details provided by your university.</div></>:<><button className="text-button back-button" onClick={()=>{setRecovery(false);setResetMessage('');}}>← Back to sign in</button><div className="login-kicker">ACCOUNT RECOVERY</div><h1>{resetSent?'Create a new password':'Reset your password'}</h1><p>{resetSent?'Enter the code sent to your email and choose a new password.':'We’ll send a one-time code to your university email.'}</p><form onSubmit={sendReset}><label>Email address<input type="email" required value={resetEmail} onChange={e=>setResetEmail(e.target.value)}/></label>{resetSent&&<><label>One-time code<input required value={resetOtp} onChange={e=>setResetOtp(e.target.value)}/></label><label>New password<input type="password" required value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label></>}<button className="primary-button" disabled={busy}>{busy?'Please wait…':resetSent?'Update password':'Send reset code'}</button></form>{resetCode&&<div className="verification-code"><span>Your verification code</span><b>{resetCode}</b></div>}{resetMessage&&<div className={`notice ${resetError?'error-notice':'success-notice'}`} role="status">{resetMessage}</div>}</>}</div></div>;

return (
  <div className="app-shell">
    <header className="top-header">
      <div className="logo">
        <span>US</span>
        <div>
          <b>University Schedule</b>
          <small>Student and academic services</small>
        </div>
      </div>

      <div className="account-area">
        <div className="account-details">
          <b>{user.name || user.fullName}</b>
          <small>{roleNames[role]} · {user.email}</small>
        </div>
        <button
          className="secondary-button"
          onClick={() => setActive('profile')}
        >
          My profile
        </button>
        <button
          className="logout-button"
          disabled={busy}
          onClick={signOut}
        >
          Sign out
        </button>
      </div>
    </header>

    <div className="page-layout">
      <aside className="sidebar">
        <div className="sidebar-title">Workspace</div>

        <button
          className={`side-link ${active === 'home' ? 'chosen' : ''}`}
          onClick={() => setActive('home')}
        >
          <span className="nav-icon">⌂</span>Overview
        </button>

        {features.map((item, index) => (
          <button
            key={`${item.id}-${index}`}
            className={`side-link ${
              activeId === String(item.id) || (active === 'profile' && item.id === 4) ? 'chosen' : ''
            }`}
            onClick={() => setActive(String(item.id))}
          >
            <span className="nav-icon">
              {['◷', '▤', '◎', '◇', '□'][index % 5]}
            </span>
            <span>{item.title}</span>
          </button>
        ))}
      </aside>

      <main className="workspace">
        {active === 'home' ? (
          <>
            <section className="welcome-card">
              <div>
                <div className="eyebrow">{roleNames[role]}</div>
                <h1>
                  Welcome, {user.name || user.fullName || 'there'}
                </h1>
                <p>
                  Access the services available in your university workspace.
                </p>
              </div>
              <div className="welcome-mark">US</div>
            </section>

            <h2 className="section-heading">Your services</h2>

            <div className="home-grid">
              {features.map((item, index) => (
                <button
                  key={`${item.id}-${index}`}
                  className="home-feature"
                  onClick={() => setActive(String(item.id))}
                >
                  <span className="service-icon">
                    {['◷', '▤', '◎', '◇', '□'][index % 5]}
                  </span>
                  <b>{item.title}</b>
                  <small>
                    {item.status === 'indirect'
                      ? 'Handled automatically'
                      : item.status === 'unavailable'
                      ? 'Currently unavailable'
                      : 'Open service'}
                  </small>
                  <span className="service-arrow">›</span>
                </button>
              ))}
            </div>
          </>
        ) : active === 'profile' || (selected && selected.id === 4) ? (
          <ProfilePage
            user={user}
            token={token}
            base={base}
          />
        ) : selected && selected.id === 5 ? (
          <NotificationsPage
            base={base}
            token={token}
            user={user}
            onOpen={setActive}
          />
        ) : selected && role === 'coordinator' && selected.id === 14 ? (
          <AdvisorAssignments base={base} token={token} />
        ) : selected &&
          role === 'advising-student' &&
          selected.id === 15 ? (
          <AssignedAdvisorPage
            base={base}
            token={token}
            user={user}
          />
        ) : selected && role === 'advising-student' && selected.id === 'hub-schedule' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="My schedule"
            intro="Your weekly schedule, registered course details, and the processed schedule you can print or save."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'weekly', label: 'Weekly schedule', render: () => <ProcessedSchedulePage base={base} token={token} user={user} mode="weekly" allowStudentSelection={false} />},
              {id: 'courses', label: 'Registered course details', render: () => <RegisteredCoursesPage base={base} token={token} itemId={33} />},
              {id: 'processed', label: 'Print or save schedule', render: () => <ProcessedSchedulePage base={base} token={token} user={user} />},
            ]}
          />
        ) : selected && role === 'advising-student' && selected.id === 'hub-transcript' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Transcript and academic history"
            intro="Your transcript by academic year, which you can print or save as a PDF, and your academic history."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'transcript', label: 'Transcript', render: () => <TranscriptPage item={selected} base={base} token={token} user={user} selfView />},
              {id: 'history', label: 'Academic history', render: () => <AcademicHistoryPage base={base} token={token} user={user} selfView />},
            ]}
          />
        ) : selected && role === 'advising-student' && selected.id === 'hub-extra-hours' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Extra credit hours"
            intro="Follow your extra credit-hours requests, pay or defer the ones the Coordinator approved, and review your payments."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'history', label: 'Request history', render: () => <ExtraHoursRequestHistoryPage key={token} base={base} token={token} />},
              {id: 'approved', label: 'Approved extra hours', render: () => <ApprovedExtraHoursPage base={base} token={token} />},
              {id: 'payments', label: 'Payment history', render: () => <ExtraHoursPaymentHistoryPage key={token} base={base} token={token} />},
            ]}
          />
        ) : selected && role === 'advising-student' && selected.id === 'hub-graduation' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Graduation plan and exit exam"
            intro="Your accepted graduation plan and the status of exit-exam requests submitted for you."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'plan', label: 'Accepted graduation plan', render: () => <AcceptedGraduationPlanPage key={token} base={base} token={token} />},
              {id: 'exit', label: 'Exit-exam requests', render: () => <MyExitExamRequestsPage key={token} base={base} token={token} />},
            ]}
          />
        ) : selected && role === 'coordinator' && selected.id === 'hub-c-students' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Students and advisors"
            intro="Search the student directory, manage advisor membership, assign advisors and review advisor requests."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'directory', label: 'Student directory', render: () => <StudentDirectory base={base} token={token} />},
              {id: 'membership', label: 'Advisor membership', render: () => <AdvisorMembershipPage base={base} token={token} user={user} />},
              {id: 'assignment', label: 'Advisor assignment', render: () => <AdvisorAssignments base={base} token={token} />},
              {id: 'requests', label: 'Advisor requests', render: () => <AdvisorRequestsPage base={base} token={token} />},
            ]}
          />
        ) : selected && role === 'coordinator' && selected.id === 'hub-c-templates' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Schedule templates and groups"
            intro="Create or update normal-student schedule templates and assign students to study groups."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'create', label: 'Create template', render: () => <FeatureView item={coordinatorParts.tplCreate} user={user} token={token} base={base} />},
              {id: 'update', label: 'Update template', render: () => <FeatureView item={coordinatorParts.tplUpdate} user={user} token={token} base={base} />},
              {id: 'assign', label: 'Assign student to group', render: () => <FeatureView item={coordinatorParts.tplAssign} user={user} token={token} base={base} />},
            ]}
          />
        ) : selected && role === 'coordinator' && selected.id === 'hub-c-records' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Student records"
            intro="Look up a student’s weekly schedule, academic history, transcript, submitted preferences and mandatory-course candidates."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'weekly', label: 'Weekly schedule', render: () => <ProcessedSchedulePage base={base} token={token} user={user} mode="weekly" allowStudentSelection />},
              {id: 'history', label: 'Academic history', render: () => <AcademicHistoryPage base={base} token={token} user={user} selfView={false} />},
              {id: 'transcript', label: 'Transcript', render: () => <TranscriptPage item={coordinatorParts.transcript} base={base} token={token} user={user} selfView={false} />},
              {id: 'preferences', label: 'Submitted preferences', render: () => <SubmittedPreferencesPage base={base} token={token} />},
              {id: 'mandatory', label: 'Mandatory courses', render: () => <MandatoryCoursesPage base={base} token={token} />},
            ]}
          />
        ) : selected && role === 'coordinator' && selected.id === 'hub-c-advising' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Advising schedules"
            intro="Build advising schedules, add bachelor projects, review slot-change requests and follow advising activity."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'builder', label: 'Build schedule', render: () => <AdvisingScheduleBuilderPage base={base} token={token} user={user} />},
              {id: 'bachelor', label: 'Bachelor project', render: () => <FeatureView item={coordinatorParts.bachelorProject} user={user} token={token} base={base} />},
              {id: 'slots', label: 'Slot-change requests', render: () => <AdvisingSlotChangeRequests base={base} token={token} user={user} />},
              {id: 'summary', label: 'Advising summary', render: () => <AdvisingSummaryPage base={base} token={token} />},
              {id: 'activity', label: 'Schedule activity', render: () => <ScheduleActivityHistoryPage base={base} token={token} />},
            ]}
          />
        ) : selected && role === 'coordinator' && selected.id === 'hub-c-graduation' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Graduation plans and exit exams"
            intro="Search and filter submitted graduation plans, review them, and handle exit-exam requests."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'filter', label: 'Search and filter plans', render: () => <GraduationPlansPage base={base} token={token} />},
              {id: 'exit', label: 'Exit-exam requests', render: () => <ExitExamRequestsPage base={base} token={token} />},
            ]}
          />
        ) : selected && role === 'coordinator' && selected.id === 'hub-c-extra-hours' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Extra credit hours"
            intro="Approve or reject extra credit-hours requests, follow request history and review financial records."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'requests', label: 'Requests', render: () => <ExtraHoursPage base={base} token={token} />},
              {id: 'history', label: 'Request history', render: () => <ExtraHoursRequestHistoryPage key={token} base={base} token={token} />},
              {id: 'finance', label: 'Financial records', render: () => <ExtraHoursFinancialRecordsPage base={base} token={token} />},
            ]}
          />
        ) : selected && role === 'coordinator' && selected.id === 'hub-c-pending' ? (
          <SectionHub
            key={`${activeId}-${hubAlias?.[1] || ''}`}
            title="Pending work and removals"
            intro="See what is waiting for action and review mandatory-course removal requests."
            initialTab={hubAlias?.[1]}
            tabs={[
              {id: 'pending', label: 'Pending-work dashboard', render: () => <PendingWorkPage base={base} token={token} />},
              {id: 'removals', label: 'Removal requests', render: () => <RemovalRequestsPage base={base} token={token} />},
            ]}
          />
        ) : selected && role === 'advising-student' && selected.id === 'hub-wallet' ? (
          <WalletPage base={base} token={token} user={user} />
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
        ) : selected && role === 'advising-student' && selected.id === 119 ? (
          <SlotChangePage base={base} token={token} />
        ) : selected && selected.id === 34 ? (
          <SwapPage base={base} token={token} user={user} />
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
          <SubmittedPreferencesPage base={base} token={token} />
        ) : selected &&
          role === 'administrator' &&
          selected.id === 22 ? (
          <CreateOfferingPage base={base} token={token} />
        ) : selected && selected.id === 23 ? (
          <OfferingsBrowserPage base={base} token={token} />
        ) : selected && selected.id === 25 ? (
          <UpdateOfferingPage base={base} token={token} />
        ) : selected && selected.title === 'Delete offering or slot' ? (
          <DeleteOfferingPage base={base} token={token} />
        ) : selected && role === 'administrator' && selected.id === 19 ? (
          <CourseCataloguePage base={base} token={token} />
        ) : selected &&
          role === 'advisor' &&
          selected.id === 50 ? (
          <FilteredAdvisingStudentList base={base} token={token} />
        ) : selected && selected.id === 110 && ['advisor', 'coordinator'].includes(role) ? (
          <SubmittedGraduationPlansPage base={base} token={token} user={user} />
        ) : selected && role === 'coordinator' && selected.id === 111 ? (
          <GraduationPlansPage base={base} token={token} />
        ) : selected && role === 'coordinator' && selected.id === 109 ? (
          <ExitExamRequestsPage base={base} token={token} />
        ) : selected && ['coordinator', 'advisor', 'advising-student'].includes(role) && selected.id === 'extra-hours-request-history' ? (
          <ExtraHoursRequestHistoryPage key={token} base={base} token={token} />
        ) : selected && ['advisor', 'advising-student'].includes(role) && selected.id === 84 ? (
          <ExtraHoursRequestHistoryPage key={token} base={base} token={token} />
        ) : selected && role === 'coordinator' && selected.id === 84 ? (
          <ExtraHoursPage base={base} token={token} />
        ) : selected && role === 'coordinator' && selected.id === 65 ? (
          <RemovalRequestsPage base={base} token={token} />
        ) : selected && role === 'coordinator' && selected.id === 122 ? (
          <PendingWorkPage base={base} token={token} />
        ) : selected && selected.id === 6 ? (
          <StudentDirectory base={base} token={token} />
        ) : selected && selected.id === 49 ? (
          <ProcessedSchedulePage base={base} token={token} user={user} />
        ) : selected &&
          selected.id === 129 &&
          ['normal-student', 'advising-student'].includes(role) ? (
          <CalendarSyncPage base={base} token={token} />
        ) : selected &&
          [32, 33].includes(selected.id) &&
          ['normal-student', 'advising-student'].includes(role) ? (
          <RegisteredCoursesPage base={base} token={token} itemId={selected.id} />
        ) : selected &&
          selected.id === 54 &&
          ['advising-student', 'advisor', 'coordinator'].includes(role) ? (
          <AcademicHistoryPage
            base={base}
            token={token}
            user={user}
            selfView={role === 'advising-student'}
          />
        ) : selected &&
          (selected.id === 55 || selected.id === 56) ? (
          <TranscriptPage
            item={selected}
            base={base}
            token={token}
            user={user}
            selfView={role === 'advising-student'}
          />
        ) : selected && selected.id === 61 ? (
          <MandatoryCoursesPage base={base} token={token} />
        ) : selected && selected.id === 103 && role === 'advisor' ? (
          <AdvisorWorkspace base={base} token={token} />
                ) : selected && selected.id === 62 ? (
          <ScheduleDraftPreferencesPage base={base} token={token} />
        ) : selected &&
          selected.id === 123 &&
          ['coordinator', 'administrator'].includes(role) ? (
          <ScheduleActivityHistoryPage base={base} token={token} />
        ) : selected &&
          selected.id === 98 &&
          ['coordinator', 'administrator'].includes(role) ? (
          <ExtraHoursFinancialRecordsPage base={base} token={token} />
        ) : selected &&
          selected.id === 63 &&
          ['advisor', 'coordinator'].includes(role) ? (
          <AdvisingSlotChangeRequests
            base={base}
            token={token}
            user={user}
          />
        ) : selected &&
          selected.id === 64 &&
          ['advisor', 'coordinator'].includes(role) ? (
          <AdvisingScheduleBuilderPage base={base} token={token} user={user} />
        ) : selected &&
          selected.id === 66 &&
          ['advisor', 'coordinator', 'administrator'].includes(role) ? (
          <AdvisingSummaryPage base={base} token={token} />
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
        )}

        <footer>
          University Schedule Management System <span>·</span>{' '}
          {roleNames[role]} workspace
        </footer>
      </main>
    </div>
  </div>
);}

function FeatureView({ item, user, token, base }) {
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
  const templateAction = actions.find((action) => action.template);
  const assignGroupAction = actions.find((action) => action.assignGroup);

  if (assignGroupAction) {
    return (
      <section className="feature-view">
        <div className="feature-view-head">
          <div>
            <div className="breadcrumb">University services › {item.title}</div>
            <h1>{item.title}</h1>
            <p>{item.note || 'Manage and review your university information.'}</p>
          </div>
          <span className="status-chip">Available</span>
        </div>
        <div className="action-stack">
          <AssignGroupForm
            base={base}
            token={token}
            title={actionTitle(assignGroupAction)}
            help={assignGroupAction.help}
            ResultPanel={ResultPanel}
          />
        </div>
      </section>
    );
  }

  if (templateAction) {
    return (
      <section className="feature-view">
        <div className="feature-view-head">
          <div>
            <div className="breadcrumb">University services › {item.title}</div>
            <h1>{item.title}</h1>
            <p>{item.note || templateAction.help}</p>
          </div>
          <span className="status-chip">Available</span>
        </div>
        <div className="action-stack">
          <ScheduleTemplateForm
            mode={templateAction.template}
            base={base}
            token={token}
            title={actionTitle(templateAction)}
            help={templateAction.help}
            ResultPanel={ResultPanel}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="feature-view">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › {item.title}</div>
          <h1>{item.title}</h1>
          <p>{item.note || 'Manage and review your university information.'}</p>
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
      </div>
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