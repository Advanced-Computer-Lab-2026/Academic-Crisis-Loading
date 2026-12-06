import { useCallback, useEffect, useState } from 'react';
import { PageHead, Loading, useEnhanced } from './Enhanced.jsx';
import { AgendaList, ChatThread, HistoryView, JoinButton, MeetingsBoundary, NextUpCard, Notice, Tabs, isUpcoming, personName, useMeetingsApi } from './advisingMeetingsShared.jsx';

function StudentPageInner({ base, token, user }) {
  const enhanced = useEnhanced();
  const api = useMeetingsApi(base, token);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [tab, setTab] = useState('chat');
  const [bump, setBump] = useState(0);

  const load = useCallback(async () => {
    try { setData(await api()); }
    catch (e) { setNotice({ type: 'error', text: e.message }); }
    finally { setLoading(false); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  async function cancel(meeting) {
    if (!window.confirm('Cancel this meeting?')) return;
    try {
      await api(`/${meeting._id}/cancel`, { method: 'PATCH', body: '{}' });
      setNotice({ type: 'success', text: 'Meeting cancelled.' });
      setBump(b => b + 1);
      await load();
    } catch (e) { setNotice({ type: 'error', text: e.message }); }
  }

  const advisor = data?.advisor;
  const myName = user ? personName(user) : 'You';
  const isActive = m => ['pending', 'accepted'].includes(m.status) && isUpcoming(m);
  const all = data?.meetings || [];
  const upcoming = all.filter(isActive).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const history = all.filter(m => !isActive(m));
  const next = upcoming.find(m => m.status === 'accepted') || null;
  const rest = upcoming.filter(m => m !== next);

  const chatActions = m => (isActive(m) ? <button type="button" className="am-btn ghost" onClick={() => cancel(m)}>Cancel</button> : null);
  const agendaActions = m => (
    <>
      <JoinButton meeting={m} />
      {isActive(m) && <button type="button" className="am-btn ghost" onClick={() => cancel(m)}>Cancel</button>}
    </>
  );

  return (
    <section className={`am-page${enhanced ? ' eh eh-page' : ''}`}>
      {enhanced ? <PageHead title="Advising meeting" /> : <div className="feature-view-head"><div><h1>Advising meeting</h1></div></div>}
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {loading ? <Loading rows={3} label="Loading your meetings…"><p className="workflow-state">Loading your meetings…</p></Loading>
        : !advisor ? <article className="action-card"><h2>No advisor assigned</h2><p>You can chat and request meetings once an advisor is assigned to your account. Please contact your coordinator.</p></article>
        : <>
          <Tabs tabs={[['chat', 'Chat'], ['history', 'History']]} value={tab} onChange={setTab} />
          <div key={tab} className="am-pane">
            {tab === 'chat' ? <>
              <ChatThread api={api} role="student" peerName={personName(advisor)} timezone={data?.timezone} today={data?.today} maxDate={data?.maxDate}
                refresh={bump} onChanged={load} renderActions={chatActions}
                emptyText="Say hello to your advisor, or use “Request a meeting” below to book an online meeting." />
              {upcoming.length > 0 && (
                <section className="am-up-student">
                  <h2 className="am-heading">Upcoming</h2>
                  {next && <NextUpCard meeting={next} name={personName(advisor)} me={myName} timezone={data?.timezone} />}
                  {rest.length > 0 && <AgendaList meetings={rest} timezone={data?.timezone} nameOf={() => personName(advisor)} renderActions={agendaActions} />}
                </section>
              )}
            </> : <HistoryView meetings={history} timezone={data?.timezone} nameOf={() => personName(advisor)} />}
          </div>
        </>}
    </section>
  );
}

export default function AdvisingMeetingsStudentPage(props) {
  return <MeetingsBoundary><StudentPageInner {...props} /></MeetingsBoundary>;
}