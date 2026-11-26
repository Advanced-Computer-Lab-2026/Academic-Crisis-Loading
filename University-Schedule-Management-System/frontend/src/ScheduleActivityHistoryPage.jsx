import ScheduleActivityHistory from './ScheduleActivityHistory.jsx';

// Requirement 123: the global history page (all advising students).
export default function ScheduleActivityHistoryPage({base,token,studentId = '',embedded = false}){
 const currentStudentId = String(studentId || '').trim();
 return <section className="advisor-workflow">
  {!embedded && <div className="feature-view-head"><div>
   <div className="breadcrumb">University services <span>›</span> Schedule activity history</div>
   <h1>Schedule activity history</h1>

  </div></div>}
  <div style={{marginTop:20}}><ScheduleActivityHistory base={base} token={token} studentId={currentStudentId} directoryMode={embedded}/></div>
 </section>;
}
