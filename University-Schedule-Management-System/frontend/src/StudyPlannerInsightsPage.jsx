import { useCallback, useEffect, useRef, useState } from 'react';
import ErrorDialog from './ErrorDialog.jsx';
import './study-planner-insights.css';

// Study Planner insights (administrator): what the Study Planner gives the university.
// Empty classroom time turned into study space, students reached, when and where demand peaks.

const PERIODS = [['week', 'This week'], ['term', 'This term']];
const STATUS = [
  ['completed', 'Completed'], ['confirmed', 'Confirmed'], ['pending', 'Waiting for classmates'],
  ['invalidated', 'Clashed, needs rebooking'], ['cancelled', 'Cancelled'], ['expired', 'Expired']
];

const I = ({ d, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const IC = {
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18M9 16l2 2 4-4" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 0 1 0 6M21 20c0-2.6-1.6-4.8-4-5.6" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  group: <><circle cx="7" cy="9" r="2.5" /><circle cx="17" cy="9" r="2.5" /><circle cx="12" cy="6" r="2.5" /><path d="M2 19c0-2.5 2.2-4.5 5-4.5M22 19c0-2.5-2.2-4.5-5-4.5M7 20c0-2.8 2.2-5 5-5s5 2.2 5 5" /></>,
  door: <><path d="M5 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17M3 21h18" /><circle cx="13" cy="12" r=".9" fill="currentColor" /></>,
  flame: <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5.5 1-8.5Z" />,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z" /><path d="m9 12 2 2 4-4" /></>,
  sparkle: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />,
  table: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M3 15h18M9 4v16" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  book: <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z" /><path d="M4 19a2 2 0 0 1 2-2h13" /></>,
  up: <path d="m6 15 6-6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />
};
const NOTE_ICON = { peak: 'flame', room: 'door', space: 'grid', recover: 'shield' };

// Count up to a number once it is known (skipped when the user prefers less motion).
function useCountUp(value, duration = 900) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (typeof value !== 'number') return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setShown(value); return undefined; }
    let frame; const start = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - start) / duration);
      setShown(value * (1 - (1 - k) ** 3));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return shown;
}

const fmt = (n, decimals = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

function Delta({ value, unit = '%', vs = 'vs last week' }) {
  if (value === null || value === undefined) return null;
  const dir = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  return (
    <span className={`spi-delta is-${dir}`} title={vs}>
      {dir !== 'flat' && <I d={IC[dir]} size={12} />}
      {dir === 'flat' ? 'No change' : `${value > 0 ? '+' : ''}${value}${unit}`}
      <em>{vs}</em>
    </span>
  );
}

// A small hover tooltip shared by every chart on the page.
function useTip() {
  const [tip, setTip] = useState(null);
  const show = useCallback((event, content) => {
    const r = event.currentTarget.getBoundingClientRect();
    setTip({ x: r.left + r.width / 2, y: r.top, content });
  }, []);
  const hide = useCallback(() => setTip(null), []);
  const node = tip && (
    <div className="spi-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.content}</div>
  );
  return { show, hide, node };
}

function Sparkline({ points }) {
  const w = 120; const h = 36; const max = Math.max(1, ...points);
  const step = w / Math.max(1, points.length - 1);
  const xy = points.map((v, i) => [i * step, h - 3 - (v / max) * (h - 8)]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const last = xy[xy.length - 1];
  return (
    <svg className="spi-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={`${line} L${w},${h} L0,${h} Z`} className="spi-spark-area" />
      <path d={line} className="spi-spark-line" />
      {last && <circle cx={last[0]} cy={last[1]} r="3.5" className="spi-spark-dot" />}
    </svg>
  );
}

function KpiCard({ icon, label, value, decimals = 0, suffix = '', delta, deltaUnit, children }) {
  const n = useCountUp(value);
  return (
    <article className="spi-kpi">
      <div className="spi-kpi-top">
        <span className="spi-kpi-icon"><I d={IC[icon]} /></span>
        <span className="spi-kpi-label">{label}</span>
      </div>
      <b className="spi-kpi-value">{fmt(n, decimals)}<small>{suffix}</small></b>
      <div className="spi-kpi-foot">
        <Delta value={delta} unit={deltaUnit} />
        {children}
      </div>
    </article>
  );
}

// Five steps of one hue (violet), light to dark: magnitude, never identity.
const heatStep = (v, max) => (!v || !max ? 0 : Math.min(5, Math.max(1, Math.ceil((v / max) * 5))));

function Heatmap({ data, tip, asTable }) {
  if (asTable) {
    return (
      <div className="spi-table-wrap">
        <table className="spi-table">
          <thead><tr><th scope="col">Day</th>{data.heat[0]?.cells.map((c) => <th scope="col" key={c.start}>{c.slot}</th>)}</tr></thead>
          <tbody>{data.heat.map((d) => (
            <tr key={d.day}><th scope="row">{d.day}</th>{d.cells.map((c) => <td key={c.start}>{c.bookings ? `${c.bookings} (${c.students} students)` : '—'}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
    );
  }
  const cols = data.heat[0]?.cells.length || 5;
  return (
    <div className="spi-heat" style={{ gridTemplateColumns: `minmax(40px, 56px) repeat(${cols}, minmax(0, 1fr))` }}>
      <span />
      {data.heat[0]?.cells.map((c) => <span key={c.start} className="spi-heat-col">{c.start}</span>)}
      {data.heat.map((d) => (
        <div className="spi-heat-row" key={d.day}>
          <span className="spi-heat-day">{d.short}</span>
          {d.cells.map((c) => {
            const step = heatStep(c.bookings, data.maxHeat);
            const isPeak = data.peak && data.peak.day === d.day && data.peak.slot === c.slot;
            return (
              <button type="button" key={c.start} className={`spi-heat-cell s${step}${isPeak ? ' is-peak' : ''}`}
                aria-label={`${d.day} ${c.slot}: ${c.bookings} bookings, ${c.students} students`}
                onMouseEnter={(e) => tip.show(e, <><b>{d.day} · {c.slot}</b><span>{c.bookings} booking{c.bookings === 1 ? '' : 's'} · {c.students} student{c.students === 1 ? '' : 's'}</span></>)}
                onFocus={(e) => tip.show(e, <><b>{d.day} · {c.slot}</b><span>{c.bookings} bookings · {c.students} students</span></>)}
                onMouseLeave={tip.hide} onBlur={tip.hide}>
                {isPeak && <span className="spi-peak-tag"><I d={IC.flame} size={10} />Peak</span>}
                {c.bookings > 0 && <span className="spi-heat-n">{c.bookings}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function RoomsRing({ used, total }) {
  const r = 30; const c = 2 * Math.PI * r; const share = total ? used / total : 0;
  return (
    <div className="spi-ring">
      <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">
        <circle cx="38" cy="38" r={r} className="spi-ring-track" />
        <circle cx="38" cy="38" r={r} className="spi-ring-fill" strokeDasharray={`${c * share} ${c}`} transform="rotate(-90 38 38)" />
      </svg>
      <div><b>{used} of {total}</b><span>bookable rooms used for study</span></div>
    </div>
  );
}

function DailyBars({ trend, tip }) {
  const max = Math.max(1, ...trend.map((d) => d.bookings));
  return (
    <div className="spi-bars" role="img" aria-label={`Daily bookings over 14 days, highest ${max}`}>
      {trend.map((d) => (
        <div key={d.date} className={`spi-bar-col${d.isToday ? ' is-today' : ''}${d.isFriday ? ' is-off' : ''}`}
          tabIndex={0}
          onMouseEnter={(e) => tip.show(e, <><b>{d.label}</b><span>{d.isFriday ? 'Weekend' : `${d.bookings} booking${d.bookings === 1 ? '' : 's'} · ${d.hours} h`}</span></>)}
          onFocus={(e) => tip.show(e, <><b>{d.label}</b><span>{d.bookings} bookings · {d.hours} h</span></>)}
          onMouseLeave={tip.hide} onBlur={tip.hide}>
          <div className="spi-bar-track">
            <span className="spi-bar" style={{ height: `${d.isFriday ? 0 : Math.max(d.bookings ? 6 : 0, (d.bookings / max) * 100)}%` }} />
          </div>
          <span className="spi-bar-label">{d.day.slice(0, 2)}<i>{d.label.split(' ')[1]}</i></span>
        </div>
      ))}
    </div>
  );
}

function Outcomes({ statuses, tip }) {
  const total = statuses.reduce((t, s) => t + s.count, 0);
  const label = Object.fromEntries(STATUS);
  return (
    <div className="spi-outcomes">
      <div className="spi-stack" role="img" aria-label={statuses.map((s) => `${label[s.status]} ${s.count}`).join(', ')}>
        {total ? statuses.filter((s) => s.count).map((s) => (
          <span key={s.status} className={`spi-seg is-${s.status}`} style={{ flexGrow: s.count }}
            onMouseEnter={(e) => tip.show(e, <><b>{label[s.status]}</b><span>{s.count} · {Math.round((s.count / total) * 100)}%</span></>)}
            onMouseLeave={tip.hide} />
        )) : <span className="spi-seg is-empty" />}
      </div>
      <ul className="spi-legend">
        {statuses.map((s) => (
          <li key={s.status}><i className={`spi-swatch is-${s.status}`} aria-hidden="true" /><span>{label[s.status]}</span><b>{s.count}</b></li>
        ))}
      </ul>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="spi-page" aria-busy="true" role="status" aria-label="Loading insights">
      <div className="spi-sk spi-sk-hero" />
      <div className="spi-kpis">{[0, 1, 2, 3].map((i) => <div key={i} className="spi-sk spi-sk-kpi" />)}</div>
      <div className="spi-grid-a"><div className="spi-sk spi-sk-panel" /><div className="spi-sk spi-sk-panel" /></div>
    </div>
  );
}

export default function StudyPlannerInsightsPage({ base, token }) {
  const [period, setPeriod] = useState('week');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [asTable, setAsTable] = useState(false);
  const tip = useTip();
  const reqId = useRef(0);

  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    fetch(`${String(base || '').replace(/\/$/, '')}/api/study-planner-insights?period=${period}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async (r) => { const body = await r.json().catch(() => ({})); if (!r.ok) throw new Error(body.message || 'We couldn’t load the Study Planner insights.'); return body; })
      .then((body) => { if (id === reqId.current) setData(body); })
      .catch((err) => { if (id === reqId.current) setError(err.message); })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  }, [base, token, period]);

  const roomHours = useCountUp(data?.kpis.roomHours ?? 0, 1200);

  if (!data && loading) return <Skeleton />;
  if (!data) {
    return <section className="spi-page"><h1 className="spi-title">Study Planner insights</h1>
      {error && <ErrorDialog title="Couldn’t load insights" message={error} onClose={() => setError('')} />}</section>;
  }

  const k = data.kpis;
  const empty = k.bookings === 0;
  const maxRoom = Math.max(1, ...data.rooms.map((r) => r.hours));
  const vs = data.period === 'week' ? 'vs last week' : '';

  return (
    <section className={`spi-page${loading ? ' is-refreshing' : ''}`}>
      <header className="spi-hero">
        <div className="spi-hero-glow" aria-hidden="true" />
        <div className="spi-hero-main">
          <span className="spi-eyebrow"><I d={IC.sparkle} size={14} />Study Planner insights · {data.term.season} {data.term.academicYear}</span>
          <h1 className="spi-title">
            <span className="spi-hero-number">{fmt(roomHours, 1)}</span>
            <span className="spi-hero-unit">room-hours</span>
          </h1>
          <p>of empty classroom time turned into study space · {data.label.toLowerCase()} ({data.fromLabel} – {data.toLabel})</p>
          <div className="spi-hero-chips">
            {data.deltas && <Delta value={data.deltas.roomHours} vs={vs} />}
            <span className="spi-hero-chip"><I d={IC.people} size={14} />{fmt(k.studentHours, 1)} student study hours</span>
            <span className="spi-hero-chip"><I d={IC.door} size={14} />{data.roomsUsed} rooms used</span>
          </div>
        </div>
        <div className="spi-hero-side">
          <div className="spi-periods" role="group" aria-label="Period">
            {PERIODS.map(([v, l]) => (
              <button key={v} type="button" aria-pressed={period === v} className={period === v ? 'is-on' : ''} onClick={() => setPeriod(v)}>{l}</button>
            ))}
          </div>
          <div className="spi-hero-art" aria-hidden="true">
            {Array.from({ length: 24 }, (_, i) => <i key={i} className={`h${(i * 7) % 5}`} />)}
          </div>
        </div>
      </header>

      <div className="spi-kpis">
        <KpiCard icon="calendar" label="Study sessions booked" value={k.bookings} delta={data.deltas?.bookings}>
          <Sparkline points={data.trend.map((d) => d.bookings)} />
        </KpiCard>
        <KpiCard icon="people" label="Students reached" value={k.students} delta={data.deltas?.students} />
        <KpiCard icon="clock" label="Student study hours" value={k.studentHours} decimals={1} suffix=" h" />
        <KpiCard icon="group" label="Group sessions" value={k.groupShare} suffix="%" delta={data.deltas?.groupShare} deltaUnit=" pts">
          <span className="spi-kpi-note">avg {k.avgGroupSize} per session</span>
        </KpiCard>
      </div>

      {data.notes.length > 0 && (
        <ul className="spi-notes" aria-label="Takeaways">
          {data.notes.map((n) => (
            <li key={n.kind} className={`is-${n.kind}`}><span className="spi-note-icon"><I d={IC[NOTE_ICON[n.kind]]} size={16} /></span>{n.text}</li>
          ))}
        </ul>
      )}

      {empty && (
        <div className="spi-empty">
          <span className="spi-empty-art"><I d={IC.calendar} size={28} /></span>
          <b>No study sessions {data.period === 'week' ? 'this week' : 'this term'} yet</b>
          <p>As students book rooms in the Study Planner, this page shows how much classroom time they turn into study space, and when and where demand peaks.</p>
        </div>
      )}

      <div className="spi-grid-a">
        <section className="spi-panel">
          <header className="spi-panel-head">
            <div><h2>When students study</h2><p>Bookings by day and slot · stronger colour means busier</p></div>
            <button type="button" className="spi-view-toggle" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
              <I d={asTable ? IC.grid : IC.table} size={15} />{asTable ? 'Heatmap' : 'Table'}
            </button>
          </header>
          <Heatmap data={data} tip={tip} asTable={asTable} />
          {!asTable && (
            <div className="spi-scale" aria-hidden="true">
              <span>Fewer</span>{[1, 2, 3, 4, 5].map((s) => <i key={s} className={`spi-heat-cell s${s}`} />)}<span>More</span>
              {data.peak && <em className="spi-scale-peak"><I d={IC.flame} size={12} />Peak: {data.peak.day} {data.peak.slot}</em>}
            </div>
          )}
        </section>

        <section className="spi-panel">
          <header className="spi-panel-head"><div><h2>Most requested rooms</h2><p>By bookings, with hours booked</p></div></header>
          {data.rooms.length ? (
            <ol className="spi-rooms">
              {data.rooms.map((r, i) => (
                <li key={r.room} className={i < 3 ? `is-top is-${i + 1}` : ''}>
                  <span className="spi-rank">{i + 1}</span>
                  <div className="spi-room-main">
                    <div className="spi-room-top"><b>{r.room}</b><span>{r.type}{r.seats ? ` · ${r.seats} seats` : ''}</span></div>
                    <div className="spi-meter"><span style={{ width: `${(r.hours / maxRoom) * 100}%` }} /></div>
                  </div>
                  <div className="spi-room-num"><b>{fmt(r.hours, 1)} h</b><span>{r.bookings} booking{r.bookings === 1 ? '' : 's'}</span></div>
                </li>
              ))}
            </ol>
          ) : <p className="spi-muted">No rooms booked yet.</p>}
          <RoomsRing used={data.roomsUsed} total={data.roomsTotal} />
        </section>
      </div>

      <div className="spi-grid-b">
        <section className="spi-panel">
          <header className="spi-panel-head"><div><h2>Daily bookings</h2><p>Last 14 days{data.period === 'term' ? ' of the term' : ''}</p></div></header>
          <DailyBars trend={data.trend} tip={tip} />
        </section>

        <section className="spi-panel">
          <header className="spi-panel-head"><div><h2>How sessions ended up</h2><p>{data.label}</p></div></header>
          <Outcomes statuses={data.statuses} tip={tip} />
          <div className="spi-recover">
            <span className="spi-recover-icon"><I d={IC.shield} size={18} /></span>
            <div><b>{data.recovered} of {data.invalidated}</b><span>timetable clashes rebooked in one click, with no staff involved</span></div>
          </div>
        </section>

        <section className="spi-panel">
          <header className="spi-panel-head"><div><h2>Top courses</h2><p>What students study together</p></div></header>
          {data.courses.length ? (
            <ol className="spi-courses">
              {data.courses.map((c) => (
                <li key={c.code}>
                  <span className="spi-course-icon"><I d={IC.book} size={15} /></span>
                  <div><b>{c.code}</b><span>{c.name}</span></div>
                  <div className="spi-course-num"><b>{c.bookings}</b><span>{c.students} students</span></div>
                </li>
              ))}
            </ol>
          ) : <p className="spi-muted">No course-linked sessions yet.</p>}
        </section>
      </div>

      {tip.node}
      {error && <ErrorDialog title="Couldn’t load insights" message={error} onClose={() => setError('')} />}
    </section>
  );
}
