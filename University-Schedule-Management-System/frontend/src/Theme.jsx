import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './theme-auto.css'; // generated: tokens for every page's hard-coded colours
import './theme.css';
import './theme-enhance.css';
import './profile-page.css';

/* =====================================================================
   GUC University Schedule Management – theme runtime
   - light / dark / system mode (saved per browser, applied before first paint)
   - <ThemeToggle/> segmented control (auto-mounted in the header)
   - <StatusChip/> + statusCategory(): the status library from the theme
   - auto-tags existing pills/chips so every status gets the right colour + dot
   ===================================================================== */

const KEY = 'guc-theme-mode';           // 'light' | 'dark' | 'system'
const MODES = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']];

const read = () => { try { return localStorage.getItem(KEY) || 'system'; } catch { return 'system'; } };
const save = (m) => { try { localStorage.setItem(KEY, m); } catch { /* storage may be blocked */ } };

export function applyTheme(mode = read()) {
  const root = document.documentElement;
  if (mode === 'light' || mode === 'dark') root.setAttribute('data-theme', mode);
  else root.removeAttribute('data-theme');              // follow prefers-color-scheme
  root.dataset.themeMode = mode;
}
applyTheme();                                            // run on import = no flash

export function useThemeMode() {
  const [mode, setMode] = useState(read);
  useEffect(() => { applyTheme(mode); save(mode); }, [mode]);
  return [mode, setMode];
}

export function ThemeToggle({ className = '' }) {
  const [mode, setMode] = useThemeMode();
  return (
    <div className={`theme-toggle ${className}`} role="group" aria-label="Colour theme">
      {MODES.map(([value, label]) => (
        <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>{label}</button>
      ))}
    </div>
  );
}

/* ---------------- status library (n=neutral p=teal s=blue a=yellow g=green r=red) ---------------- */
const GROUPS = {
  n: 'Not Started|Draft|Private Draft|Swap Withdrawn|Withdrawn|Swap Expired|Cancelled|Unpublished|Inactive',
  p: 'Ready for Student Review|Schedule Assigned|Submitted|Published',
  s: 'Swap Request Open|Ready to Process|Refunded',
  a: 'Change Request Pending|Pending Approval|Pending|Awaiting Payment Choice|Deferred to Next Installment|Reopened|Probation|Unread',
  g: 'Processed|Swap Completed|Approved|Accepted|Paid|Active|Good Standing|Read',
  r: 'Rejected|Failed',
};
const LABELS = {};
Object.entries(GROUPS).forEach(([k, v]) => v.split('|').forEach((x) => { LABELS[x.toLowerCase()] = k; }));
const OUTLINED = new Set(['reopened', 'swap expired']);

export const statusCategory = (text) => LABELS[String(text || '').trim().toLowerCase()] || null;

export function StatusChip({ status, category, children }) {
  const key = category || statusCategory(status) || 'n';
  const outlined = OUTLINED.has(String(status).trim().toLowerCase());
  return <span className="chip" data-status={key} data-status-fixed="" {...(outlined ? { 'data-outlined': '' } : {})}>{children ?? status}</span>;
}

/* Tag existing status elements by their text so no page has to change. */
const STATUS_SELECTOR = '.pill,.status-chip,.status-pill,.chip:not(button),.assignment-indicator';
function tagStatuses(scope = document) {
  scope.querySelectorAll(STATUS_SELECTOR).forEach((el) => {
    if (el.children.length || el.hasAttribute('data-status-fixed')) return;   // plain-text chips only
    const cat = statusCategory(el.textContent);
    if (cat) {
      if (el.dataset.status !== cat) el.dataset.status = cat;
      if (OUTLINED.has(el.textContent.trim().toLowerCase())) el.setAttribute('data-outlined', '');
    } else if (el.dataset.status) {
      delete el.dataset.status; el.removeAttribute('data-outlined');
    }
  });
}

/* Mount the toggle in the header (or float it on the login screen). */
let toggleHost = null;
function mountToggle() {
  const area = document.querySelector('.top-header .account-area');
  const floating = !area;
  if (toggleHost && toggleHost.isConnected && toggleHost.dataset.floating === String(floating)) return;
  if (toggleHost) toggleHost.remove();
  toggleHost = document.createElement('div');
  toggleHost.dataset.floating = String(floating);
  toggleHost.style.display = 'contents';
  if (area) area.prepend(toggleHost); else document.body.appendChild(toggleHost);
  createRoot(toggleHost).render(<ThemeToggle className={floating ? 'theme-toggle-floating' : ''} />);
}

let queued = false;
function tick() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; tagStatuses(); mountToggle(); });
}

if (typeof window !== 'undefined') {
  const start = () => {
    new MutationObserver(tick).observe(document.body, { childList: true, subtree: true, characterData: true });
    tick();
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
}

export default ThemeToggle;
