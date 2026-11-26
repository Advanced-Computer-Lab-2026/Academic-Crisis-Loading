import { useId, useState } from 'react';
import { PENDING_STATUSES, money, studentLabel, when } from './financialRecordsApi.js';
import './financial-statistics.css';

// Chart colours match the status badges of the list. Refunded has its own blue, used by no other status.
const GROUPS = [
  ['Paid', 'var(--status-green-bar)', r => r.status === 'Paid'],
  ['Refunded', 'var(--status-blue-bar)', r => r.status === 'Refunded'],
  ['Cancelled', '#98a3b8', r => r.status === 'Cancelled'],
  ['Pending', 'var(--status-amber-bar)', r => PENDING_STATUSES.includes(r.status)],
  ['Failed', 'var(--status-red-bar)', r => r.status === 'Failed']
];
const RADIUS = 86;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const plain = value => value.toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ICONS = {
  chart: <path d="M5 20V11M12 20V4M19 20v-6" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></>,
  alert: <><path d="M12 4 3 20h18L12 4Z" /><path d="M12 10v4M12 17h.01" /></>
};
const Icon = ({ name, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;

function Insight({ tone, icon, title, children }) {
  return <div className={`fin-stats-insight is-${tone}`}><span><Icon name={icon} /></span><p><b>{title}</b>{children}</p></div>;
}

// Statistics of the records. Closed by default: a one-line summary that opens into the full chart.
export default function FinancialStatistics({ records = [], selectedStatus, onSelect, metrics, summaryLabel, insights = [], ariaLabel = 'Financial statistics', centerLabel, centerValue, centerSubtext }) {
  const isMetricDashboard = Array.isArray(metrics);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(isMetricDashboard ? 'count' : 'amount');
  const panelId = useId();

  const groups = isMetricDashboard
    ? metrics.map(item => ({
      key: item.key,
      name: item.label,
      color: item.color,
      unit: item.unit,
      count: Number(item.value || 0),
      amount: Number(item.value || 0)
    }))
    : GROUPS.map(([name, color, matches]) => {
      const rows = records.filter(matches);
      return { key: name, name, color, rows, count: rows.length, amount: rows.reduce((sum, r) => sum + Number(r.amount || 0), 0) };
    });
  const total = { count: groups.reduce((sum, g) => sum + g.count, 0), amount: groups.reduce((sum, g) => sum + g.amount, 0) };
  const share = group => isMetricDashboard
    ? (total.count ? group.count / total.count * 100 : 0)
    : (total[mode] ? group[mode] / total[mode] * 100 : 0);
  const find = name => groups.find(group => group.name === name || group.key === name);
  const selected = selectedStatus ? find(selectedStatus) : null;

  let offset = 0;
  const segments = groups.map(group => {
    const dash = share(group) / 100 * CIRCUMFERENCE;
    const segment = { ...group, dash, offset };
    offset += dash;
    return segment;
  });

  const pending = isMetricDashboard ? null : find('Pending');
  const failed = isMetricDashboard ? null : find('Failed');
  const deferredCount = pending?.rows.filter(r => r.status === 'Deferred to Next Installment').length || 0;
  const returnedShare = isMetricDashboard || !total.amount ? 0 : Math.round((find('Refunded').amount + find('Cancelled').amount) / total.amount * 100);
  const latestFailed = failed ? [...failed.rows].sort((a, b) => new Date(b.date) - new Date(a.date))[0] : null;
  const recordCount = `${total.count} ${total.count === 1 ? 'record' : 'records'}`;

  return <section className={`fin-stats${open ? ' is-open' : ''}`} aria-label={ariaLabel}>
    <button type="button" className="fin-stats-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
      <span className="fin-stats-icon"><Icon name="chart" size={21} /></span>
      <span className="fin-stats-title"><b>Statistics</b><small>{isMetricDashboard ? summaryLabel : `${money(total.amount)} · ${recordCount}`}</small></span>
      <span className="fin-stats-preview" aria-hidden="true">
        <span className="fin-stats-strip">{groups.filter(g => g.amount > 0).map(g => <i key={g.key} style={{ flexGrow: g.amount, background: g.color }} />)}</span>
        <span className="fin-stats-legend">{groups.map(g => <span key={g.name}><i style={{ background: g.color }} />{g.name} <b>{g.count}</b></span>)}</span>
      </span>
      {selected && <span className="fin-stats-filter"><i style={{ background: selected.color }} aria-hidden="true" />Showing {selected.name.toLowerCase()}</span>}
      <span className="fin-stats-cta"><span>{open ? 'Hide statistics' : 'Show statistics'}</span><Icon name="chevron" size={18} /></span>
    </button>

    <div className="fin-stats-panel" id={panelId}><div className="fin-stats-clip"><div className="fin-stats-inner">
      <div className="fin-stats-heading">
        <div><h2>{isMetricDashboard ? mode === 'count' ? 'Pending work metrics' : 'Share by metric' : mode === 'amount' ? 'Volume by status' : 'Records by status'}</h2><p>{isMetricDashboard ? 'Select a metric to filter the dashboard below.' : 'Select a status to filter the list below. Select it again to show all.'}</p></div>
        <div className="fin-stats-mode" role="group" aria-label="Chart measure">{(isMetricDashboard ? [['count', 'Count'], ['share', 'Share']] : [['amount', 'Amount'], ['count', 'Count']]).map(([key, label]) => <button type="button" key={key} className={mode === key ? 'is-active' : ''} aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>)}</div>
      </div>
      <div className="fin-stats-content">
        <div className="fin-stats-donut">
          <svg viewBox="0 0 220 220" role="group" aria-label={isMetricDashboard ? `${total.count} tracked metric values across ${groups.length} metrics` : `${money(total.amount)} across ${recordCount}`}>
            <circle className="fin-stats-track" cx="110" cy="110" r={RADIUS} fill="none" strokeWidth="27" />
            {segments.map((segment, index) => <circle key={segment.key} className={`fin-stats-segment${selected ? segment.key === selectedStatus ? ' is-selected' : ' is-dimmed' : ''}`} style={{ '--i': index, stroke: segment.color }} role="button" tabIndex={segment.count ? 0 : -1} aria-pressed={segment.key === selectedStatus} aria-label={isMetricDashboard ? `${segment.name}: ${segment.count} ${segment.unit}` : `${segment.name}: ${segment.count} records, ${money(segment.amount)}`}
              onClick={() => onSelect(segment.key)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(segment.key); } }}
              cx="110" cy="110" r={RADIUS} fill="none" strokeWidth="27" strokeDasharray={`${segment.dash} ${CIRCUMFERENCE - segment.dash}`} strokeDashoffset={-segment.offset} transform="rotate(-90 110 110)" />)}
          </svg>
          <button type="button" className="fin-stats-center" onClick={() => onSelect(null)} aria-label={isMetricDashboard ? 'Show all pending work' : 'Show all financial records'}>{isMetricDashboard
            ? mode === 'count' ? <><small>{centerLabel || 'TOTAL'}</small><strong>{Number(centerValue ?? total.count).toLocaleString()}</strong><span>{centerSubtext || `${total.count} tracked values`}</span></> : <><small>METRIC SHARE</small><strong>100%</strong><span>{centerSubtext || `${total.count} tracked values`}</span></>
            : mode === 'amount' ? <><small>EGP</small><strong>{plain(total.amount)}</strong><span>{recordCount}</span></> : <><small>RECORDS</small><strong>{total.count}</strong><span>{money(total.amount)}</span></>}</button>
        </div>
        <div className="fin-stats-rows">{groups.map((group, index) => <button type="button" key={group.key} style={{ '--color': group.color, '--i': index }} className={`fin-stats-row${selectedStatus === group.key ? ' is-selected' : ''}`} aria-pressed={selectedStatus === group.key} onClick={() => onSelect(group.key)}>
          {isMetricDashboard
            ? <span className="fin-stats-row-top is-metric"><i aria-hidden="true" /><b>{group.name}</b><small>{group.unit}</small><span>{mode === 'count' ? group.count.toLocaleString() : `${Math.round(share(group))}%`}</span></span>
            : <span className="fin-stats-row-top"><i aria-hidden="true" /><b>{group.name}</b><small>{group.count} {group.count === 1 ? 'record' : 'records'}</small><span>{money(group.amount)}</span><strong>{Math.round(share(group))}%</strong></span>}
          <span className="fin-stats-bar" aria-hidden="true"><i style={{ width: `${share(group)}%` }} /></span>
        </button>)}</div>
        <div className="fin-stats-insights">{isMetricDashboard ? insights.map(item => <Insight key={item.title} tone={item.tone} icon={item.icon} title={item.title}>{item.body}</Insight>) : mode === 'amount' ? <>
          <Insight tone="amber" icon="clock" title={`${money(pending.amount)} pending`}>{pending.count} {pending.count === 1 ? 'request is' : 'requests are'} awaiting a payment choice or deferred to the next installment.</Insight>
          <Insight tone="violet" icon="undo" title={`${returnedShare}% returned`}>Cancelled and refunded charges make up {returnedShare > 50 ? 'more than half' : 'part'} of the volume.</Insight>
        </> : <>
          <Insight tone="red" icon="alert" title={`${failed.count} failed ${failed.count === 1 ? 'payment' : 'payments'}`}>{latestFailed ? `${studentLabel(latestFailed)} · ${money(latestFailed.amount)} on ${when(latestFailed.date, true)} needs follow-up.` : 'No failed payments need follow-up.'}</Insight>
          <Insight tone="amber" icon="clock" title={`${pending.count} still open`}>{deferredCount} deferred to the next installment and {pending.count - deferredCount} awaiting a payment choice.</Insight>
        </>}</div>
      </div>
    </div></div></div>
  </section>;
}
