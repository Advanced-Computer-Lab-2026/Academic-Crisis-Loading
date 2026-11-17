// Light / dark switch. Sets <html data-theme="light|dark"> (palette lives in theme.css),
// remembers the choice, and shows a sun / moon button in the header (floating on the login page).
const KEY = 'theme';
const root = document.documentElement;
const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

const saved = () => { try { const v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch { return null; } };
const current = () => (root.dataset.theme === 'dark' ? 'dark' : 'light');

const button = document.createElement('button');
button.type = 'button';
button.className = 'theme-toggle';

function render() {
  const dark = current() === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  button.innerHTML = dark ? SUN : MOON;
  button.title = label;
  button.setAttribute('aria-label', label);
}
function apply(theme) { root.dataset.theme = theme; render(); }

button.addEventListener('click', () => {
  const next = current() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, next); } catch { /* storage unavailable */ }
  apply(next);
});
if (media) media.addEventListener('change', (e) => { if (!saved()) apply(e.matches ? 'dark' : 'light'); });
window.addEventListener('storage', (e) => { if (e.key === KEY && (e.newValue === 'dark' || e.newValue === 'light')) apply(e.newValue); });

apply(saved() || (media && media.matches ? 'dark' : 'light'));

// Put the button in the header's account area; fall back to a floating button (login page).
function mount() {
  const host = document.querySelector('.account-area');
  if (host) {
    if (button.parentElement !== host) { button.classList.remove('theme-toggle--floating'); host.prepend(button); }
  } else if (button.parentElement !== document.body) {
    button.classList.add('theme-toggle--floating');
    document.body.appendChild(button);
  }
}
let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; mount(); });
}).observe(document.body, { childList: true, subtree: true });
mount();
