import CalendarSyncPanel from './CalendarSyncPanel.jsx';

export default function CalendarSyncPage({ base, token }) {
  return (
    <section className="calendar-sync-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Calendar sync</div>
          <h1>Sync schedule to my calendar</h1>
        </div>
        <span className="status-chip">Calendar</span>
      </div>
      <CalendarSyncPanel base={base} token={token} />
    </section>
  );
}
