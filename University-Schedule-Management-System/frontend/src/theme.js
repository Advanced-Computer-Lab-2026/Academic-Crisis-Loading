// Theme controls remember the light/dark mode and interface accent between visits.
const KEY = 'theme';
const ACCENT_KEY = 'themeAccent';
const ACCENTS = [
  { id: 'violet', label: 'Violet', color: '#6744C2' },
  { id: 'blue', label: 'Blue', color: '#2861C5' },
  { id: 'teal', label: 'Teal', color: '#087E78' },
  { id: 'rose', label: 'Rose', color: '#BE456A' },
];
const root = document.documentElement;
const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

// Artistic theme transition: new theme blooms out from the clicked control while the old one shrinks and blurs away.
const vtStyle = document.createElement('style');
vtStyle.textContent = '::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal}::view-transition-old(root){z-index:1}::view-transition-new(root){z-index:2}';
document.head.appendChild(vtStyle);

function transition(origin, update) {
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return update();
  const r = origin.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const t = document.startViewTransition(update);
  t.ready.then(() => {
    const base = { duration: 800, easing: 'cubic-bezier(.65,0,.25,1)' };
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { ...base, pseudoElement: '::view-transition-new(root)' }
    );
    root.animate(
      { transform: ['scale(1)', 'scale(.94)'], filter: ['blur(0px)', 'blur(6px)'], opacity: [1, .6] },
      { ...base, fill: 'forwards', pseudoElement: '::view-transition-old(root)' }
    );
  });
}

const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

const saved = () => { try { const v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch { return null; } };
const current = () => (root.dataset.theme === 'dark' ? 'dark' : 'light');

const button = document.createElement('button');
button.type = 'button';
button.className = 'theme-toggle';

const controls = document.createElement('div');
controls.className = 'theme-controls';
const colorPicker = document.createElement('div');
colorPicker.className = 'theme-color-picker';
const colorButton = document.createElement('button');
colorButton.type = 'button';
colorButton.className = 'theme-color-toggle';
colorButton.setAttribute('aria-label', 'Change interface color');
colorButton.setAttribute('aria-expanded', 'false');
const colorIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
colorIcon.setAttribute('viewBox', '0 0 24 24');
colorIcon.setAttribute('aria-hidden', 'true');
colorIcon.innerHTML = '<path d="M12 3a9 9 0 1 0 0 18h1.2a2 2 0 0 0 1.4-3.4 1.8 1.8 0 0 1 1.3-3.1H18a3 3 0 0 0 3-3c0-4.7-4-8.5-9-8.5Z"/><circle cx="7.5" cy="11" r=".8"/><circle cx="10" cy="7.5" r=".8"/><circle cx="14" cy="7.5" r=".8"/><circle cx="17" cy="10" r=".8"/>';
colorButton.appendChild(colorIcon);
const colorMenu = document.createElement('div');
colorMenu.className = 'theme-color-menu';
colorMenu.id = 'theme-color-menu';
colorMenu.setAttribute('role', 'group');
colorMenu.setAttribute('aria-label', 'Choose an interface color');
colorMenu.hidden = true;
const colorMenuTitle = document.createElement('strong');
colorMenuTitle.className = 'theme-color-menu-title';
colorMenuTitle.textContent = 'Interface color';
colorMenu.appendChild(colorMenuTitle);
const accentButtons = new Map();
for (const accent of ACCENTS) {
  const option = document.createElement('button');
  option.type = 'button';
  option.className = 'theme-color-option';
  option.setAttribute('aria-pressed', 'false');
  const swatch = document.createElement('span');
  swatch.className = 'theme-color-swatch';
  swatch.style.backgroundColor = accent.color;
  const label = document.createElement('span');
  label.textContent = accent.label;
  option.append(swatch, label);
  option.addEventListener('click', () => {
    try { localStorage.setItem(ACCENT_KEY, accent.id); } catch { /* storage unavailable */ }
    transition(option, () => applyAccent(accent.id));
  });
  accentButtons.set(accent.id, option);
  colorMenu.appendChild(option);
}
colorPicker.append(colorButton, colorMenu);
controls.append(button, colorPicker);

function render() {
  const dark = current() === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  button.innerHTML = dark ? SUN : MOON;
  button.title = label;
  button.setAttribute('aria-label', label);
}
function apply(theme) { root.dataset.theme = theme; render(); }
function applyAccent(accent) {
  root.dataset.accent = accent;
  for (const [id, option] of accentButtons) option.setAttribute('aria-pressed', String(id === accent));
  const selected = ACCENTS.find(item => item.id === accent);
  colorButton.title = `Interface color: ${selected.label}`;
}

colorButton.setAttribute('aria-controls', colorMenu.id);
colorButton.addEventListener('click', () => {
  colorMenu.hidden = !colorMenu.hidden;
  colorButton.setAttribute('aria-expanded', String(!colorMenu.hidden));
});
document.addEventListener('pointerdown', event => {
  if (!colorPicker.contains(event.target)) {
    colorMenu.hidden = true;
    colorButton.setAttribute('aria-expanded', 'false');
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !colorMenu.hidden) {
    colorMenu.hidden = true;
    colorButton.setAttribute('aria-expanded', 'false');
    colorButton.focus();
  }
});

button.addEventListener('click', () => {
  const next = current() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, next); } catch { /* storage unavailable */ }
  transition(button, () => apply(next));
});
if (media) media.addEventListener('change', (e) => { if (!saved()) apply(e.matches ? 'dark' : 'light'); });
window.addEventListener('storage', (e) => {
  if (e.key === KEY && (e.newValue === 'dark' || e.newValue === 'light')) apply(e.newValue);
  if (e.key === ACCENT_KEY && ACCENTS.some(accent => accent.id === e.newValue)) applyAccent(e.newValue);
});

apply(saved() || (media && media.matches ? 'dark' : 'light'));
const savedAccent = (() => {
  try {
    const accent = localStorage.getItem(ACCENT_KEY);
    return ACCENTS.some(item => item.id === accent) ? accent : 'violet';
  } catch {
    return 'violet';
  }
})();
applyAccent(savedAccent);

// Put the button in the header's account area; fall back to a floating button (login page).
function mount() {
  const host = document.querySelector('.account-area');
  if (host) {
    if (controls.parentElement !== host) { controls.classList.remove('theme-controls--floating'); host.prepend(controls); }
  } else if (controls.parentElement !== document.body) {
    controls.classList.add('theme-controls--floating');
    document.body.appendChild(controls);
  }
}
let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; mount(); });
}).observe(document.body, { childList: true, subtree: true });
mount();