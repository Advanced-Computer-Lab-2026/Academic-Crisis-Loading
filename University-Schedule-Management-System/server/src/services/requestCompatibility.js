export function extraRequestStatus(request){
 const terminal=['paid','deferred','refunded','cancelled'];
 return terminal.includes(request.settlementStatus)?request.settlementStatus:request.decision||'pending';
}
export function presentExtraRequest(request){return {...request,type:'extra-hours',status:extraRequestStatus(request),requestedHours:request.eligibility?.requestedHours,totalHours:request.eligibility?.totalHoursAfter,feeEGP:request.cost?.total};}
export const withdrawableExtraFilter=scope=>({...scope,decision:'pending',settlementStatus:{$nin:['paid','deferred','refunded','cancelled']}});
