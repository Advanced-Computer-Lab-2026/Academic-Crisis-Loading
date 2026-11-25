import {useCallback, useEffect, useState} from 'react';
import LoginHero from './LoginHero.jsx';
import './login-page.css';

// The opening plays once per page load, and never when motion is reduced.
let played = false;
// Someone who was signed in has no need of it: signing out leads straight to the form.
export const skipOpening = () => { played = true; };
const shouldPlay = () => !played && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* intro: the hero fills the page and plays through its pictures
   enter: the form panel comes in from the right while the hero settles into its place on the left
   done:  the sign-in page */
export default function LoginStage({children}) {
  const [hasIntro] = useState(shouldPlay);
  const [stage, setStage] = useState(hasIntro ? 'intro' : 'done');
  const enter = useCallback(() => setStage(current => current === 'intro' ? 'enter' : current), []);

  // A click or a key press goes straight to the form.
  useEffect(() => {
    if (stage !== 'intro') return undefined;
    window.addEventListener('pointerdown', enter);
    window.addEventListener('keydown', enter);
    return () => { window.removeEventListener('pointerdown', enter); window.removeEventListener('keydown', enter); };
  }, [stage, enter]);
  useEffect(() => { if (stage === 'done') played = true; }, [stage]);

  return <div className={`lgn is-${stage}${hasIntro ? ' has-intro' : ''}`} onAnimationEnd={event => { if (event.animationName === 'lgn-arrive') setStage('done'); }}>
    {stage !== 'done' && <LoginHero key="opening" intro onFinish={enter} />}
    {stage !== 'intro' && <LoginHero key="page" />}
    {children}
  </div>;
}
