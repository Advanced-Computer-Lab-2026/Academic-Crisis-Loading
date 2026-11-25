import { Loading, useEnhanced } from './Enhanced.jsx';
import {useCallback, useEffect, useState} from 'react';
import { Icon } from './CourseHubParts.jsx';
import { AcEmpty, AcError, AcTiles } from './AcademicParts.jsx';
import './finance.css';

const money=value=>new Intl.NumberFormat('en-EG',{style:'currency',currency:'EGP',minimumFractionDigits:2}).format(Number(value)||0);
const dateTime=value=>{if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':new Intl.DateTimeFormat('en-EG',{dateStyle:'medium',timeStyle:'short'}).format(date);};
const niceType=value=>String(value||'Transaction').replace(/[_-]+/g,' ').replace(/\b\w/g,char=>char.toUpperCase());

export default function WalletPage({base,token,user}){
 const enhanced=useEnhanced();
 const [wallet,setWallet]=useState(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [reload,setReload]=useState(0);
 const loadWallet=useCallback(async()=>{
  if(!user?.email){setError('Your signed-in account email is unavailable. Please sign in again.');setLoading(false);return;}
  setLoading(true);setError('');
  try{const query=new URLSearchParams({studentEmail:user.email});const response=await fetch(`${base.replace(/\/$/,'')}/api/wallet?${query}`,{headers:token?{Authorization:`Bearer ${token}`}:{}});const data=await response.json();if(!response.ok)throw Error(data.message||data.error||'We couldn’t load your wallet. Please try again.');setWallet(data.wallet||data);}
  catch(err){setWallet(null);setError(err.message||'We couldn’t load your wallet. Please try again.');}
  finally{setLoading(false);}
 },[base,token,user?.email]);
 useEffect(()=>{loadWallet();},[loadWallet,reload]);
 const transactions=wallet?.transactions||[];
 const [opened,setOpened]=useState(false); // the wallet opens once per visit, not again on Refresh
 const opening=!opened;
 if(enhanced) return <section className="wallet-page eh-page">
  {error&&<AcError title="We couldn’t load your wallet" onRetry={()=>setReload(value=>value+1)}>{error}</AcError>}
  {loading?<Loading label="Loading your wallet…"/>:wallet&&<div className={`ac-page fx-wallet-page${opening?' is-opening':''}`}>
   <div className="fx-wallet">
    <div className="fx-purse">
    <section className="fx-card" aria-label="Available balance">
     <div className="fx-card-top"><span>AVAILABLE BALANCE</span><i aria-hidden="true"><Icon name="wallet" size={26}/></i></div>
     <strong>{money(wallet.balance)}</strong>
     <div className="fx-card-owner"><b>{wallet.student?.name||user?.name||'Advising student'}</b><span>{wallet.student?.email||user?.email}</span></div>
    </section>
    {opening&&<><span className="fx-purse-pocket" aria-hidden="true" onAnimationEnd={()=>setOpened(true)}/><span className="fx-purse-flap" aria-hidden="true"><i/></span></>}
    </div>
    <AcTiles items={[['coins','Account currency',wallet.currency||'EGP','violet'],['swap','Recorded activity',`${transactions.length} ${transactions.length===1?'transaction':'transactions'}`,'blue']]}/>
   </div>
   <section className="ac-panel" aria-labelledby="wallet-history-title">
    <header className="ac-panel-head"><div><span className="fx-kicker">ACCOUNT ACTIVITY</span><h3 id="wallet-history-title">Transaction history</h3></div><button type="button" className="fx-refresh" onClick={()=>setReload(value=>value+1)}><Icon name="sync" size={16}/>Refresh</button></header>
    {transactions.length?<ul className="fx-moves">{transactions.map((transaction,index)=>{const credit=transaction.direction==='credit';return <li key={transaction.id||index} className={credit?'is-credit':undefined}>
     <span className="fx-move-icon" aria-hidden="true"><Icon name={credit?'incoming':'outgoing'} size={21}/></span>
     <div><b>{niceType(transaction.type)}</b><small>{transaction.relatedRequest?`Request ${transaction.relatedRequest}`:transaction.relatedPayment?`Payment ${transaction.relatedPayment}`:'Wallet activity'}</small></div>
     <time>{dateTime(transaction.date)}</time>
     <span className="fx-amount">{credit?'+':'−'}{money(transaction.amount)}</span>
     <div className="fx-after"><small>Balance after</small><b>{money(transaction.resultingBalance)}</b></div>
    </li>;})}</ul>:<AcEmpty icon="wallet" title="No transactions yet"/>}
   </section>
  </div>}
 </section>;
 return <section className="wallet-page">
  {!enhanced&&<div className="feature-view-head"><div><div className="breadcrumb">University services <span>›</span> Student wallet</div><h1>My wallet</h1></div><span className="status-chip">Read only</span></div>}
  {error&&<div className="notice error-notice wallet-error" role="alert"><span className="notice-icon">!</span><div><b>We couldn’t load your wallet</b><p>{error}</p><button type="button" className="quiet-button" onClick={()=>setReload(value=>value+1)}>Try again</button></div></div>}
  {loading?<Loading label="Loading your wallet…"><div className="wallet-loading" role="status"><span className="transcript-spinner"/><span>Loading your wallet…</span></div></Loading>:wallet&&<>
   <section className="wallet-overview"><div className="wallet-balance"><div className="wallet-balance-top"><span className="wallet-icon">EGP</span><span className="wallet-label">AVAILABLE BALANCE</span></div><strong>{money(wallet.balance)}</strong><div className="wallet-owner"><span>{wallet.student?.name||user?.name||'Advising student'}</span><span>{wallet.student?.email||user?.email}</span></div></div>
    <div className="wallet-summary"><span className="wallet-summary-icon">↗</span><div><span>Account currency</span><b>{wallet.currency||'EGP'}</b></div><div className="wallet-summary-rule"/><div><span>Recorded activity</span><b>{transactions.length} {transactions.length===1?'transaction':'transactions'}</b></div></div>
   </section>
   <section className="wallet-history"><header><div><span className="wallet-eyebrow">ACCOUNT ACTIVITY</span><h2>Transaction history</h2></div><button type="button" className="quiet-button" onClick={()=>setReload(value=>value+1)}>Refresh</button></header>
    {transactions.length?<div className="wallet-table-wrap"><table className="wallet-table"><thead><tr><th>Transaction</th><th>Date</th><th>Amount</th><th>Balance after</th></tr></thead><tbody>{transactions.map((transaction,index)=>{const credit=transaction.direction==='credit';return <tr key={transaction.id||index}><td><div className="wallet-transaction"><span className={`wallet-transaction-icon ${credit?'credit':''}`}>{credit?'↙':'↗'}</span><div><b>{niceType(transaction.type)}</b><small>{transaction.relatedRequest?`Request ${transaction.relatedRequest}`:transaction.relatedPayment?`Payment ${transaction.relatedPayment}`:'Wallet activity'}</small></div></div></td><td>{dateTime(transaction.date)}</td><td><b className={credit?'wallet-credit':'wallet-debit'}>{credit?'+':'−'}{money(transaction.amount)}</b></td><td>{money(transaction.resultingBalance)}</td></tr>})}</tbody></table></div>:<div className="wallet-empty"><span>↗</span><b>No transactions yet</b></div>}
   </section>
  </>}
 </section>;
}
