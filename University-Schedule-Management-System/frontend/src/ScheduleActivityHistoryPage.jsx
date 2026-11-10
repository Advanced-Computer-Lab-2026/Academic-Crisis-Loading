import ScheduleActivityHistory from './ScheduleActivityHistory.jsx';

// Requirement 123: the global history page (all advising students).
export default function ScheduleActivityHistoryPage({base,token}){
 return <section className="advisor-workflow">
  <div className="feature-view-head"><div>
   <div className="breadcrumb">University services <span>›</span> Schedule activity history</div>
   <h1>Schedule activity history</h1>
   <p>Every time an advising student's schedule was processed or reopened, recorded automatically. Search, filter or export the history below.</p>
  </div></div>
  <div style={{marginTop:20}}><ScheduleActivityHistory base={base} token={token}/></div>
 </section>;
}
