import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import {useCallback, useEffect, useId, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advising-slot-change-requests.css';
import './course-catalogues.css';
import './extra-hours-financial-records.css';
import PageTitleBack from './PageTitleBack.jsx';

// Requirements 98-101 and 127 (Coordinator / Administrator):
// list, search, filter, open details, and export extra-hours financial records.

const EMPTY={q:'',dateFrom:'',dateTo:'',settlementOption:'',status:''};
const STATUSES=['Awaiting Payment Choice','Paid','Deferred to Next Installment','Failed','Cancelled','Refunded'];
const OPTIONS=[['pay-now','Pay now'],['next-installment','Next installment']];
const optionLabel=v=>OPTIONS.find(([k])=>k===v)?.[1]||'—';
const money=v=>`EGP ${Number(v||0).toLocaleString('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const when=(v,short=false)=>v&&Number.isFinite(new Date(v).getTime())?new Intl.DateTimeFormat('en-EG',{dateStyle:'medium',...(short?{}:{timeStyle:'short'}),timeZone:'Africa/Cairo'}).format(new Date(v)):'—';

async function api(base,path,token,options={}){
 const r=await fetch(`${base.replace(/\/$/,'')}${path}`,{method:options.method||'GET',signal:options.signal,cache:'no-store',headers:{Authorization:`Bearer ${token}`,...(options.body?{'Content-Type':'application/json'}:{})},body:options.body?JSON.stringify(options.body):undefined});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(d.message||'Request failed');
 return d;
}
const toQuery=filters=>new URLSearchParams(Object.entries(filters).filter(([,v])=>v)).toString();
const financeCsvCell=value=>{if(value===null||value===undefined)return '';let text=typeof value==='number'?value.toFixed(2):String(value);if(/^[=+\-@\t\r]/.test(text))text=`'${text}`;return /[",\r\n]/.test(text)?`"${text.replace(/"/g,'""')}"`:text;};
const pendingFinanceCsv=rows=>{const columns=[['Record ID','id'],['Student ID','studentId'],['Student Name','studentName'],['Request ID','requestId'],['Amount (EGP)','amount'],['Settlement Option','settlementOption'],['Payment Method','paymentMethod'],['Transaction Reference','transactionReference'],['Deferred Charge Reference','deferredChargeReference'],['Date','date'],['Status','status']];return `\uFEFF${[columns.map(([label])=>label).join(','),...rows.map(row=>columns.map(([,key])=>financeCsvCell(row[key])).join(','))].join('\r\n')}\r\n`;};

function FinancialRecordWindow({record,busy,onClose,children,flowOpen=false,flowStep=1,onFlowBack,onExitFlow}){
 const ref=useRef(null);
 const titleId=useId();
 useEffect(()=>{
  const previousFocus=document.activeElement;
  const previousOverflow=document.body.style.overflow;
  const modal=ref.current;
  document.body.style.overflow='hidden';modal.showModal();modal.querySelector('button')?.focus();
  return()=>{modal.close();document.body.style.overflow=previousOverflow;if(previousFocus?.isConnected)previousFocus.focus();};
 },[]);
 return createPortal(<dialog ref={ref} className="financial-record-dialog" aria-labelledby={titleId} onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
  <header className={`financial-record-dialog-head${flowOpen?' is-flow':''}`}><div><span>{flowOpen?'CANCEL AND REFUND FLOW':'EXTRA-HOURS FINANCIAL RECORD'}</span><h2 id={titleId}>{flowOpen?'Cancel a payment, then refund it':'Transaction details'}</h2><p>{flowOpen?'Two guarded steps with a clear result. Each step shows what will happen before it does.':`${record.studentName||record.studentId} · ${record.studentId}`}</p></div>
   <button type="button" className="financial-record-x" aria-label="Close transaction details" disabled={busy} onClick={onClose}>&times;</button></header>
  <div className="financial-record-dialog-body">{children}</div>
  <footer className="financial-record-dialog-footer">{flowOpen&&flowStep===2&&<button type="button" className="secondary-button" disabled={busy} onClick={onFlowBack}>Back</button>}{flowOpen&&flowStep===3?<button type="button" className="primary-button" onClick={onClose}>Back to records</button>:flowOpen&&flowStep===1?<button type="button" className="secondary-button" disabled={busy} onClick={onExitFlow}>Keep request</button>:<button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Close</button>}</footer>
 </dialog>,document.body);
}

function ReversalConfirmation({message,onCancel,onConfirm}){
 const ref=useRef(null);
 const titleId=useId();
 useEffect(()=>{const previousFocus=document.activeElement;const modal=ref.current;modal.showModal();modal.querySelector('[data-cancel]')?.focus();return()=>{modal.close();if(previousFocus?.isConnected&&!previousFocus.disabled)previousFocus.focus();};},[]);
 return createPortal(<dialog ref={ref} className="sign-out-dialog financial-reversal-confirmation" aria-labelledby={titleId} onCancel={event=>{event.preventDefault();event.stopPropagation();onCancel();}}>
  <button type="button" className="sign-out-close" aria-label="Close reversal confirmation" onClick={onCancel}>&times;</button>
  <h2 id={titleId}>Confirm reversal</h2><p>{message}</p><div className="sign-out-actions"><button type="button" className="secondary-button" data-cancel onClick={onCancel}>No</button><button type="button" className="primary-button" onClick={onConfirm}>Yes, continue</button></div>
 </dialog>,document.body);
}

export default function ExtraHoursFinancialRecordsPage({base,token,onBackToDashboard}){
 const [filters,setFilters]=useState(EMPTY);
 const [selectedStatusGroup,setSelectedStatusGroup]=useState(null);
 const [infoOpen,setInfoOpen]=useState(false);
 const infoId=useId();
 const [records,setRecords]=useState([]);
 const [summaryRecords,setSummaryRecords]=useState([]);
 const [total,setTotal]=useState(0);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [selectedId,setSelectedId]=useState(null);
 const [selectedRecord,setSelectedRecord]=useState(null);
 const [details,setDetails]=useState(null);
 const [detailError,setDetailError]=useState('');
 const [detailLoading,setDetailLoading]=useState(false);
 const [exporting,setExporting]=useState(false);
 const [toast,setToast]=useState(null);
 const [reason,setReason]=useState('');
 const [flowOpen,setFlowOpen]=useState(false);
 const [flowStep,setFlowStep]=useState(1);
 const [flowUnderstood,setFlowUnderstood]=useState(false);
 const [reversing,setReversing]=useState(false);
 const [confirmation,setConfirmation]=useState(null);
 const [reloadKey,setReloadKey]=useState(0);
 const version=useRef(0);
 const detailRequest=useRef(null);
 const reversingRef=useRef(false);
 const forceSearch=useRef(false);
 const previousQuery=useRef('');
 const toastId=useRef(0);
 const notify=useCallback((kind,message)=>setToast({kind,message,id:++toastId.current}),[]);
 const refresh=()=>{forceSearch.current=true;setReloadKey(k=>k+1);};
 const set=(key,value)=>setFilters(f=>({...f,[key]:value}));
 useEffect(()=>()=>detailRequest.current?.abort(),[]);

 // Reload whenever search or filters change (search is debounced).
 useEffect(()=>{
  const id=++version.current;
  const controller=new AbortController();
  const delay=previousQuery.current!==filters.q&&filters.q&&!forceSearch.current?250:0;
  previousQuery.current=filters.q;forceSearch.current=false;
  setLoading(true);setError('');
  const timer=setTimeout(async()=>{
   try{
    const qs=toQuery(filters);
    const d=await api(base,`/api/extra-hours-finance${qs?`?${qs}`:''}`,token,{signal:controller.signal});
    if(id!==version.current||controller.signal.aborted)return;
    setRecords(d.records||[]);setTotal(d.totalAmount||0);
   }catch(e){if(id===version.current&&!controller.signal.aborted){setRecords([]);setTotal(0);setError(e.message);notify('error',e.message);}}
   finally{if(id===version.current&&!controller.signal.aborted)setLoading(false);}
  },delay);
  return()=>{clearTimeout(timer);controller.abort();};
 },[filters,base,token,reloadKey]);

 useEffect(()=>{
  const controller=new AbortController();
  const query=toQuery({...filters,status:''});
  api(base,`/api/extra-hours-finance${query?`?${query}`:''}`,token,{signal:controller.signal})
   .then(data=>{if(!controller.signal.aborted)setSummaryRecords(data.records||[]);})
   .catch(()=>{if(!controller.signal.aborted)setSummaryRecords([]);});
  return()=>controller.abort();
 },[filters.q,filters.dateFrom,filters.dateTo,filters.settlementOption,base,token,reloadKey]);

 async function choose(record){
  detailRequest.current?.abort();
  const controller=new AbortController();detailRequest.current=controller;
  setSelectedId(record.id);setSelectedRecord(record);setDetails(null);setDetailError('');setReason('');setToast(null);setDetailLoading(true);
  try{const data=await api(base,`/api/extra-hours-finance/${encodeURIComponent(record.id)}`,token,{signal:controller.signal});if(!controller.signal.aborted)setDetails(data.record);}
  catch(e){if(!controller.signal.aborted){setDetailError(e.message);notify('error',e.message);}}
  finally{if(!controller.signal.aborted)setDetailLoading(false);}
 }

 function closeDetails(){if(reversingRef.current)return;detailRequest.current?.abort();setSelectedId(null);setSelectedRecord(null);setDetails(null);setToast(null);setFlowOpen(false);setFlowStep(1);}

 async function reverse(resumeReason,confirmed=false){
  if(reversingRef.current)return;
  const refund=details.reversalEligibility?.action==='refund'||details.reversal?.type==='refund';
  const text=resumeReason?'Finish the unfinished reversal for this charge?':refund
   ?`Refund ${money(details.amount)} to the student's wallet and revoke the related extra hours? This cannot be undone.`
   :`Cancel this ${money(details.amount)} deferred charge in the extra-hours records and revoke the related extra hours? This cannot be undone.`;
  if(!confirmed){setToast(null);setConfirmation({text,resumeReason});return;}
  reversingRef.current=true;setReversing(true);
  try{
   const d=await api(base,`/api/extra-hours-finance/${encodeURIComponent(details.id)}/reversal`,token,{method:'POST',body:{reason:(resumeReason||reason).trim()}});
   setDetails(d.record);setReason('');if(confirmed&&flowOpen)setFlowStep(3);notify('success',d.message||'Reversal completed successfully.');refresh();
  }catch(e){notify('error',e.message);refresh();}
  finally{reversingRef.current=false;setReversing(false);}
 }

 async function cancelRequest(confirmed=false){
  if(reversingRef.current)return;
  if(!confirmed){setToast(null);setConfirmation({type:'cancelRequest',text:'Cancel this approved request? Each eligible charge must then be reversed separately.'});return;}
  reversingRef.current=true;setReversing(true);
  try{
   const result=await api(base,`/api/extra-hours-finance/requests/${encodeURIComponent(details.requestId)}/cancel`,token,{method:'POST',body:{reason:reason.trim()}});
   const updated=await api(base,`/api/extra-hours-finance/${encodeURIComponent(details.id)}`,token);
   setDetails(updated.record);setReason('');if(confirmed&&flowOpen)setFlowStep(2);notify('success',result.message);refresh();
  }catch(e){notify('error',e.message);refresh();}
  finally{reversingRef.current=false;setReversing(false);}
 }

 async function exportCsv(){
  if(exporting)return;
  setExporting(true);setToast(null);
  try{
   let fileBlob;
   if(selectedStatusGroup==='Pending')fileBlob=new Blob([pendingFinanceCsv(displayRecords)],{type:'text/csv;charset=utf-8'});
   else{const qs=toQuery(filters);const r=await fetch(`${base.replace(/\/$/,'')}/api/extra-hours-finance/export${qs?`?${qs}`:''}`,{headers:{Authorization:`Bearer ${token}`}});if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.message||'Export failed');}fileBlob=await r.blob();}
   const url=URL.createObjectURL(fileBlob);
   const a=document.createElement('a');
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   a.href=url;a.download=`extra-hours-financial-records-${today}.csv`;
   document.body.append(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
   notify('success','Exported financial records matching the current filters.');
  }catch(e){notify('error',e.message);}
  finally{setExporting(false);}
 }

 const d=details||selectedRecord;
 const pendingRecords=summaryRecords.filter(r=>['Awaiting Payment Choice','Deferred to Next Installment'].includes(r.status));
 const pendingTotal=pendingRecords.reduce((n,r)=>n+Number(r.amount||0),0);
 const displayRecords=selectedStatusGroup==='Pending'?records.filter(r=>['Awaiting Payment Choice','Deferred to Next Installment'].includes(r.status)):records;
 const displayTotal=selectedStatusGroup==='Pending'?displayRecords.reduce((n,r)=>n+Number(r.amount||0),0):total;
 const pageSize=8;
 const pageCount=Math.max(1,Math.ceil(displayRecords.length/pageSize));
 const [page,setPage]=useState(1);
 useEffect(()=>setPage(1),[filters,selectedStatusGroup]);
 const visibleRecords=displayRecords.slice((page-1)*pageSize,page*pageSize);
 const facts=d?[
  ['Student',d.studentName?`${d.studentName} (${d.studentId})`:d.studentId],['Request ID',d.requestId],
  ['Settlement option',optionLabel(d.settlementOption)],['Payment method',d.paymentMethod?d.paymentMethod.replace(/^\w/,c=>c.toUpperCase()):null],
  ['Transaction reference',d.transactionReference],['Deferred-charge reference',d.deferredChargeReference],['Date',when(d.date)]
 ]:[];

 const feedback=toast?.kind==='success'?<LoginSuccessToast key={toast.id} topLayer message={toast.message} dismissLabel="Dismiss financial records notification" onDismiss={()=>setToast(null)}/>:toast?.kind==='error'?<ErrorToast key={toast.id} message={toast.message} onDismiss={()=>setToast(null)}/>:null;

 return <section className="financial-records-page">
  <div className="feature-view-head"><div>
   <div className="breadcrumb">University services <span>›</span> Financial Records</div>
   <PageTitleBack onBack={onBackToDashboard}><h1>Financial Records</h1></PageTitleBack>
  </div><div className="financial-records-help" onKeyDown={event=>{if(event.key==='Escape'){setInfoOpen(false);event.currentTarget.querySelector('button')?.focus();}}}>
   <button type="button" className="financial-records-help-button" aria-label="About Financial Records" aria-expanded={infoOpen} aria-controls={infoId} onClick={()=>setInfoOpen(open=>!open)}>
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>
   </button>
   {infoOpen&&<div id={infoId} className="financial-records-help-panel" role="region" aria-label="About Financial Records"><h2>About Financial Records</h2><p>This page shows all extra-hours financial records. Select a transaction to fetch its details and review whether its payment can be cancelled or refunded.</p></div>}
  </div></div>
  <FinancialStatusOverview records={summaryRecords} pendingTotal={pendingTotal} pendingRecords={pendingRecords} selectedStatus={selectedStatusGroup||filters.status} onSelect={status=>{if(status==='Pending'){set('status','');setSelectedStatusGroup(current=>current==='Pending'?null:'Pending');return;}setSelectedStatusGroup(null);set('status',filters.status===status?'':status||'');}}/>
  <section className="financial-records-filter-card sb-host" aria-label="Search and filter financial records">
   <SearchBar value={filters.q} onChange={v=>set('q',v)} onSubmit={()=>refresh()} ariaLabel="Search financial records" placeholder="Search by student ID, request ID, transaction reference or deferred-charge reference" activeCount={Object.entries(filters).filter(([k,v])=>k!=='q'&&v).length+(selectedStatusGroup?1:0)}>
   <div className="financial-records-filter-fields" id="financial-records-filters" role="group" aria-label="Filter financial records">
    <label className="catalogue-field"><span>From date</span><input type="date" value={filters.dateFrom} max={filters.dateTo||undefined} onChange={e=>set('dateFrom',e.target.value)}/></label>
    <label className="catalogue-field"><span>To date</span><input type="date" value={filters.dateTo} min={filters.dateFrom||undefined} onChange={e=>set('dateTo',e.target.value)}/></label>
    <label className="catalogue-field"><span>Settlement option</span><select data-native-select value={filters.settlementOption} onChange={e=>set('settlementOption',e.target.value)}><option value="">All options</option>{OPTIONS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <ClearButton className="secondary-button catalogue-clear" disabled={!Object.values(filters).some(Boolean)&&!selectedStatusGroup} onClear={()=>{forceSearch.current=true;setFilters({...EMPTY});setSelectedStatusGroup(null);}}>Clear</ClearButton>
   </div>
   </SearchBar>
  </section>

  <div className="financial-records-results-header"><div><h2>Transactions</h2><p role="status">{loading?'Searching financial records…':`${displayRecords.length} record${displayRecords.length===1?'':'s'} · total ${money(displayTotal)}`}</p></div>
   <button type="button" className="secondary-button" disabled={exporting||loading||!records.length} onClick={exportCsv}>{exporting?'Exporting…':'Export CSV'}</button>
  </div>
  <section className="financial-records-results" aria-label="Financial transactions" aria-busy={loading}>
   {error?<div className="financial-record-state"><p>Could not load financial records.</p><button type="button" className="quiet-button" onClick={refresh}>Try again</button></div>
   :displayRecords.length?<div className="financial-records-table-wrap"><table className="data-table financial-records-table"><thead><tr><th>Student</th><th>Reference</th><th>Date</th><th>Amount</th><th>Status</th><th aria-label="Open transaction"></th></tr></thead>
    <tbody>{visibleRecords.map(r=><tr key={r.id} tabIndex={0} aria-label={`Open transaction for ${r.studentName||r.studentId}, ${money(r.amount)}`} onClick={()=>choose(r)} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();choose(r);}}}>
     <td><div className="financial-record-student"><span aria-hidden="true">{(r.studentName||r.studentId||'?').split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()}</span><div><b>{r.studentName||r.studentId}</b><small>{r.studentId}</small></div></div></td>
     <td><span className="financial-record-reference" title={r.reference}>{r.reference||'No reference yet'}</span><small className="financial-record-reference" title={r.requestId}>Request {r.requestId}</small></td>
     <td>{when(r.date,true)}</td><td className="financial-records-table-amount">{money(r.amount)}</td><td><span className={`financial-record-status is-${({'Paid':'paid','Deferred to Next Installment':'deferred','Failed':'failed','Refunded':'refunded','Awaiting Payment Choice':'awaiting','Cancelled':'cancelled'})[r.status]||'neutral'}`}>{r.status}</span></td>
     <td><button type="button" className="financial-record-view" aria-label={`View transaction for ${r.studentName||r.studentId}, ${money(r.amount)}`} onClick={event=>{event.stopPropagation();choose(r);}}>›</button></td>
    </tr>)}</tbody></table></div>
   :<div className="financial-record-state">{loading?'Loading records…':'No financial records match your search or filters.'}</div>}
   {!!displayRecords.length&&!error&&<div className="financial-records-pagination"><span>Showing {Math.min(displayRecords.length,(page-1)*pageSize+1)}–{Math.min(displayRecords.length,page*pageSize)} of {displayRecords.length} · total {money(displayTotal)}</span><div><button type="button" aria-label="Previous page" disabled={page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}>‹</button><button type="button" aria-label="Next page" disabled={page>=pageCount} onClick={()=>setPage(p=>Math.min(pageCount,p+1))}>›</button></div></div>}
  </section>

   {selectedId&&d&&<FinancialRecordWindow key={selectedId} record={d} busy={reversing} onClose={closeDetails} flowOpen={flowOpen} flowStep={flowStep} onFlowBack={()=>setFlowStep(1)} onExitFlow={()=>setFlowOpen(false)}>
    {flowOpen?<><RefundFlowStep step={flowStep} details={details||d} reason={reason} setReason={setReason} busy={reversing} understood={flowUnderstood} setUnderstood={setFlowUnderstood} onCancelRequest={()=>cancelRequest(true)} onReverse={()=>reverse('',true)} onBack={()=>setFlowStep(1)} onDone={closeDetails}/>{feedback}</>:<>
     <div className="detail-title"><div><div className="eyebrow">TRANSACTION TOTAL</div><h2>{money(d.amount)}</h2></div><span className={`financial-record-status is-${({'Paid':'paid','Deferred to Next Installment':'deferred','Failed':'failed','Refunded':'refunded','Awaiting Payment Choice':'awaiting','Cancelled':'cancelled'})[d.status]||'neutral'}`}>{d.status}</span></div>
     {detailLoading&&<p role="status">Loading transaction details…</p>}
     {detailError&&<div className="financial-record-state"><p>Could not load transaction details.</p><button type="button" className="quiet-button" onClick={()=>choose(d)}>Try again</button></div>}
     {!detailError&&<div className="student-facts">{facts.map(([k,v])=><div key={k}><span>{k}</span><b>{v===null||v===undefined||v===''?'—':v}</b></div>)}</div>}
     {details?.courses?.length>0&&<><h3 style={{margin:'6px 0'}}>Courses and itemised cost</h3>
      <div className="data-table-wrap"><table className="data-table"><thead><tr><th>Course</th><th>Hours</th><th>Type</th><th>Price / hour</th><th>Subtotal</th></tr></thead>
       <tbody>{details.courses.map(c=><tr key={c.courseCode}><td>{c.courseCode}</td><td>{c.hours}</td><td>{c.hourType==='repeated'?'Repeated course':'New course'}</td><td>{money(c.pricePerHour)}</td><td>{money(c.subtotal)}</td></tr>)}</tbody></table></div></>}
     {details&&<ReversalPanel details={details} reversing={reversing} onReverse={reverse} onStartFlow={()=>{setFlowUnderstood(false);setFlowStep(details.requestDecision==='approved'&&!details.requestCancelledAt?1:2);setFlowOpen(true);}}/>}
     {details?.statusHistory?.length>0&&<><h3 style={{margin:'14px 0 6px'}}>Status history</h3>
      <ol className="financial-detail-timeline">{details.statusHistory.map((h,i)=><li key={i}><span className="financial-detail-timeline-dot"/><div><div className="financial-detail-timeline-head"><b>{h.status}</b><time>{when(h.at)}</time></div>{h.note&&<p>{h.note}</p>}</div></li>)}</ol></>}
     {feedback}
    </>}
   </FinancialRecordWindow>}
   {!selectedId&&feedback}
   {confirmation&&<ReversalConfirmation message={confirmation.text} onCancel={()=>setConfirmation(null)} onConfirm={()=>{const action=confirmation;setConfirmation(null);if(action.type==='cancelRequest')cancelRequest(true);else reverse(action.resumeReason,true);}}/>}
 </section>;
}

function FinancialStatusOverview({records,pendingTotal,pendingRecords,selectedStatus,onSelect}){
 const [mode,setMode]=useState('amount');
 const colors={Paid:'#3bb982',Refunded:'#8562dc',Cancelled:'#a9b3c5',Pending:'#ebb22b',Failed:'#ed654d'};
 const groups=[
  {name:'Paid',rows:records.filter(r=>r.status==='Paid')},
  {name:'Refunded',rows:records.filter(r=>r.status==='Refunded')},
  {name:'Cancelled',rows:records.filter(r=>r.status==='Cancelled')},
  {name:'Pending',rows:pendingRecords},
  {name:'Failed',rows:records.filter(r=>r.status==='Failed')}
 ].map(group=>({...group,count:group.rows.length,amount:group.rows.reduce((sum,r)=>sum+Number(r.amount||0),0),color:colors[group.name]}));
 const sumCount=groups.reduce((sum,g)=>sum+g.count,0);
 const sumAmount=groups.reduce((sum,g)=>sum+g.amount,0);
 const metricTotal=mode==='amount'?sumAmount:sumCount;
 const circumference=2*Math.PI*86;
 let offset=0;
 const segments=groups.map(group=>{const metric=mode==='amount'?group.amount:group.count;const dash=metricTotal?metric/metricTotal*circumference:0;const segment={...group,dash,offset};offset+=dash;return segment;});
 const returned=groups.find(g=>g.name==='Refunded').amount+groups.find(g=>g.name==='Cancelled').amount;
 const returnedShare=sumAmount?Math.round(returned/sumAmount*100):0;
 const latestFailed=groups.find(g=>g.name==='Failed').rows.slice().sort((a,b)=>new Date(b.date)-new Date(a.date))[0];
 const openCount=pendingRecords.filter(r=>r.status==='Deferred to Next Installment').length;
 const waitingCount=pendingRecords.filter(r=>r.status==='Awaiting Payment Choice').length;
 return <section className="financial-status-overview" aria-label="Financial records by status">
  <div className="financial-overview-heading"><div><h2>{mode==='amount'?'Volume':'Records'} by status</h2><p>{mode==='amount'?'Click a segment or a row to filter the table.':'Number of transactions. Click a segment or a row to filter the table.'}</p></div><div className="financial-overview-mode" role="group" aria-label="Chart measure"><button type="button" className={mode==='amount'?'is-active':''} aria-pressed={mode==='amount'} onClick={()=>setMode('amount')}>Amount</button><button type="button" className={mode==='count'?'is-active':''} aria-pressed={mode==='count'} onClick={()=>setMode('count')}>Count</button></div></div>
  <div className="financial-overview-content">
   <div className="financial-donut-wrap"><svg className="financial-donut" viewBox="0 0 220 220" role="img" aria-label={`${money(sumAmount)} across ${sumCount} financial records`}>
    <circle cx="110" cy="110" r="86" fill="none" stroke="#f0eef5" strokeWidth="27"/>
    {segments.map(segment=><circle key={segment.name} className={`financial-donut-segment${selectedStatus===segment.name?' is-selected':''}`} onClick={()=>onSelect(segment.name)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect(segment.name);}}} tabIndex="0" role="button" aria-label={`Filter ${segment.name}: ${segment.count} records, ${money(segment.amount)}`} cx="110" cy="110" r="86" fill="none" stroke={segment.color} strokeWidth="27" strokeDasharray={`${segment.dash} ${Math.max(0,circumference-segment.dash)}`} strokeDashoffset={-segment.offset} transform="rotate(-90 110 110)"/>)}
   </svg><button type="button" className="financial-donut-center" onClick={()=>onSelect(null)} aria-label="Show all financial records">{mode==='amount'?<><small>EGP</small><strong>{sumAmount.toLocaleString('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong><span>{sumCount} records</span></>:<><small>RECORDS</small><strong>{sumCount}</strong><span>{money(sumAmount)}</span></>}</button></div>
   <div className="financial-overview-rows">{groups.map(group=>{const pct=metricTotal?Math.round((mode==='amount'?group.amount:group.count)/metricTotal*100):0;return <button type="button" key={group.name} className={`financial-overview-row${selectedStatus===group.name?' is-selected':''}`} onClick={()=>onSelect(group.name)}><span className="financial-overview-swatch" style={{'--status-color':group.color}}/><span className="financial-overview-label">{group.name}<i><b style={{width:`${pct}%`}}/></i></span><strong>{group.count}</strong><span className="financial-overview-amount">EGP {group.amount.toLocaleString('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2})}</span><b className="financial-overview-pct">{pct}%</b></button>})}</div>
   <aside className="financial-overview-insights" aria-label="Status insights">{mode==='amount'?<><div className="financial-overview-callout is-pending"><span>◷</span><p><b>{money(pendingTotal)} pending</b><br/>{pendingRecords.length} {pendingRecords.length===1?'request is':'requests are'} awaiting a payment choice or deferred to the next installment.</p></div><div className="financial-overview-callout is-returned"><span>↶</span><p><b>{returnedShare}% returned</b><br/>Cancelled and refunded charges make up {returnedShare>=50?'more than half':'part'} of the volume.</p></div></>:<><div className="financial-overview-callout is-failed"><span>⚠</span><p><b>{groups[4].count} failed {groups[4].count===1?'payment':'payments'}</b><br/>{latestFailed?`${latestFailed.studentName||latestFailed.studentId} · ${money(latestFailed.amount)} on ${when(latestFailed.date,true)} needs follow-up.`:'No failed payments need follow-up.'}</p></div><div className="financial-overview-callout is-pending"><span>◷</span><p><b>{pendingRecords.length} still open</b><br/>{openCount} deferred to the next installment and {waitingCount} awaiting a payment choice.</p></div></>}</aside>
  </div>
 </section>;
}

// Requirement 102: refund a paid charge / cancel an unpaid deferred charge, and show the reversal history.
function ReversalPanel({details,reversing,onReverse,onStartFlow}){
 const check=details.reversalEligibility||{};
 const rev=details.reversal;
 const refund=check.action==='refund';
 return <div style={{marginTop:16}}>
  <h3 style={{margin:'6px 0'}}>Refund or cancel</h3>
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
   <p style={{margin:'0 0 8px'}}>{refund?'The paid amount will be credited to the student\'s wallet (once only).':'The unpaid deferred charge will be cancelled in the extra-hours records. The wallet is not credited.'} The related extra hours and unapplied schedule additions are revoked.</p>
   <button type="button" className="primary-button" style={{marginTop:8}} disabled={reversing} onClick={onStartFlow}>Cancel and refund</button>
  </div>}
  {!rev&&!check.eligible&&<p style={{margin:0,color:'var(--muted,#667085)'}}>Not available: {check.reason}</p>}
  {!rev&&!check.eligible&&details.requestDecision==='approved'&&['Paid','Deferred to Next Installment'].includes(details.status)&&<div style={{marginTop:10}}>
   <p>Cancel the approved request first, then reverse each eligible charge.</p>
   <button type="button" className="primary-button" disabled={reversing} onClick={onStartFlow}>Start cancellation and refund</button>
  </div>}
 </div>;
}

function RefundFlowStep({step,details,reason,setReason,busy,understood,setUnderstood,onCancelRequest,onReverse}){
 const courses=details.courses||[];
 const refund=details.reversalEligibility?.action==='refund'||details.status==='Paid';
 const requestStep=step===1;
 const done=step===3;
 return <div className={`financial-refund-flow${done?' is-complete':''}`}>
  <div className="financial-flow-intro"><p>{done?'The transaction has been resolved.':requestStep?'Cancel the approved request before reversing its charge.':'Review the charge and confirm the refund.'}</p></div>
  {!done&&<div className="financial-flow-columns">
   <article className={`financial-flow-card${requestStep?' is-current':' is-complete'}`}>
    <div className="financial-flow-card-title"><span className="financial-flow-number">1</span><div><h3>Cancel the request</h3><p>The approved request must be cancelled first.</p></div></div>
    <div className="financial-flow-transaction"><b>{details.studentName||details.studentId}</b><strong>{money(details.amount)}</strong><small>{details.studentId} · {courses.map(c=>c.courseCode).join(', ')||'Extra hours'}</small><span className={`financial-record-status is-${details.status==='Paid'?'paid':'deferred'}`}>{details.status}</span></div>
    {requestStep&&<><label className="form-field"><span>Cancellation reason <b>(required)</b></span><textarea rows={4} maxLength={500} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why is this request being cancelled?"/></label><div className="financial-flow-warning">The request will be cancelled first. The charge remains until step 2 is complete.</div><button type="button" className="danger-button" disabled={busy||reason.trim().length<5} onClick={onCancelRequest}>{busy?'Cancelling…':'Cancel request'}</button></>}
    {!requestStep&&<p className="financial-flow-done-label">Request cancellation complete</p>}
   </article>
   <article className={`financial-flow-card${!requestStep?' is-current':''}`}>
    <div className="financial-flow-card-title"><span className="financial-flow-number">2</span><div><h3>{refund?'Reverse the charge':'Cancel the deferred charge'}</h3><p>{refund?'Choose the charge to refund.':'Cancel this unpaid deferred charge.'}</p></div></div>
    <label className="financial-flow-charge"><input type="checkbox" checked readOnly/><span><b>{details.transactionReference||details.deferredChargeReference||'Selected transaction'}</b><small>{when(details.date)} · {details.paymentMethod||optionLabel(details.settlementOption)} · {details.status}</small></span><strong>{money(details.amount)}</strong></label>
    <div className="financial-flow-refund-meta"><span>{refund?'Refund to':'Action'}</span><b>{refund?'Original payment method':'Cancel deferred charge'}</b><span>Charges selected</span><b>1 of 1</b><span>{refund?'Refund total':'Charge total'}</span><b>{money(details.amount)}</b></div>
    <label className="financial-flow-understood"><input type="checkbox" checked={understood} disabled={busy} onChange={e=>setUnderstood(e.target.checked)}/><span>I understand this {refund?'refund':'cancellation'} cannot be undone.</span></label>
    {!requestStep&&<><label className="form-field"><span>Reason <b>(required)</b></span><textarea rows={3} maxLength={500} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why is this charge being reversed?"/></label><button type="button" className="danger-button" disabled={busy||!understood||reason.trim().length<5} onClick={onReverse}>{busy?'Processing…':refund?`Refund ${money(details.amount)}`:'Cancel deferred charge'}</button></>}
    {requestStep&&<p className="financial-flow-next-hint">Step 2 will be available after the request is cancelled.</p>}
   </article>
   <aside className="financial-flow-outcome"><div className="financial-flow-outcome-icon">↗</div><h3>{refund?'Payment refund':'Charge cancellation'}</h3><strong>{money(details.amount)}</strong><p>{refund?'The amount will return to the student’s original payment method after confirmation.':'The unpaid deferred charge will be removed after confirmation.'}</p><ol><li className="is-done">{details.status==='Paid'?'Payment received':'Charge created'}</li><li className={requestStep?'is-pending':'is-done'}>{requestStep?'Request cancellation':'Request cancelled'}</li><li className="is-pending">{refund?'Refund pending':'Cancellation pending'}</li></ol></aside>
  </div>}
  {done&&<section className="financial-flow-success"><div className="financial-flow-check">✓</div><h3>{details.status==='Refunded'?'Payment refunded':'Deferred charge cancelled'}</h3><p>{money(details.amount)} {details.status==='Refunded'?'is on its way back to the original payment method.':'was cancelled in the financial records.'}</p><ol className="financial-flow-timeline">{(details.statusHistory||[]).slice(-4).map((item,i)=><li key={`${item.status}-${i}`}><b>{item.status}</b><time>{when(item.at)}</time>{item.note&&<span>{item.note}</span>}</li>)}</ol></section>}
 </div>;
}
