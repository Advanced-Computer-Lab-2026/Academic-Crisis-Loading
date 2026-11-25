import { useId, useLayoutEffect, useRef, useState } from 'react';
import { barcodeBars } from './barcode.js';
import { receiptRows } from './receiptDocument.js';
import './receipt.css';

const EDGE = 34; // room around the paper for its shadow and the tape

// Outline of the paper: a straight strip torn off at the top and at the bottom.
function outline(width, height) {
  const teeth = Math.max(8, Math.round(width / 11));
  const step = width / teeth, depth = 6;
  let path = `M${EDGE} ${EDGE + depth}`;
  for (let i = 0; i < teeth; i++) path += `L${EDGE + step * (i + .5)} ${EDGE}L${EDGE + step * (i + 1)} ${EDGE + depth}`;
  path += `L${EDGE + width} ${EDGE + height - depth}`;
  for (let i = teeth; i > 0; i--) path += `L${EDGE + step * (i - .5)} ${EDGE + height}L${EDGE + step * (i - 1)} ${EDGE + height - depth}`;
  return path + 'Z';
}

// The paper itself is drawn, so the window and the PDF get exactly the same one.
function Paper({ width, height }) {
  const id = useId().replaceAll(':', '');
  const middle = EDGE + width / 2;
  // Wrapped, because the PDF draws an svg without its own position and margins.
  return <div className="rc-shape" aria-hidden="true"><svg width={width + EDGE * 2} height={height + EDGE * 2} viewBox={`0 0 ${width + EDGE * 2} ${height + EDGE * 2}`} focusable="false">
    <defs>
      <linearGradient id={id + 'p'} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#f3f0e8"/><stop offset=".12" stopColor="#fcfaf5"/><stop offset=".62" stopColor="#fbf9f3"/><stop offset=".9" stopColor="#f7f4ec"/><stop offset="1" stopColor="#ece7db"/></linearGradient>
      <linearGradient id={id + 'f'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4b3f2a" stopOpacity="0"/><stop offset=".5" stopColor="#4b3f2a" stopOpacity=".075"/><stop offset=".52" stopColor="#fff" stopOpacity=".75"/><stop offset="1" stopColor="#fff" stopOpacity="0"/></linearGradient>
      <filter id={id + 's'} x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="9"/></filter>
      <clipPath id={id + 'c'}><path d={outline(width, height)}/></clipPath>
    </defs>
    <path d={outline(width, height)} transform="translate(3 10)" fill="#241650" opacity=".26" filter={`url(#${id}s)`}/>
    <path d={outline(width, height)} fill={`url(#${id}p)`}/>
    <g clipPath={`url(#${id}c)`}>
      <rect x={EDGE} y={EDGE + height * .34 - 17} width={width} height="34" fill={`url(#${id}f)`}/>
      <rect x={EDGE} y={EDGE + height * .7 - 17} width={width} height="34" fill={`url(#${id}f)`}/>
    </g>
    <g transform={`rotate(-2.2 ${middle} ${EDGE + 2})`}>
      <path d={`M${middle - 62} ${EDGE - 15}l4 5-4 5 4 5-4 5 4 5-4 5 2 4h124l-3-5 3-5-3-5 3-5-3-5 3-5-3-4Z`} fill="#b9a4ee" opacity=".62"/>
      <path d={`M${middle - 58} ${EDGE - 8}h116M${middle - 58} ${EDGE + 9}h116`} stroke="#fff" strokeWidth="1.5" opacity=".35"/>
    </g>
  </svg></div>;
}

function Barcode({ value }) {
  const { width, bars } = barcodeBars(value);
  return <div className="rc-barcode" aria-hidden="true"><svg width="230" height="50" viewBox={`0 0 ${width} 50`} preserveAspectRatio="none" focusable="false">
    {bars.map(([x, size]) => <rect key={x} x={x} y="0" width={size} height="50" fill="#1d1a26" shapeRendering="crispEdges"/>)}
  </svg></div>;
}

const GROUPS = [
  ['Student', 'Student ID'],
  ['Course', 'Academic term', 'Installment'],
  ['Payment date', 'Confirmation date', 'Payment status', 'Payment method'],
  ['Deferred-charge reference', 'Transaction reference', 'Request reference']
];
const STACKED = GROUPS[3]; // long codes get a line of their own

/* A payment document as a till receipt. sceneRef is what the PDF copies: the paper with the surface it lies on. */
export default function ReceiptPaper({ document, titleId, sceneRef, children }) {
  const paper = useRef(null);
  const [size, setSize] = useState(null);
  useLayoutEffect(() => {
    const measure = () => setSize({ width: paper.current.offsetWidth, height: paper.current.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(paper.current);
    return () => observer.disconnect();
  }, []);

  const deferred = document?.type === 'deferred-confirmation';
  const amountLabel = deferred ? 'Amount due' : 'Amount paid';
  const rows = new Map(document ? receiptRows(document) : []);
  const amount = rows.get(amountLabel);
  rows.delete(amountLabel);
  const groups = GROUPS.map(labels => labels.filter(label => rows.has(label)).map(label => [label, rows.get(label)]));

  return <div ref={sceneRef} className="rc-scene">
    <article ref={paper} className="rc-paper">
      {size && <Paper {...size}/>}
      <div className="rc-print">
        <header className="rc-head">
          <p className="rc-brand">UNIVERSITY SCHEDULE</p>
          <p className="rc-subtitle">Extra credit hours · University payment services</p>
        </header>
        <hr className="rc-cut"/>
        <h2 id={titleId} className="rc-title">{document?.title || 'Payment document'}</h2>
        <hr className="rc-cut"/>
        {children}
        {document && <>
          {groups.map((group, index) => group.length > 0 && <dl className="rc-rows" key={index}>{group.map(([label, value]) => <div className={STACKED.includes(label) ? 'is-stacked' : ''} key={label}>
            <dt>{label}</dt><i aria-hidden="true"/><dd>{value}</dd>
          </div>)}</dl>)}
          <hr className="rc-cut"/>
          <div className="rc-total"><span>{amountLabel}</span><strong>{amount}</strong></div>
          <hr className="rc-cut is-double"/>
          {document.notice && <p className="rc-notice">{document.notice}</p>}
          <div className="rc-bottom"><Barcode value={document.requestId}/><div className="rc-stamp"><span className={deferred ? 'is-deferred' : ''}>{deferred ? 'Deferred' : 'Paid'}</span></div></div>
          <p className="rc-footnote">{deferred ? 'Keep this confirmation for your records. This is not proof of payment.' : 'Payment confirmed. Keep this receipt for your records.'}</p>
        </>}
      </div>
    </article>
  </div>;
}
