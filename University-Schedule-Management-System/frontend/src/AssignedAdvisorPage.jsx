import {useCallback, useEffect, useState} from 'react';

export default function AssignedAdvisorPage({base,token,user}){
 const [advisor,setAdvisor]=useState(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [reload,setReload]=useState(0);
 const loadProfile=useCallback(async()=>{
  setLoading(true);setError('');
  try{const response=await fetch(`${base.replace(/\/$/,'')}/api/auth/profile`,{headers:token?{Authorization:`Bearer ${token}`}:{}});const data=await response.json();if(!response.ok)throw Error(data.message||data.error||'We couldn’t load your advisor information.');setAdvisor(data.assignedAdvisor||null);}
  catch(err){setAdvisor(null);setError(err.message||'We couldn’t load your advisor information.');}
  finally{setLoading(false);}
 },[base,token]);
 useEffect(()=>{loadProfile();},[loadProfile,reload]);
 const name=advisor?.name||advisor?.fullName;
 return <section className="assigned-advisor-page">
  <div className="feature-view-head"><div><div className="breadcrumb">University services <span>›</span> Student support</div><h1>Assigned advisor</h1><p>View the advisor currently assigned to your account.</p></div><span className="status-chip">Advisor information</span></div>
  {loading?<div className="advisor-profile-loading" role="status"><span className="transcript-spinner"/>Loading your advisor information…</div>:error?<div className="notice error-notice advisor-profile-notice" role="alert"><span className="notice-icon">!</span><div><b>We couldn’t load your assigned advisor</b><p>{error}</p><button type="button" className="quiet-button" onClick={()=>setReload(value=>value+1)}>Try again</button></div></div>:advisor?<article className="assigned-advisor-profile"><div className="assigned-advisor-profile-top"><span className="assigned-advisor-profile-avatar">{(name||'?').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><div><span className="assigned-advisor-eyebrow">YOUR ADVISOR</span><h2>{name||'Advisor'}</h2><span className="assigned-status"><i/>Currently assigned</span></div></div><div className="assigned-advisor-contact"><span className="assigned-advisor-email-icon">@</span><div><span>GUC email</span><a href={`mailto:${advisor.email}`}>{advisor.email||'Email unavailable'}</a></div></div><footer>Advisor assignment is shown from your university account.</footer></article>:<article className="no-assigned-advisor"><span className="no-advisor-icon">i</span><h2>No advisor assigned</h2><p>You do not currently have an advisor assigned to your account. Please contact your coordinator if you need assistance.</p><span className="student-account-email">Signed in as {user?.email}</span></article>}
 </section>;
}
