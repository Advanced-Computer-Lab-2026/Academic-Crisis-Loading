import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import './style.css';
import './typography.css';
import './theme.css';
import './theme-accent.css';
import './searchbar.css';
import './violet-theme.css';
import './zoom-window.css';
import './role-motion.css';
import './scroll-chaining.css';
import './theme.js';
import './zoom-window.js';
import './requiredFields.js';
import './pending-work-dashboard.css';

createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);

// Searchable dropdowns: upgrades every single <select> in the app (type to filter).
(() => {
  const css = document.createElement('style');
  css.textContent = `.ss-native{position:absolute!important;opacity:0!important;pointer-events:none!important;width:1px!important;height:1px!important;min-height:0!important;padding:0!important;border:0!important}
.ss{position:relative;width:100%;min-width:0}
.ss input{width:100%;cursor:pointer;text-overflow:ellipsis;outline:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23758097' stroke-width='1.5'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 24px center}
.ss input:disabled{opacity:.6;cursor:not-allowed}
.ss-list{position:fixed;z-index:9999;overflow:auto;box-sizing:border-box;padding:4px;background:var(--t-card);border:1px solid var(--md-outline-v);border-radius:8px;box-shadow:0 8px 24px rgb(var(--t-shadow) / .14);font-size:0.75rem}
.ss-opt{padding:8px 10px;border-radius:6px;color:var(--md-on-surface);cursor:pointer}
.ss-opt.active{background:var(--md-primary-c);color:var(--md-on-primary-c)}
.ss-opt.sel{font-weight:700}
.ss-opt.dis{color:var(--md-outline);cursor:not-allowed}
.ss-none{padding:8px 10px;color:var(--md-outline)}`;
  document.head.appendChild(css);

  const COPY = ['paddingTop', 'paddingBottom', 'paddingLeft', 'fontSize', 'fontFamily', 'fontWeight', 'lineHeight', 'minHeight', 'color', 'backgroundColor',
    'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderTopLeftRadius'];
  const enhanced = new Map();

  function enhance(select) {
    const cs = getComputedStyle(select);
    const borderColor = cs.borderTopColor;
    const wrap = document.createElement('div');
    wrap.className = 'ss';
    const input = document.createElement('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');
    COPY.forEach((p) => { input.style[p] = cs[p]; });
    input.style.boxSizing = 'border-box';
    input.style.paddingRight = (parseFloat(cs.paddingRight) + 22) + 'px';
    wrap.appendChild(input);
    select.after(wrap);
    select.classList.add('ss-native');
    select.tabIndex = -1;

    let list = null, items = [], active = 0, query = '';
    let wasOpenOnMouseDown = false;

    const label = () => { const o = select.options[select.selectedIndex]; return o && o.value !== '' ? o.text : ''; };
    const sync = () => {
      if (!select.isConnected) return destroy();
      const ph = [...select.options].find((o) => o.value === '');
      input.placeholder = ph ? ph.text : '';
      input.disabled = select.disabled;
      if (document.activeElement !== input) input.value = label();
    };
    const place = () => {
      if (!list) return;
      const r = input.getBoundingClientRect();
      const below = innerHeight - r.bottom - 12, above = r.top - 12;
      const up = below < 180 && above > below;
      list.style.left = r.left + 'px';
      list.style.width = r.width + 'px';
      list.style.maxHeight = Math.min(260, up ? above : below) + 'px';
      list.style.top = up ? '' : r.bottom + 4 + 'px';
      list.style.bottom = up ? innerHeight - r.top + 4 + 'px' : '';
    };
    const render = () => {
      items = [...select.options].filter((o) => !query || (o.value !== '' && o.text.toLowerCase().includes(query)));
      if (active >= items.length) active = Math.max(0, items.length - 1);
      list.innerHTML = '';
      if (!items.length) { const d = document.createElement('div'); d.className = 'ss-none'; d.textContent = 'No matches'; list.appendChild(d); }
      items.forEach((o, i) => {
        const d = document.createElement('div');
        d.className = 'ss-opt' + (i === active ? ' active' : '') + (o.selected ? ' sel' : '') + (o.disabled ? ' dis' : '');
        d.textContent = o.text;
        d.onmousedown = (e) => { e.preventDefault(); pick(o); };
        d.onmousemove = () => { if (active !== i) { active = i; render(); } };
        list.appendChild(d);
      });
      const a = list.querySelector('.active');
      if (a) a.scrollIntoView({ block: 'nearest' });
      place();
    };
    const open = () => {
      if (list || input.disabled) return;
      query = '';
      list = document.createElement('div');
      list.className = 'ss-list';
      input.setAttribute('aria-expanded', 'true');
      (select.closest('dialog[open]') || document.body).appendChild(list);
      active = Math.max(0, [...select.options].findIndex((o) => o.selected));
      render();
    };
    const close = () => {
      if (list) { list.remove(); list = null; }
      input.setAttribute('aria-expanded', 'false');
      input.value = label();
    };
    const pick = (o) => {
      if (o.disabled) return;
      select.value = o.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      close();
    };
    function destroy() { close(); wrap.remove(); enhanced.delete(select); }

    input.addEventListener('focus', () => { input.style.borderColor = 'var(--md-primary)'; input.style.boxShadow = '0 0 0 3px color-mix(in srgb, var(--md-primary) 20%, transparent)'; open(); input.select(); });
    input.addEventListener('blur', () => { input.style.borderColor = borderColor; input.style.boxShadow = ''; close(); });
    // Capture before focus opens the list, so the first click keeps it open.
    input.addEventListener('mousedown', () => { wasOpenOnMouseDown = Boolean(list); });
    input.addEventListener('click', () => {
      if (wasOpenOnMouseDown) close();
      else open();
      wasOpenOnMouseDown = false;
    });
    input.addEventListener('input', () => { open(); query = input.value.trim().toLowerCase(); active = 0; render(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); open();
        if (items.length) { active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; render(); }
      } else if (e.key === 'Enter' && list) {
        e.preventDefault(); if (items[active]) pick(items[active]);
      } else if (e.key === 'Escape' && list) {
        e.preventDefault(); close();
      }
    });
    select.addEventListener('focus', () => input.focus());
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    enhanced.set(select, sync);
    sync();
  }

  const scan = () => {
    document.querySelectorAll('select:not([multiple]):not(.ss-native):not([data-native-select]):not(.sb-filters select)').forEach(enhance);
    enhanced.forEach((sync) => sync());
  };
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; scan(); });
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  setInterval(scan, 400);
  scan();
})();
