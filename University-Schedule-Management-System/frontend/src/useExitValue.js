import { useEffect, useState } from 'react';

/*
 * Keeps the last value on screen for a moment after it is cleared, so a details
 * panel can fade/slide out instead of vanishing. Returns [valueToShow, closing].
 */
export default function useExitValue(value, ms = 320) {
  const [kept, setKept] = useState(value || null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (value) { setKept(value); setClosing(false); return undefined; }
    setClosing(true);
    const timer = setTimeout(() => { setKept(null); setClosing(false); }, ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return [value || kept, Boolean(!value && kept && closing)];
}
