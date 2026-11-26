import {useState} from 'react';
import UnifyLogo from './UnifyLogo.jsx';

const icon = {width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true};
const CalendarIcon = () => <svg {...icon}><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10.5h17M8 14.5h3M13 17h3"/></svg>;
const CapIcon = () => <svg {...icon}><path d="m2.5 9.5 9.5-5 9.5 5-9.5 5-9.5-5Z"/><path d="M6.5 11.8V16c1.6 1.6 3.4 2.4 5.5 2.4s3.900-.8 5.500-2.400v-4.200M21.500 9.500V15"/></svg>;
const SwapIcon = () => <svg {...icon}><path d="M4 8.500h15M15.500 5 19 8.500 15.500 12M20 15.500H5M8.500 12 5 15.500 8.500 19"/></svg>;
const CheckIcon = () => <svg {...icon} strokeWidth="2.6"><path d="m6 12.500 4 4 8-9"/></svg>;
const Lines = () => <><i/><i/></>;

// Decorative weekly grid: the sessions drop into place, then one of them moves to a free slot.
const SESSIONS = [
  ['lecture', 1, 1], ['tutorial', 2, 1], ['lecture', 5, 1], ['lab', 1, 2], ['lecture', 3, 2], ['tutorial', 5, 2],
  ['tutorial', 2, 3], ['lecture', 1, 4], ['lab', 3, 4], ['lecture', 5, 4],
];
function WeekScene() {
  return <div className="lgs-week">
    {[1, 2, 3, 4, 5].map(day => <span className="lgs-day" key={day} style={{gridColumn: day}}/>)}
    {Array.from({length: 20}, (_, index) => <span className="lgs-cell" key={index} style={{gridColumn: index % 5 + 1, gridRow: Math.floor(index / 5) + 2}}/>)}
    {SESSIONS.map(([type, column, row], index) => <span className="lgs-session" data-type={type} key={index} style={{gridColumn: column, gridRow: row + 1, '--i': index}}><Lines/></span>)}
    <span className="lgs-ghost" style={{gridColumn: 3, gridRow: 2}}/>
    <span className="lgs-mover" style={{gridColumn: 3, gridRow: 2}}><span className="lgs-session" data-type="lab" style={{'--i': 10}}><Lines/></span></span>
  </div>;
}

// Semesters add up, step by step, to graduation.
function PlanScene() {
  return <div className="lgs-plan">
    {[1, 2, 3, 4].map(step => <div className="lgs-step" key={step}>
      {step === 4 ? <span className="lgs-cap"><CapIcon/></span> : <span className="lgs-check" style={{'--i': step * 3}}><CheckIcon/></span>}
      {Array.from({length: step}, (_, index) => <span className="lgs-session" data-type={['lecture', 'tutorial', 'lab', 'lecture'][(index + step) % 4]} key={index} style={{'--i': step * 2 + (step - index)}}><Lines/></span>)}
    </div>)}
  </div>;
}

// Two sessions trade places, then the payment is confirmed.
function SwapScene() {
  return <div className="lgs-swap">
    <div className="lgs-trade">
      <span className="lgs-card is-left" data-type="lecture"><Lines/><i/></span>
      <span className="lgs-turn"><SwapIcon/></span>
      <span className="lgs-card is-right" data-type="tutorial"><Lines/><i/></span>
    </div>
    <div className="lgs-pay"><span className="lgs-chip"/><span className="lgs-pay-lines"><Lines/></span><span className="lgs-check" style={{'--i': 20}}><CheckIcon/></span></div>
  </div>;
}

const POINTS = [
  {text: 'Weekly timetable and schedule changes', Icon: CalendarIcon, Scene: WeekScene},
  {text: 'Advising, graduation plans and requests', Icon: CapIcon, Scene: PlanScene},
  {text: 'Course registration, swaps and payments', Icon: SwapIcon, Scene: SwapScene},
];
const TAGLINE = ['Your', 'Academic', 'Life', 'Unified'];
const HEADLINE = 'Manage your schedule, advising and registration'.split(' ');

export default function LoginHero({intro = false, onFinish}) {
  const [scene, setScene] = useState(0);
  const [tilt, setTilt] = useState({x: 0, y: 0});
  const {Scene} = POINTS[scene];
  const next = () => { if (intro && scene === POINTS.length - 1) onFinish(); else setScene((scene + 1) % POINTS.length); };
  const follow = event => {
    if (event.pointerType !== 'mouse') return;
    const box = event.currentTarget.getBoundingClientRect();
    setTilt({x: (event.clientX - box.left) / box.width - .5, y: (event.clientY - box.top) / box.height - .5});
  };

  return <aside className={`lgn-hero${intro ? ' is-intro' : ''}`} aria-hidden={intro || undefined} onPointerMove={follow} onPointerLeave={() => setTilt({x: 0, y: 0})} style={{'--tx': tilt.x, '--ty': tilt.y}}>
    <div className="lgn-sky" aria-hidden="true"><i/><i/><i/></div>
    <div className="lgn-brand">
      <div className="logo lgn-logo"><UnifyLogo variant="hero"/></div>
      <p className="lgn-tagline">
        {TAGLINE.map((word, index) => <span key={word} className={`tw${word === 'Unified' ? ' is-hl' : ''}`} style={{'--i': index}}>{word}{index === 2 ? ',' : ''}</span>)}
      </p>
      <small className="lgn-system">University Schedule Management System</small>
    </div>
    <div className="lgn-intro">
      <h2>
        {HEADLINE.map((word, index) => <span key={word}><span className="lgn-word"><span style={{'--i': index}}>{word}</span></span> </span>)}
        <span className="lgn-mark"><span className="lgn-word"><span style={{'--i': HEADLINE.length}}>in one place.</span></span><svg viewBox="0 0 220 14" preserveAspectRatio="none" aria-hidden="true"><path d="M3 10C52 3 128 2 217 7" pathLength="1"/></svg></span>
      </h2>
    </div>
    <div className="lgn-show">
      {/* Each highlighted line shows its own picture; the picture changes by itself and waits while the list is hovered. */}
      <ul className="lgn-points">
        {POINTS.map(({text, Icon}, index) => <li key={text} style={{'--i': index}}>
          <button type="button" className="lgn-point" aria-pressed={index === scene} tabIndex={intro ? -1 : undefined} onClick={() => setScene(index)}>
            <span className="lgn-point-icon"><Icon/></span><span>{text}</span>
            {index === scene && <span className="lgn-point-time" key={scene} aria-hidden="true" onAnimationEnd={next}/>}
          </button>
        </li>)}
      </ul>
      <div className="lgn-board" aria-hidden="true"><div className="lgn-scene" key={scene}><Scene/></div></div>
    </div>
  </aside>;
}
