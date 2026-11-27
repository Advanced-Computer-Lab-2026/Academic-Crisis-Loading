import {useId} from 'react';
import './unify-logo.css';

// Rounded, heavy "NIFY" letters drawn as strokes so they match the mark and need no web font.
const LETTERS = [
  {w: 76, d: 'M12 88V12L64 88V12'},
  {w: 24, d: 'M12 12V88'},
  {w: 68, d: 'M12 88V12H56M12 48H46'},
  {w: 76, d: 'M12 12L38 50L64 12M38 50V88'},
];

/**
 * Animated Unify logo (mark + wordmark).
 * variant="header" -> app top bar (follows the page colours)
 * variant="hero"   -> sign-in hero on the violet background (light wordmark)
 * The mark idles gently (float, orbit tilt, sparkle); on mount the U pops in and NIFY unfolds beside it.
 */
export default function UnifyLogo({variant = 'header', className = ''}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ug = `ul-ug-${id}`, rg = `ul-rg-${id}`, lg = `ul-lg-${id}`;
  return <div className={`unify-logo is-${variant} ${className}`.trim()} aria-hidden="true">
    <svg width="0" height="0" style={{position: 'absolute'}}><defs>
      <linearGradient id={ug} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{stopColor: 'var(--ul-mark-light)'}}/><stop offset="1" style={{stopColor: 'var(--ul-mark-dark)'}}/></linearGradient>
      <linearGradient id={rg} x1="0" y1="0" x2="1" y2="0"><stop offset="0" style={{stopColor: 'var(--ul-ring)'}} stopOpacity=".25"/><stop offset=".5" style={{stopColor: 'var(--ul-ring)'}}/><stop offset="1" style={{stopColor: 'var(--ul-ring)'}} stopOpacity=".25"/></linearGradient>
      <linearGradient id={lg} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100"><stop offset="0" style={{stopColor: 'var(--ul-w1)'}}/><stop offset="1" style={{stopColor: 'var(--ul-w2)'}}/></linearGradient>
    </defs></svg>
    <svg className="ul-mark" viewBox="0 0 136 140"><g transform="translate(8 14)">
      <ellipse className="ul-glow" cx="60" cy="72" rx="52" ry="46" fill="var(--ul-glow)"/>
      <g className="ul-ring"><path d="M5 78A55 14 0 0 1 115 78" fill="none" stroke={`url(#${rg})`} strokeWidth="3" strokeLinecap="round" opacity=".55"/></g>
      <g className="ul-fl">
        <path className="ul-u" d="M30 30V68a30 30 0 0 0 60 0V30" fill="none" stroke={`url(#${ug})`} strokeWidth="24" strokeLinecap="round"/>
        <path d="M60 -6L100 8L60 22L20 8Z" style={{fill: 'var(--ul-cap)'}}/>
        <path d="M38 17v8c0 4 44 4 44 0v-8L60 25Z" style={{fill: 'var(--ul-cap2)'}}/>
        <path d="M60 8L96 10v10" fill="none" stroke="var(--ul-cap-mark)" strokeWidth="1.6" strokeLinecap="round"/>
      </g>
      <g className="ul-ring"><path d="M5 78A55 14 0 0 0 115 78" fill="none" stroke={`url(#${rg})`} strokeWidth="3.5" strokeLinecap="round"/></g>
      <path className="ul-sp" d="M112 -6l2.6 6.4 6.4 2.6-6.4 2.6-2.6 6.4-2.6-6.4-6.4-2.6 6.4-2.6z" fill="var(--ul-spark)"/>
    </g></svg>
    <div className="ul-word">
      {LETTERS.map(({w, d}, i) => <svg key={i} className="ul-l" style={{'--i': i, width: `${w * .021}em`}} viewBox={`0 0 ${w} 100`}>
        <path d={d} fill="none" stroke={`url(#${lg})`} strokeWidth="24" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>)}
    </div>
  </div>;
}
