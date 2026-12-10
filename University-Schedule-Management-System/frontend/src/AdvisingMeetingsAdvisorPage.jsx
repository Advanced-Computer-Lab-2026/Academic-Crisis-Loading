import { useCallback, useEffect, useRef, useState } from 'react';
import PageTitleBack from './PageTitleBack.jsx';
import AppConfirmDialog from './AppConfirmDialog.jsx';
import useExitValue from './useExitValue.js';
import { PageHead, Loading, useEnhanced } from './Enhanced.jsx';
import { ChatThread, MeetingsBoundary, Notice, SlotPicker, StatusBadge, Tabs, HistoryView, EmptyArt, JoinButton, MeetingsDesktop, EdgePanel, formatWhen, initialsOf, isUpcoming, needsReschedule, personName, shortWhen, useMeetingsApi } from './advisingMeetingsShared.jsx';

const byStart = (a, b) => new Date(a.startsAt) - new Date(b.startsAt);
const split = list => ({
  // Cancelled by the advisor and still waiting for a new time: always on top of the desk.
  priority: list.filter(needsReschedule).sort(byStart),
  pending: list.filter(m => m.status === 'pending').sort(byStart),
  upcoming: list.filter(m => m.status === 'accepted' && isUpcoming(m)).sort(byStart),
  history: list.filter(m => m.status !== 'pending' && !needsReschedule(m) && !(m.status === 'accepted' && isUpcoming(m)))
});
const FILTERS = [['all', 'All students'], ['unread', 'Unread messages'], ['pending', 'Pending requests']];
// Accept happens straight away; these three open a small form under the buttons.
const MODES = {
  change: { label: 'Change day/time', field: 'Note to the student', hint: 'Optional.' },
  reject: { label: 'Reject', field: 'Message to the student', hint: 'Optional. Say why, or suggest another time.', confirm: 'Reject request', danger: true },
  cancel: { label: 'Cancel meeting', field: 'Message to the student', hint: 'Optional. Say why, then message them to agree on a new time.', confirm: 'Cancel meeting', danger: true }
};

function AdvisorPageInner({ base, token, user, onBack }) {
  const enhanced = useEnhanced();
  const api = useMeetingsApi(base, token);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [tab, setTab] = useState('desk');
  const [sheet, setSheet] = useState(null); // { id, mode: null | 'change' | 'reject' | 'cancel' } - the panel under the calendar
  const [note, setNote] = useState('');
  const [slot, setSlot] = useState({ date: '', time: '' });
  const [busyId, setBusyId] = useState('');
  const [threads, setThreads] = useState([]);
  const [peerId, setPeerId] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef(null);
  const searchRef = useRef(null);
  const [bump, setBump] = useState(0);
  const [toast, setToast] = useState(null);
  const [ask, setAsk] = useState(null); // { meeting, action, body } waiting for a yes
  const panelRef = useRef(null);

  const load = useCallback(async () => {
    try { setData(await api()); }
    catch (e) { setNotice({ type: 'error', text: e.message }); }
    finally { setLoading(false); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const loadThreads = useCallback(async () => {
    try { setThreads((await api('/chat/threads')).threads || []); } catch { /* the list just stays as it was */ }
  }, [api]);
  useEffect(() => {
    loadThreads();
    const timer = setInterval(() => { if (!document.hidden) loadThreads(); }, 6000);
    return () => clearInterval(timer);
  }, [loadThreads]);
  // Opening a chat marks it as read, so refresh the unread counts a moment later.
  useEffect(() => { if (!peerId) return undefined; const t = setTimeout(loadThreads, 1200); return () => clearTimeout(t); }, [peerId, loadThreads]);

  // The Google window tells this page when the advisor finished connecting.
  useEffect(() => {
    const onMessage = e => { if (e.data?.type === 'advising-meet-google') { load(); if (e.data.ok) setNotice({ type: 'success', text: 'Google Calendar connected. You can now accept meetings.' }); } };
    window.addEventListener('message', onMessage);
    window.addEventListener('focus', load);
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('focus', load); };
  }, [load]);

  async function connectGoogle() {
    try { window.open((await api('/google/connect')).url, 'advising-google', 'width=520,height=680'); }
    catch (e) { setNotice({ type: 'error', text: e.message }); }
  }

  // Close the filter menu on an outside click or Escape.
  useEffect(() => {
    if (!filterOpen) return undefined;
    const onDown = e => { if (!filterRef.current?.contains(e.target)) setFilterOpen(false); };
    const onKey = e => { if (e.key === 'Escape') setFilterOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [filterOpen]);

  function openSheet(id, mode = null) { setSheet({ id, mode }); setNote(''); setSlot({ date: '', time: '' }); }

  // Bring the panel into view when a request or meeting is opened.
  useEffect(() => { if (sheet?.id && panelRef.current) panelRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [sheet?.id]);

  function pickStudent(id) { setPeerId(id); setShowHistory(false); setSheet(null); }

  async function act(meeting, action, body = {}) {
    setBusyId(meeting._id); setNotice(null);
    try {
      await api(`/${meeting._id}/${action}`, { method: 'PATCH', body: JSON.stringify(body) });
      const done = { accept: 'Meeting accepted. The student received the Google Meet invitation.', reject: 'Request declined.', reschedule: 'Time changed and the meeting is accepted. The student was notified.', cancel: 'Meeting cancelled. It stays on your desk as a priority until you offer a new time.', propose: 'New time sent to the student in their chat.' }[action];
      setToast({ type: 'success', text: done });
      setSheet(null);
      setBump(b => b + 1);
      await load();
      return true;
    } catch (e) {
      const text = e.code === 'GOOGLE_NOT_CONNECTED' ? `${e.message} Use “Connect Google” above.` : e.message;
      if (sheet) setNotice({ type: 'error', text }); else setToast({ type: 'error', text });
      if (e.code === 'GOOGLE_NOT_CONNECTED') load();
      return false;
    } finally { setBusyId(''); }
  }

  const meetings = data?.meetings || [];
  const google = data?.google;
  const all = split(meetings);
  const trash = meetings.filter(m => (m.status === 'rejected' || m.status === 'cancelled') && !needsReschedule(m));
  const unreadTotal = threads.reduce((n, t) => n + (t.unread || 0), 0);
  const livePeer = threads.find(t => t.student._id === peerId)?.student || null;
  const [peer, peerClosing] = useExitValue(livePeer);
  const peerHistory = split(meetings.filter(m => String(m.student?._id) === String(peerId))).history;
  const q = query.trim().toLowerCase();
  const pendingIds = new Set(all.pending.map(m => String(m.student?._id)));
  const visible = threads.filter(t => (!q || [personName(t.student), t.student.studentId, t.student.email].some(v => String(v || '').toLowerCase().includes(q)))
    && (filter !== 'unread' || t.unread > 0)
    && (filter !== 'pending' || pendingIds.has(String(t.student._id))));
  const sheetMeeting = sheet ? meetings.find(m => m._id === sheet.id) : null;

  const cfg = sheet && sheet.mode ? MODES[sheet.mode] : null;
  const sheetBusy = sheetMeeting ? busyId === sheetMeeting._id : false;
  const sheetWhen = sheetMeeting ? formatWhen(sheetMeeting.startsAt, sheetMeeting.endsAt, data?.timezone) : null;
  const isRequest = sheetMeeting?.status === 'pending';
  const isPrio = sheetMeeting ? needsReschedule(sheetMeeting) : false;
  const offered = isPrio && sheetMeeting.reschedule?.startsAt ? formatWhen(sheetMeeting.reschedule.startsAt, sheetMeeting.reschedule.endsAt, data?.timezone) : null;
  const endMode = isRequest ? 'reject' : 'cancel';
  const pickMode = k => openSheet(sheet.id, sheet.mode === k ? null : k);

  // The folder you opened fills the desk: who and when on the left, what you can do on the right.
  const sameStudent = sheetMeeting ? meetings.filter(m => String(m.student?._id) === String(sheetMeeting.student?._id) && m._id !== sheetMeeting._id) : [];
  const sheetStats = {
    held: sameStudent.filter(m => m.status === 'accepted' && !isUpcoming(m)).length,
    rejected: sameStudent.filter(m => m.status === 'rejected').length,
    cancelled: sameStudent.filter(m => m.status === 'cancelled').length
  };
  const panelView = sheetMeeting && (
    <section key={sheet.id} ref={panelRef} className="am-panel2 am-fit" aria-label="Meeting details">
      <div className="am-fit-main">
        <header className="am-fit-who">
          <span className="am-detail-av">{initialsOf(personName(sheetMeeting.student))}</span>
          <div><b>{personName(sheetMeeting.student)}</b><span>{[sheetMeeting.student?.studentId, sheetMeeting.student?.email].filter(Boolean).join(' · ')}</span></div>
          {isRequest ? <span className="am-status am-status-pending">Request</span> : isPrio ? <span className="am-status am-status-cancelled">Cancelled · needs a new time</span> : <StatusBadge meeting={sheetMeeting} />}
        </header>
        <div className="am-fit-when"><small>{isRequest ? 'Asking for' : isPrio ? 'Was scheduled for' : 'Meeting'}</small><b>{sheetWhen.day}</b><span>{sheetWhen.time}</span></div>
        {sheetMeeting.description && <blockquote className="am-fit-topic">“{sheetMeeting.description}”</blockquote>}
        {(sheetStats.held > 0 || sheetStats.rejected > 0 || sheetStats.cancelled > 0) && (
          <div className="am-fit-hist">
            <span className="am-meta">With you before:</span>
            {sheetStats.held > 0 && <span className="am-hout k-held">{sheetStats.held} held</span>}
            {sheetStats.rejected > 0 && <span className="am-hout k-rejected">{sheetStats.rejected} declined</span>}
            {sheetStats.cancelled > 0 && <span className="am-hout k-cancelled">{sheetStats.cancelled} cancelled</span>}
          </div>
        )}
        <div className="am-fit-join"><JoinButton meeting={sheetMeeting} /></div>
      </div>
      {isPrio ? (
        <div className="am-fit-side">
          <h3>Offer a new time</h3>
          {offered && <p className="am-fit-hint">Sent to the student: <b>{offered.day}, {offered.time}</b>. Waiting for their answer. You can send a different time below.</p>}
          {notice?.type === 'error' && <p className="am-hint am-error" role="alert">{notice.text}</p>}
          <div className="am-panel2-form">
            <SlotPicker anyTime api={api} timezone={data?.timezone} date={slot.date} time={slot.time} onChange={setSlot} excludeId={sheetMeeting._id} />
            <div className="am-field">
              <label htmlFor="am-panel-note">Note to the student <em>(optional)</em></label>
              <textarea id="am-panel-note" rows={3} maxLength={500} value={note} placeholder="Say sorry for the change, or why it was needed." onChange={e => setNote(e.target.value)} />
            </div>
            <div className="am-panel2-confirm">
              <button type="button" className="am-btn primary" disabled={sheetBusy || !slot.time} onClick={() => setAsk({ meeting: sheetMeeting, action: 'propose', body: { ...slot, note } })}>{sheetBusy ? 'Working…' : 'Send new time to student'}</button>
            </div>
            <p className="am-fit-hint">The student gets it in their chat and can accept or reject it.</p>
          </div>
        </div>
      ) : (
      <div className="am-fit-side">
        <h3>{isRequest ? 'Answer this request' : 'Manage this meeting'}</h3>
        <div className="am-panel2-actions">
          {isRequest && <button type="button" className="am-btn primary" disabled={sheetBusy} onClick={() => setAsk({ meeting: sheetMeeting, action: 'accept' })}>Accept</button>}
          <button type="button" className={`am-btn ghost${sheet.mode === 'change' ? ' is-on' : ''}`} aria-pressed={sheet.mode === 'change'} disabled={sheetBusy} onClick={() => pickMode('change')}>{MODES.change.label}</button>
          <button type="button" className={`am-btn ghost${sheet.mode === endMode ? ' is-on' : ''}`} aria-pressed={sheet.mode === endMode} disabled={sheetBusy} onClick={() => pickMode(endMode)}>{MODES[endMode].label}</button>
        </div>
        {notice?.type === 'error' && <p className="am-hint am-error" role="alert">{notice.text}</p>}
        {cfg ? (
          <div key={sheet.mode} className="am-panel2-form">
            {sheet.mode === 'change' && <SlotPicker anyTime api={api} timezone={data?.timezone} date={slot.date} time={slot.time} onChange={setSlot} excludeId={sheetMeeting._id} />}
            <div className="am-field">
              <label htmlFor="am-panel-note">{cfg.field} <em>(optional)</em></label>
              <textarea id="am-panel-note" rows={3} maxLength={500} value={note} placeholder={cfg.hint} onChange={e => setNote(e.target.value)} />
            </div>
            <div className="am-panel2-confirm">
              <button type="button" className="am-btn ghost" onClick={() => openSheet(sheet.id)}>Back</button>
              {sheet.mode === 'change'
                ? <button type="button" className="am-btn primary" disabled={sheetBusy || !slot.time} onClick={() => setAsk({ meeting: sheetMeeting, action: 'reschedule', body: { ...slot, note } })}>{sheetBusy ? 'Working…' : isRequest ? 'Accept at this time' : 'Move meeting'}</button>
                : <button type="button" className="am-btn danger" disabled={sheetBusy} onClick={() => setAsk({ meeting: sheetMeeting, action: sheet.mode, body: { note } })}>{sheetBusy ? 'Working…' : cfg.confirm}</button>}
            </div>
          </div>
        ) : <p className="am-fit-hint">{isRequest ? 'Accept it as asked, suggest another day/time, or reject it. The student is told straight away.' : 'Move it to another day/time, or cancel it. The student is told straight away.'}</p>}
      </div>
      )}
    </section>
  );

  const deskView = (
    <MeetingsDesktop meetings={[...all.priority, ...all.pending, ...all.upcoming]} trash={trash} timezone={data?.timezone} nameOf={m => personName(m.student)} unread={unreadTotal}
      onChats={() => { setSheet(null); setTab('chats'); }} activeId={sheet?.id} onCloseWindow={() => setSheet(null)}
      onOpen={m => openSheet(m._id)} onAccept={m => setAsk({ meeting: m, action: 'accept' })} onChange={m => openSheet(m._id, 'change')}
      notify={text => setToast({ type: 'success', text })}
      onTrash={(m, noteText) => act(m, m.status === 'pending' ? 'reject' : 'cancel', { note: noteText })}>
      {panelView}
    </MeetingsDesktop>
  );

  const chatsView = (
    <div className="am-chats">
    <form className="am-searchbar" role="search" onSubmit={e => { e.preventDefault(); searchRef.current?.blur(); }}>
      <div className="am-searchbox">
        <input ref={searchRef} type="search" placeholder="Search by student ID, full name or GUC email" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search students" />
        <button type="submit" className="am-searchgo" aria-label="Search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        </button>
      </div>
      <div className="am-filterwrap" ref={filterRef}>
        <button type="button" className={`am-filterbtn${filter !== 'all' ? ' is-on' : ''}`} aria-label="Filter students" aria-haspopup="menu" aria-expanded={filterOpen} onClick={() => setFilterOpen(o => !o)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.5 4h19l-7.5 9v6.5l-4 2V13z" /></svg>
        </button>
        {filterOpen && (
          <div className="am-filtermenu" role="menu">
            {FILTERS.map(([key, label]) => (
              <button key={key} type="button" role="menuitemradio" aria-checked={filter === key} className={filter === key ? 'is-chosen' : ''} onClick={() => { setFilter(key); setFilterOpen(false); }}>{label}</button>
            ))}
          </div>
        )}
      </div>
    </form>
    <div className={`am-split${livePeer ? ' has-peer' : ''}`}>
      <aside className="am-roster">
        <div className="am-roster-head"><h2>{visible.length} {visible.length === 1 ? 'student' : 'students'}</h2></div>
        <ul className="am-people">
          {visible.map(t => (
            <li key={t.student._id}>
              <button type="button" className={`am-person${peerId === t.student._id ? ' is-active' : ''}`} aria-current={peerId === t.student._id ? 'true' : undefined} onClick={() => pickStudent(t.student._id)}>
                <span className="am-chat-av">{initialsOf(personName(t.student))}</span>
                <span className="am-person-text"><b>{personName(t.student)}</b><small>{t.student.studentId || t.student.email}</small></span>
                {t.unread > 0
                  ? <span className="am-newmsg">New message<b>{t.unread}</b></span>
                  : <span className="am-quiet">{t.last ? shortWhen(t.last.createdAt, data?.timezone) : 'No messages'}</span>}
              </button>
            </li>
          ))}
          {!visible.length && <li className="am-hint am-pad">{threads.length ? 'No students match your search or filter.' : 'No assigned students yet.'}</li>}
        </ul>
      </aside>
      {peer && (
        <section key={peer._id} className={`am-detail${peerClosing ? ' is-closing' : ''}`}>
          <header className="am-detail-head">
            <span className="am-detail-av">{initialsOf(personName(peer))}</span>
            <div className="am-detail-name"><h2>{personName(peer)}</h2><span>{[peer.studentId, peer.email].filter(Boolean).join(' · ')}</span></div>
            <button type="button" className={`am-x${showHistory ? ' is-on' : ''}`} aria-label={showHistory ? 'Back to chat' : 'Show meeting history'} title={showHistory ? 'Back to chat' : 'Meeting history'} aria-pressed={showHistory} onClick={() => { setShowHistory(h => !h); setSheet(null); }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 7.5V12l3 2" /></svg>
            </button>
            <button type="button" className="am-x" aria-label="Close chat" onClick={() => { setPeerId(null); setShowHistory(false); setSheet(null); }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </header>
          {showHistory
            ? <div key="history" className="am-pane"><HistoryView meetings={peerHistory} timezone={data?.timezone} nameOf={m => personName(m.student)} /></div>
            : <ChatThread key={peer._id} api={api} role="advisor" showHeader={false} peerName={personName(peer)} studentId={peer._id} timezone={data?.timezone}
                refresh={bump} onChanged={loadThreads} emptyText="No messages yet. Say hello." />}
        </section>
      )}
    </div>
    </div>
  );

  return (
    <section className={`am-page${enhanced ? ' eh eh-page' : ''}`}>
      <div className="am-headrow">
        {enhanced ? <PageHead title="Advising meetings" /> : <div className="feature-view-head"><div>{onBack ? <PageTitleBack onBack={onBack} noHelp><h1>Advising meetings</h1></PageTitleBack> : <h1>Advising meetings</h1>}</div></div>}
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {loading ? <Loading rows={3} label="Loading meetings…"><p className="workflow-state">Loading meetings…</p></Loading> : <>
        {google && !google.connected && (
          <article className="am-google">
            <span>{google.configured === false ? 'Google Calendar is not set up on the server yet.' : 'Connect your Google account once so accepted meetings get a Google Meet link.'}</span>
            {google.configured !== false && <button type="button" className="am-btn primary" onClick={connectGoogle}>Connect Google</button>}
          </article>
        )}
        <Tabs tabs={[['desk', 'Desk', all.pending.length + all.priority.length], ['chats', 'Chats', unreadTotal]]} value={tab} onChange={t => { setTab(t); setSheet(null); }} />
        <div key={tab} className="am-pane">
          {tab === 'desk' ? deskView : chatsView}
        </div>
      </>}

      {ask && (() => {
        const w = formatWhen(ask.meeting.startsAt, ask.meeting.endsAt, data?.timezone);
        const who = personName(ask.meeting.student);
        const picked = ask.body?.date && ask.body?.time ? `${ask.body.date} at ${ask.body.time}` : '';
        const copy = {
          accept: { title: `Accept ${who}'s meeting?`, points: [{ text: `${w.day}, ${w.time}`, tone: 'good' }, { text: 'The student gets a Google Meet invitation straight away.' }], label: 'Accept meeting' },
          reschedule: { title: ask.meeting.status === 'pending' ? 'Accept at the new time?' : 'Move this meeting?', points: [{ text: `From ${w.day}, ${w.time}`, tone: 'warn' }, { text: `To ${picked}`, tone: 'good' }, { text: 'The student is notified straight away.' }], label: ask.meeting.status === 'pending' ? 'Accept at this time' : 'Move meeting' },
          propose: { title: 'Send this new time?', points: [{ text: picked, tone: 'good' }, { text: 'The student gets it in their chat and can accept or reject it.' }], label: 'Send new time' },
          reject: { title: `Reject ${who}'s request?`, points: [{ text: `${w.day}, ${w.time}`, tone: 'bad' }, { text: 'The student is told straight away and the request goes to the bin.' }], label: 'Reject request', danger: true },
          cancel: { title: `Cancel the meeting with ${who}?`, points: [{ text: `${w.day}, ${w.time}`, tone: 'bad' }, { text: 'It stays on your desk as a priority until you offer a new time.' }], label: 'Cancel meeting', danger: true }
        }[ask.action];
        return <AppConfirmDialog title={copy.title} points={copy.points} confirmLabel={copy.label} cancelLabel={ask.action === 'cancel' ? 'Keep meeting' : 'Cancel'} danger={copy.danger}
          onConfirm={async () => { const a = ask; setAsk(null); await act(a.meeting, a.action, a.body); }} onClose={() => setAsk(null)} />;
      })()}
      <EdgePanel meetings={meetings} timezone={data?.timezone} nameOf={m => personName(m.student)} />
      {toast && <div className="am-toast"><Notice notice={toast} onClose={() => setToast(null)} /></div>}
    </section>
  );
}

export default function AdvisingMeetingsAdvisorPage(props) {
  return <MeetingsBoundary><AdvisorPageInner {...props} /></MeetingsBoundary>;
}