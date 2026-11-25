import { Loading, PageHead, initialsOf, useEnhanced } from './Enhanced.jsx';
import { Icon } from './CourseHubParts.jsx';
import './assigned-advisor.css';
import {useCallback, useEffect, useState} from 'react';

const MailIcon=()=><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7.5 8 6 8-6"/></svg>;

function AdvisorCard({name,email}){
 const [copied,setCopied]=useState(false);
 useEffect(()=>{if(!copied)return undefined;const timer=window.setTimeout(()=>setCopied(false),1800);return()=>window.clearTimeout(timer);},[copied]);
 async function copy(){try{await navigator.clipboard.writeText(email);setCopied(true);}catch{/* the address stays selectable */}}
 return <article className="aa-card">
  <div className="aa-hero">
   <span className="aa-avatar" aria-hidden="true">{initialsOf(name)}</span>
   <span className="aa-kicker">YOUR ADVISOR</span>
   <h2>{name||'Advisor'}</h2>
   <span className="aa-status"><i aria-hidden="true"/>Currently assigned</span>
  </div>
  <div className="aa-side">
   <div className="aa-contact">
    <span className="aa-contact-icon" aria-hidden="true"><MailIcon/></span>
    <div><span>GUC email</span>{email?<a href={`mailto:${email}`}>{email}</a>:<b>Email unavailable</b>}</div>
    {email&&<button type="button" className={`aa-copy${copied?' is-copied':''}`} aria-label={copied?'Email copied':'Copy email'} title={copied?'Copied':'Copy email'} onClick={copy}><Icon name={copied?'check':'copy'} size={18}/></button>}
   </div>
   <p className="aa-note"><Icon name="cap" size={20}/>Advisor assignment is shown from your university account.</p>
  </div>
 </article>;
}

export default function AssignedAdvisorPage({base,token,user}){
 const enhanced=useEnhanced();
 const [advisor,setAdvisor]=useState(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [reload,setReload]=useState(0);
 const loadProfile=useCallback(async()=>{
  setLoading(true);setError('');
  try{const response=await fetch(`${base.replace(/\/$/,'')}/api/auth/profile`,{headers:token?{Authorization:`Bearer ${token}`}:{}});const data=await response.json();if(!response.ok)throw Error(data.message||data.error||'We couldn’t load your advisor information.');setAdvisor(data.assignedAdvisor||null);}
  catch(err){setAdvisor(null);setError(err.message||'We couldn’t load your advisor information.');}
  finally{setLoading(false);}
 },[base,token]);
 useEffect(()=>{loadProfile();},[loadProfile,reload]);
 const name=advisor?.name||advisor?.fullName;
 return <section className={`assigned-advisor-page${enhanced?" eh eh-page":""}`}>
  {enhanced ? <PageHead title="Assigned advisor"/> : <div className="feature-view-head"><div><div className="breadcrumb">University services <span>›</span> Student support</div><h1>Assigned advisor</h1></div><span className="status-chip">Advisor information</span></div>}
  {loading?<Loading rows={2} label="Loading your advisor information…"><div className="advisor-profile-loading" role="status"><span className="transcript-spinner"/>Loading your advisor information…</div></Loading>:error?<div className="notice error-notice advisor-profile-notice" role="alert"><span className="notice-icon">!</span><div><b>We couldn’t load your assigned advisor</b><p>{error}</p><button type="button" className="quiet-button" onClick={()=>setReload(value=>value+1)}>Try again</button></div></div>:advisor&&enhanced?<AdvisorCard name={name} email={advisor.email}/>:advisor?<article className="assigned-advisor-profile"><div className="assigned-advisor-profile-top"><span className="assigned-advisor-profile-avatar">{(name||'?').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><div><span className="assigned-advisor-eyebrow">YOUR ADVISOR</span><h2>{name||'Advisor'}</h2><span className="assigned-status"><i/>Currently assigned</span></div></div><div className="assigned-advisor-contact"><span className="assigned-advisor-email-icon">@</span><div><span>GUC email</span><a href={`mailto:${advisor.email}`}>{advisor.email||'Email unavailable'}</a></div></div><footer>Advisor assignment is shown from your university account.</footer></article>:<article className={`no-assigned-advisor${enhanced?' aa-none':''}`}><span className="no-advisor-icon">i</span><h2>No advisor assigned</h2><p>You do not currently have an advisor assigned to your account. Please contact your coordinator if you need assistance.</p><span className="student-account-email">Signed in as {user?.email}</span></article>}
 </section>;
}
