import ClearButton from './ClearButton.jsx';
import {useEffect, useRef, useState} from 'react';

// Requirements 98-101 and 127 (Coordinator / Administrator):
// list, search, filter, open details, and export extra-hours financial records.

const EMPTY={q:'',dateFrom:'',dateTo:'',settlementOption:'',status:''};
const STATUSES=['Awaiting Payment Choice','Paid','Deferred to Next Installment','Failed','Cancelled','Refunded'];
const OPTIONS=[['pay-now','Pay now'],['next-installment','Next installment']];
const optionLabel=v=>OPTIONS.find(([k])=>k===v)?.[1]||'—';
const money=v=>`EGP ${Number(v||0).toLocaleString('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const when=v=>v?new Date(v).toLocaleString():'—';

async function api(base,path,token,options={}){
 const r=await fetch(`${base.replace(/\/$/,'')}${path}`,{method:options.method||'GET',headers:{Authorization:`Bearer ${token}`,...(options.body?{'Content-Type':'application/json'}:{})},body:options.body?JSON.stringify(options.body):undefined});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(d.message||'Request failed');
 return d;
}
const toQuery=filters=>new URLSearchParams(Object.entries(filters).filter(([,v])=>v)).toString();

export default function ExtraHoursFinancialRecordsPage({base,token}){
 const [filters,setFilters]=useState(EMPTY);
 const [records,setRecords]=useState([]);
 const [total,setTotal]=useState(0);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [selectedId,setSelectedId]=useState(null);
 const [details,setDetails]=useState(null);
 const [detailError,setDetailError]=useState('');
 const [exporting,setExporting]=useState(false);
 const [exportMsg,setExportMsg]=useState(null);
 const [reason,setReason]=useState('');
 const [reversing,setReversing]=useState(false);
 const [reverseMsg,setReverseMsg]=useState(null);
 const [reloadKey,setReloadKey]=useState(0);
 const version=useRef(0);
 const set=(key,value)=>setFilters(f=>({...f,[key]:value}));

 // Reload whenever search or filters change (search is debounced).
 useEffect(()=>{
  const id=++version.current;
  setLoading(true);setError('');
  const timer=setTimeout(async()=>{
   try{
    const qs=toQuery(filters);
    const d=await api(base,`/api/extra-hours-finance${qs?`?${qs}`:''}`,token);
    if(id!==version.current)return;
    setRecords(d.records||[]);setTotal(d.totalAmount||0);
   }catch(e){if(id===version.current){setRecords([]);setError(e.message);}}
   finally{if(id===version.current)setLoading(false);}
  },filters.q?300:0);
  return()=>clearTimeout(timer);
 },[filters,base,token,reloadKey]);

 async function choose(record){
  setSelectedId(record.id);setDetails(null);setDetailError('');setReason('');setReverseMsg(null);
  try{setDetails((await api(base,`/api/extra-hours-finance/${encodeURIComponent(record.id)}`,token)).record);}
  catch(e){setDetailError(e.message);}
 }

 async function reverse(resumeReason){
  const refund=details.reversalEligibility?.action==='refund'||details.reversal?.type==='refund';
  const text=resumeReason?'Finish the unfinished reversal for this charge?':refund
   ?`Refund ${money(details.amount)} to the student's wallet and revoke the related extra hours? This cannot be undone.`
   :`Remove this ${money(details.amount)} deferred charge from the next installment and revoke the related extra hours? This cannot be undone.`;
  if(!window.confirm(text))return;
  setReversing(true);setReverseMsg(null);
  try{
   const d=await api(base,`/api/extra-hours-finance/${encodeURIComponent(details.id)}/reversal`,token,{method:'POST',body:{reason:(resumeReason||reason).trim()}});
   setDetails(d.record);setReason('');setReverseMsg({ok:true,text:d.message});setReloadKey(k=>k+1);
  }catch(e){setReverseMsg({ok:false,text:e.message});setReloadKey(k=>k+1);}
  finally{setReversing(false);}
 }

 async function exportCsv(){
  setExporting(true);setExportMsg(null);
  try{
   const qs=toQuery(filters);
   const r=await fetch(`${base.replace(/\/$/,'')}/api/extra-hours-finance/export${qs?`?${qs}`:''}`,{headers:{Authorization:`Bearer ${token}`}});
   if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.message||'Export failed');}
   const url=URL.createObjectURL(await r.blob());
   const a=document.createElement('a');
   a.href=url;a.download=`extra-hours-financial-records-${new Date().toISOString().slice(0,10)}.csv`;
   a.click();URL.revokeObjectURL(url);
   setExportMsg({ok:true,text:`Exported ${records.length} record${records.length===1?'':'s'} matching the current filters.`});
  }catch(e){setExportMsg({ok:false,text:e.message});}
  finally{setExporting(false);}
 }

 const d=details||records.find(r=>r.id===selectedId);
 const facts=d?[
  ['Student',d.studentName?`${d.studentName} (${d.studentId})`:d.studentId],['Request ID',d.requestId],['Amount',money(d.amount)],
  ['Status',d.status],['Settlement option',optionLabel(d.settlementOption)],['Payment method',d.paymentMethod?d.paymentMethod.replace(/^\w/,c=>c.toUpperCase()):null],
  ['Transaction reference',d.transactionReference],['Deferred-charge reference',d.deferredChargeReference],['Date',when(d.date)]
 ]:[];

 return <section className="advisor-workflow">
  <div className="feature-view-head"><div>
   <div className="breadcrumb">University services <span>›</span> Extra-hours financial records</div>
   <h1>Extra-hours financial records</h1>
   <p>Search and filter payment and deferred-charge records, open one for details, or export the filtered list.</p>
  </div></div>

  <section className="student-picker" style={{marginTop:20}}>
   <label className="student-search"><span aria-hidden="true">⌕</span>
    <input aria-label="Search financial records" placeholder="Search by student ID, request ID, transaction reference or deferred-charge reference" value={filters.q} onChange={e=>set('q',e.target.value)}/>
   </label>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:12}}>
    <label className="form-field"><span>From date</span><input type="date" value={filters.dateFrom} max={filters.dateTo||undefined} onChange={e=>set('dateFrom',e.target.value)}/></label>
    <label className="form-field"><span>To date</span><input type="date" value={filters.dateTo} min={filters.dateFrom||undefined} onChange={e=>set('dateTo',e.target.value)}/></label>
    <label className="form-field"><span>Settlement option</span><select value={filters.settlementOption} onChange={e=>set('settlementOption',e.target.value)}><option value="">All</option>{OPTIONS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label className="form-field"><span>Status</span><select value={filters.status} onChange={e=>set('status',e.target.value)}><option value="">All</option>{STATUSES.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
   </div>
   <div className="picker-head" style={{marginTop:14}}>
    <p>{loading?'Loading…':`${records.length} record${records.length===1?'':'s'} · total ${money(total)}`}</p>
    <span style={{display:'flex',gap:8}}>
     <ClearButton type="button" className="quiet-button" onClear={()=>setFilters(EMPTY)}>Clear</ClearButton>
     <button type="button" className="secondary-button" disabled={exporting||loading||!records.length} onClick={exportCsv}>{exporting?'Exporting…':'Export CSV'}</button>
    </span>
   </div>
   {exportMsg&&<div className={`notice ${exportMsg.ok?'success-notice':'error-notice'}`} role="status" style={{marginTop:10}}><span className="notice-icon">{exportMsg.ok?'✓':'!'}</span><div>{exportMsg.text}</div></div>}
  </section>

  <div className="advisor-workflow-grid">
   <section className="student-picker">
    {error?<div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>
    :records.length?<div className="student-list">{records.map(r=>
     <button key={r.id} className={`student-row ${selectedId===r.id?'selected':''}`} onClick={()=>choose(r)}>
      <span className="student-avatar">EGP</span>
      <span className="student-row-info"><b>{r.studentName||r.studentId} · {money(r.amount)}</b><small>{r.studentId} · {r.requestId} · {r.reference||'No reference yet'} · {new Date(r.date).toLocaleDateString()}</small></span>
      <span className="assignment-indicator">{r.status}</span>
     </button>)}</div>
    :<div className="workflow-state">{loading?'Loading records…':'No financial records match your search or filters.'}</div>}
   </section>

   <section className="student-detail-panel">
    {!d?<div className="detail-placeholder"><span className="placeholder-icon">◎</span><h2>Select a record</h2><p>Record details will appear here.</p></div>:<>
     <div className="detail-title"><div><div className="eyebrow">FINANCIAL RECORD</div><h2>{money(d.amount)}</h2><p>{d.status}</p></div></div>
     {detailError&&<div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{detailError}</div></div>}
     <div className="student-facts">{facts.map(([k,v])=><div key={k}><span>{k}</span><b>{v===null||v===undefined||v===''?'—':v}</b></div>)}</div>
     {details?.courses?.length>0&&<><h3 style={{margin:'6px 0'}}>Courses and itemised cost</h3>
      <div className="data-table-wrap"><table className="data-table"><thead><tr><th>Course</th><th>Hours</th><th>Type</th><th>Price / hour</th><th>Subtotal</th></tr></thead>
       <tbody>{details.courses.map(c=><tr key={c.courseCode}><td>{c.courseCode}</td><td>{c.hours}</td><td>{c.hourType==='repeated'?'Repeated course':'New course'}</td><td>{money(c.pricePerHour)}</td><td>{money(c.subtotal)}</td></tr>)}</tbody></table></div></>}
     {details&&<ReversalPanel details={details} reason={reason} setReason={setReason} reversing={reversing} reverseMsg={reverseMsg} onReverse={reverse}/>}
     {details?.statusHistory?.length>0&&<><h3 style={{margin:'14px 0 6px'}}>Status history</h3>
      <ol className="result-list">{details.statusHistory.map((h,i)=><li key={i}><b>{h.status}</b> · {when(h.at)}{h.note?` — ${h.note}`:''}</li>)}</ol></>}
    </>}
   </section>
  </div>
 </section>;
}

// Requirement 102: refund a paid charge / cancel an unpaid deferred charge, and show the reversal history.
function ReversalPanel({details,reason,setReason,reversing,reverseMsg,onReverse}){
 const check=details.reversalEligibility||{};
 const rev=details.reversal;
 const refund=check.action==='refund';
 return <div style={{marginTop:16}}>
  <h3 style={{margin:'6px 0'}}>Refund or cancel</h3>
  {reverseMsg&&<div className={`notice ${reverseMsg.ok?'success-notice':'error-notice'}`} role="status" style={{marginBottom:10}}><span className="notice-icon">{reverseMsg.ok?'✓':'!'}</span><div>{reverseMsg.text}</div></div>}
  {rev&&<div className="student-facts">
   {[['Action',rev.type==='refund'?'Refunded to wallet':'Deferred charge cancelled'],['Amount',money(rev.amount)],['By',[rev.performedByName,rev.performedByEmail,rev.performedByRole].filter(Boolean).join(' · ')],['When',when(rev.performedAt)],['Reason',rev.reason],
    ['Refunded payment',rev.walletTransactionRef],['Revoked courses',rev.revokedCourses.join(', ')||'—'],['Schedule additions removed',String(rev.scheduleEntriesRemoved)]]
    .map(([k,v])=><div key={k}><span>{k}</span><b>{v||'—'}</b></div>)}
  </div>}
  {rev&&!rev.completed&&<div style={{marginTop:10}}>
   <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>This reversal started but one step is unfinished.</div></div>
   <button type="button" className="secondary-button" style={{marginTop:8}} disabled={reversing} onClick={()=>onReverse(rev.reason)}>{reversing?'Finishing…':'Finish reversal'}</button>
  </div>}
  {!rev&&check.eligible&&<div>
   <p style={{margin:'0 0 8px'}}>{refund?'The paid amount will be credited to the student\'s wallet (once only).':'The unpaid deferred charge will be removed from the next installment. The wallet is not credited.'} The related extra hours and unapplied schedule additions are revoked.</p>
   <label className="form-field"><span>Reason (required)</span><textarea rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why is this charge being reversed?"/></label>
   <button type="button" className="secondary-button" style={{marginTop:8}} disabled={reversing||reason.trim().length<5} onClick={()=>onReverse()}>{reversing?'Working…':refund?'Refund to wallet':'Cancel deferred charge'}</button>
  </div>}
  {!rev&&!check.eligible&&<p style={{margin:0,color:'var(--muted,#667085)'}}>Not available: {check.reason}</p>}
 </div>;
}
