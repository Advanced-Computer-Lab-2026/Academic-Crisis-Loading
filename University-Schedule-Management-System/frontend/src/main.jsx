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
.ss-list{position:fixed;z-index:9999;overflow:auto;overscroll-behavior:contain;box-sizing:border-box;padding:6px;display:grid;gap:2px;align-content:start;background:var(--t-card);border:1px solid var(--md-outline-v);border-radius:12px;box-shadow:0 12px 32px rgb(var(--t-shadow) / .18),0 2px 6px rgb(var(--t-shadow) / .08);font-size:.8125rem;transform-origin:top center;animation:ss-in .14s ease-out}
@keyframes ss-in{from{opacity:0;transform:translateY(-6px) scaleY(.97)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.ss-list{animation:none}}
.ss-opt{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:36px;box-sizing:border-box;padding:8px 12px;border-radius:8px;color:var(--md-on-surface);cursor:pointer;transition:background-color .1s,color .1s}
.ss-opt>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ss-opt.active{background:var(--md-primary-c);color:var(--md-on-primary-c)}
.ss-opt.sel{font-weight:600;color:var(--md-primary)}
.ss-opt.sel.active{color:var(--md-on-primary-c)}
.ss-opt.sel::after{content:"";flex:none;width:14px;height:14px;background:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 14'%3E%3Cpath d='M2.5 7.5 5.5 10.5 11.5 3.5' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 14'%3E%3Cpath d='M2.5 7.5 5.5 10.5 11.5 3.5' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/contain no-repeat}
.ss-opt.dis{color:var(--md-outline);cursor:not-allowed}
.ss-none{padding:10px 12px;color:var(--md-outline)}
:root .ss.ss-open input{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 5l4-4 4 4' fill='none' stroke='%234D4866' stroke-width='1.5'/%3E%3C/svg%3E")}
:root[data-theme="dark"] .ss.ss-open input{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 5l4-4 4 4' fill='none' stroke='%23BDB8D6' stroke-width='1.5'/%3E%3C/svg%3E")}`;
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
    // The list always opens downward. When there is not enough room below the field,
    // the nearest scrollable area is scrolled so the list fits instead of flipping it up.
    const MAX_H = 280, MIN_H = 140;
    const scrollParent = () => {
      for (let el = wrap.parentElement; el && el !== document.body; el = el.parentElement) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return el;
      }
      return document.scrollingElement || document.documentElement;
    };
    const makeRoom = () => {
      if (!list) return;
      const r = input.getBoundingClientRect();
      const needed = Math.min(MAX_H, list.scrollHeight) + 16;
      const missing = needed - (innerHeight - r.bottom);
      // never scroll the field itself out of view at the top
      if (missing > 0) scrollParent().scrollBy({ top: Math.min(missing, Math.max(0, r.top - 72)) });
    };
    const place = () => {
      if (!list) return;
      const r = input.getBoundingClientRect();
      const below = innerHeight - r.bottom - 12;
      // As wide as its options need (long course names stay readable in narrow fields), at least as wide
      // as the field, at most 440px and never past the screen edge.
      list.style.width = 'max-content';
      list.style.minWidth = Math.max(r.width, 160) + 'px';
      list.style.maxWidth = Math.max(Math.min(440, innerWidth - 24), Math.max(r.width, 160)) + 'px';
      const width = list.offsetWidth || r.width;
      list.style.left = Math.max(12, Math.min(r.left, innerWidth - 12 - width)) + 'px';
      list.style.top = r.bottom + 6 + 'px';
      list.style.bottom = '';
      list.style.maxHeight = Math.max(MIN_H, Math.min(MAX_H, below)) + 'px';
    };
    const render = () => {
      items = [...select.options].filter((o) => !query || (o.value !== '' && o.text.toLowerCase().includes(query)));
      if (active >= items.length) active = Math.max(0, items.length - 1);
      list.innerHTML = '';
      if (!items.length) { const d = document.createElement('div'); d.className = 'ss-none'; d.textContent = 'No matches'; list.appendChild(d); }
      items.forEach((o, i) => {
        const d = document.createElement('div');
        d.className = 'ss-opt' + (i === active ? ' active' : '') + (o.selected ? ' sel' : '') + (o.disabled ? ' dis' : '');
        d.setAttribute('role', 'option');
        d.setAttribute('aria-selected', String(o.selected));
        const t = document.createElement('span');
        t.textContent = o.text;
        d.title = o.text;
        d.appendChild(t);
        d.onmousedown = (e) => { e.preventDefault(); pick(o); };
        d.onmousemove = () => { if (active !== i) { active = i; render(); } };
        list.appendChild(d);
      });
      place();
      const a = list.querySelector('.active');
      if (a) {
        if (a.offsetTop < list.scrollTop) list.scrollTop = a.offsetTop - 6;
        else if (a.offsetTop + a.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = a.offsetTop + a.offsetHeight - list.clientHeight + 6;
      }
    };
    const open = () => {
      if (list || input.disabled) return;
      query = '';
      list = document.createElement('div');
      list.className = 'ss-list';
      list.setAttribute('role', 'listbox');
      input.setAttribute('aria-expanded', 'true');
      wrap.classList.add('ss-open');
      (select.closest('dialog[open]') || document.body).appendChild(list);
      active = Math.max(0, [...select.options].findIndex((o) => o.selected));
      render();
      makeRoom();
      place();
    };
    const close = () => {
      if (list) { list.remove(); list = null; }
      wrap.classList.remove('ss-open');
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
    // Every single-choice <select> gets the custom list (native popups can open upward and
    // cannot be styled). Add data-keep-native to a <select> to leave it as the browser's own.
    document.querySelectorAll('select:not([multiple]):not([size]):not(.ss-native):not([data-keep-native])').forEach(enhance);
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
