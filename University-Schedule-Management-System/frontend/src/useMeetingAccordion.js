import {useEffect} from 'react';

const MEETING = '.offering-draft-meeting';

// Meetings start minimised. Clicking a meeting header opens it and closes the others.
export default function useMeetingAccordion(bodyRef) {
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const meetings = () => [...body.querySelectorAll(MEETING)];
    let known = new Set(meetings());
    let lastClick = 0;

    function summarise(meeting) {
      const values = [...meeting.querySelectorAll('select, input:not([type="hidden"], [type="checkbox"], [type="radio"])')]
        .map(field => field.tagName === 'SELECT' ? (field.value ? field.selectedOptions[0]?.text : '') : field.value)
        .filter(Boolean);
      meeting.querySelector(':scope > header')?.setAttribute('data-summary', values.join(' · ') || 'Not filled in yet');
    }

    function sync() {
      meetings().forEach(meeting => {
        summarise(meeting);
        const title = meeting.querySelector(':scope > header h4');
        title?.setAttribute('role', 'button');
        title?.setAttribute('tabindex', '0');
        title?.setAttribute('aria-expanded', String(meeting.hasAttribute('data-open')));
      });
    }

    function open(target) {
      meetings().forEach(meeting => meeting.toggleAttribute('data-open', meeting === target));
      sync();
    }

    function click(event) {
      lastClick = Date.now();
      const header = event.target.closest(`${MEETING} > header`);
      if (!header || event.target.closest('button, a, input, select')) return;
      const meeting = header.parentElement;
      open(meeting.hasAttribute('data-open') ? null : meeting);
    }

    function keydown(event) {
      if (!['Enter', ' '].includes(event.key) || !event.target.matches(`${MEETING} > header h4`)) return;
      event.preventDefault();
      event.target.click();
    }

    // A required field inside a minimised meeting must be visible so its error can be seen.
    let openedForError = false;
    function invalid(event) {
      const meeting = event.target.closest(MEETING);
      if (!meeting || openedForError) return;
      openedForError = true;
      open(meeting);
      setTimeout(() => { openedForError = false; });
    }

    function submit() {
      setTimeout(() => {
        const field = body.querySelector(`${MEETING} :is(input, select, textarea):invalid`);
        if (field) open(field.closest(MEETING));
      });
    }

    // A meeting the user has just added opens straight away.
    const observer = new MutationObserver(() => {
      const added = meetings().filter(meeting => !known.has(meeting));
      known = new Set(meetings());
      if (added.length === 1 && Date.now() - lastClick < 1000) open(added[0]);
      else sync();
    });

    sync();
    observer.observe(body, {childList: true, subtree: true});
    const listeners = [['click', click], ['keydown', keydown], ['invalid', invalid], ['submit', submit], ['input', sync], ['change', sync]];
    listeners.forEach(([type, handler]) => body.addEventListener(type, handler, true));
    return () => {
      observer.disconnect();
      listeners.forEach(([type, handler]) => body.removeEventListener(type, handler, true));
    };
  }, [bodyRef]);
}
