import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import {useEffect, useRef, useState} from 'react';

// Requirements 123-126 (Coordinator / Administrator).
// Used twice: the global history page (all advising students) and inside one student's advising details (studentId given).

const EMPTY={q:'',action:'',dateFrom:'',dateTo:''};
const when=v=>v?new Date(v).toLocaleString():'—';
const toQuery=params=>new URLSearchParams(Object.entries(params).filter(([,v])=>v)).toString();

async function request(base,path,token){
 const r=await fetch(`${base.replace(/\/$/,'')}${path}`,{headers:{Authorization:`Bearer ${token}`}});
 if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.message||'Request failed');}
 return r;
}

export default function ScheduleActivityHistory({base,token,studentId='',compact=false}){
 const [filters,setFilters]=useState(EMPTY);
 const [entries,setEntries]=useState([]);
 const [truncated,setTruncated]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [exporting,setExporting]=useState(false);
 const [exportMsg,setExportMsg]=useState(null);
 const [reloadKey,setReloadKey]=useState(0);
 const version=useRef(0);
 const set=(key,value)=>setFilters(f=>({...f,[key]:value}));
 const query=toQuery({...filters,studentId});

 useEffect(()=>{
  const id=++version.current;
  setLoading(true);setError('');
  const timer=setTimeout(async()=>{
   try{
    const d=await(await request(base,`/api/schedule-activity${query?`?${query}`:''}`,token)).json();
    if(id!==version.current)return;
    setEntries(d.entries||[]);setTruncated(Boolean(d.truncated));
   }catch(e){if(id===version.current){setEntries([]);setError(e.message);}}
   finally{if(id===version.current)setLoading(false);}
  },filters.q?300:0);
  return()=>clearTimeout(timer);
 },[query,base,token,filters.q,reloadKey]);

 async function exportCsv(){
  setExporting(true);setExportMsg(null);
  try{
   const blob=await(await request(base,`/api/schedule-activity/export${query?`?${query}`:''}`,token)).blob();
   const url=URL.createObjectURL(blob);
   const a=document.createElement('a');
   a.href=url;a.download=`schedule-activity-history${studentId?`-${studentId}`:''}-${new Date().toISOString().slice(0,10)}.csv`;
   a.click();URL.revokeObjectURL(url);
   setExportMsg({ok:true,text:`Exported ${entries.length} entr${entries.length===1?'y':'ies'} exactly as displayed.`});
  }catch(e){setExportMsg({ok:false,text:e.message});}
  finally{setExporting(false);}
 }

 const hasFilters=Object.values(filters).some(Boolean);
 const bar=(
  <SearchBar value={filters.q} onChange={v=>set('q',v)} ariaLabel="Search schedule activity" placeholder={studentId?'Search by staff name or GUC email':'Search by student ID, staff name or GUC email'} activeCount={Object.entries(filters).filter(([k,v])=>k!=='q'&&v).length}>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:12}}>
   <label className="form-field"><span>Action</span><select value={filters.action} onChange={e=>set('action',e.target.value)}><option value="">All actions</option><option value="Processed">Processed</option><option value="Reopened">Reopened</option></select></label>
   <label className="form-field"><span>From date</span><input type="date" value={filters.dateFrom} max={filters.dateTo||undefined} onChange={e=>set('dateFrom',e.target.value)}/></label>
   <label className="form-field"><span>To date</span><input type="date" value={filters.dateTo} min={filters.dateFrom||undefined} onChange={e=>set('dateTo',e.target.value)}/></label>
  </div>
  </SearchBar>
 );
 return <>
 {!compact&&<div className="ssl-search gp-form sb-host">{bar}</div>}
 <section className="student-picker" style={compact?{marginTop:16}:undefined}>
  {compact&&<h3 style={{margin:'0 0 8px'}}>Schedule activity history</h3>}
   {compact&&bar}
  <div className="picker-head" style={{marginTop:14}}>
   <p>{loading?'Loading…':`${entries.length} entr${entries.length===1?'y':'ies'}${truncated?' (showing the newest 1,000 — narrow the filters to see others)':''}`}</p>
   <span style={{display:'flex',gap:8}}>
    <button type="button" className="quiet-button" onClick={()=>setReloadKey(k=>k+1)}>Refresh</button>
    <ClearButton type="button" className="quiet-button" disabled={!hasFilters} onClear={()=>setFilters(EMPTY)}>Clear</ClearButton>
    <button type="button" className="secondary-button" disabled={exporting||loading||!entries.length} onClick={exportCsv}>{exporting?'Exporting…':'Export CSV'}</button>
   </span>
  </div>
  {exportMsg&&<div className={`notice ${exportMsg.ok?'success-notice':'error-notice'}`} role="status" style={{marginTop:10}}><span className="notice-icon">{exportMsg.ok?'✓':'!'}</span><div>{exportMsg.text}</div></div>}
  {error?<div className="notice error-notice" role="alert" style={{marginTop:10}}><span className="notice-icon">!</span><div>{error}</div></div>
  :entries.length?<div className="data-table-wrap" style={{marginTop:10}}><table className="data-table">
    <thead><tr><th>Student ID</th><th>Action</th><th>Version</th><th>Staff member</th><th>GUC email</th><th>Role</th><th>Date and time</th><th>Reopening reason</th></tr></thead>
    <tbody>{entries.map(e=><tr key={e.id}><td>{e.studentId}</td><td>{e.action}</td><td>v{e.scheduleVersion}</td><td>{e.staffName||'—'}</td><td>{e.staffEmail||'—'}</td><td>{e.staffRole||'—'}</td><td>{when(e.performedAt)}</td><td>{e.action==='Reopened'?(e.reopeningReason||'Not recorded'):'—'}</td></tr>)}</tbody>
   </table></div>
  :<div className="workflow-state" style={{marginTop:10}}>{loading?'Loading history…':hasFilters?'No schedule activity matches your search or filters.':studentId?'This student\'s schedule has not been processed or reopened yet.':'No schedules have been processed or reopened yet.'}</div>}
 </section>
 </>;
}