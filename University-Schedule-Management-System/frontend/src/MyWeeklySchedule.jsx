import { useEffect, useState } from 'react';
import ProcessedSchedulePage from './ProcessedSchedulePage.jsx';
import SlotChangeWindow from './SlotChangeWindow.jsx';
import { EnhancedContext } from './Enhanced.jsx';

// The advising student's schedule: every slot opens the slot-change request window.
export default function MyWeeklySchedule({ base, token, user, onSubmitted }) {
  const [session, setSession] = useState(null);
  const [info, setInfo] = useState(null);

  useEffect(() => {
    let active = true;
    fetch(`${base.replace(/\/$/, '')}/api/schedule-changes/me`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load your slot-change requests.');
        return body;
      })
      .catch(error => ({ eligible: false, message: error.message }))
      .then(body => { if (active) setInfo(body); });
    return () => { active = false; };
  }, [base, token]);

  return <div className="sc-schedule">
    <EnhancedContext.Provider value={null}><ProcessedSchedulePage base={base} token={token} user={user} mode="weekly" allowStudentSelection={false} embedded compactStudentView onSessionClick={setSession}/></EnhancedContext.Provider>
    {session && <SlotChangeWindow base={base} token={token} session={session} info={info} onClose={() => setSession(null)} onSubmitted={onSubmitted}/>}
  </div>;
}
