/* Attribute-driven modal transitions. Import once or load as a deferred script. */
(() => {
  if (window.__attributeZoomWindowsInstalled) return;
  window.__attributeZoomWindowsInstalled = true;

  let current = null;
  let transitioning = false;
  let nextLabelId = 0;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const easing = 'cubic-bezier(0.32, 0.72, 0, 1)';
  const focusable = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

  function usableOrigin(opener) {
    if (!opener?.isConnected) return null;
    const rect = opener.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return null;
    return {rect, radius: parseFloat(getComputedStyle(opener).borderTopLeftRadius) || 0};
  }

  function fromOrigin(panel, origin) {
    const target = panel.getBoundingClientRect();
    if (!origin || !target.width || !target.height) return { transform: 'scale(.92)', opacity: 0 };
    const sx = origin.rect.width / target.width;
    const sy = origin.rect.height / target.height;
    const dx = origin.rect.left + origin.rect.width / 2 - (target.left + target.width / 2);
    const dy = origin.rect.top + origin.rect.height / 2 - (target.top + target.height / 2);
    return {transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 1,
      borderRadius: `${origin.radius / sx}px / ${origin.radius / sy}px`};
  }

  function animation(element, frames, options, effects) {
    if (typeof element.animate !== 'function') return Promise.resolve();
    const effect = element.animate(frames, options);
    effects.push(effect);
    return effect.finished.catch(() => {});
  }

  function visibleControls(panel) {
    return [...panel.querySelectorAll(focusable)].filter(element => element.getClientRects().length && !element.closest('[inert]'));
  }

  async function openWindow(opener, panel) {
    if (transitioning || current) return;
    transitioning = true;
    const origin = usableOrigin(opener);
    const placeholder = document.createComment('zoom-window');
    panel.before(placeholder);
    const layer = document.createElement('div');
    layer.className = 'zoom-window-layer';
    const backdrop = document.createElement('div');
    backdrop.className = 'zoom-window-backdrop';
    layer.append(backdrop);
    document.body.append(layer);
    const inertStates = [...document.body.children].filter(element => element !== layer && element !== panel).map(element => [element, element.inert]);
    inertStates.forEach(([element]) => { element.inert = true; });
    const bodyOverflow = document.body.style.overflow;
    const htmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const originalDisplay = panel.style.display;
    if (originalDisplay === 'none') panel.style.display = '';
    panel.hidden = false;
    panel.classList.add('zoom-window--active');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    if (!panel.hasAttribute('aria-label') && !panel.hasAttribute('aria-labelledby')) {
      const heading = panel.querySelector('h1, h2, h3, h4, h5, h6');
      if (heading) { if (!heading.id) heading.id = `zoom-window-label-${++nextLabelId}`; panel.setAttribute('aria-labelledby', heading.id); }
      else panel.setAttribute('aria-label', 'Dialog');
    }
    const oldTabindex = panel.getAttribute('tabindex');
    const panelInert = panel.inert;
    panel.inert = false;
    panel.setAttribute('tabindex', '-1');
    layer.append(panel);
    current = {panel, opener, placeholder, layer, backdrop, inertStates, bodyOverflow, htmlOverflow, originalDisplay, oldTabindex, panelInert};
    backdrop.addEventListener('click', closeWindow);
    const end = {transform: 'none', opacity: 1, borderRadius: getComputedStyle(panel).borderRadius};
    const duration = motion.matches ? 120 : 400;
    const start = motion.matches ? {opacity: 0} : fromOrigin(panel, origin);
    const children = [...panel.children];
    const effects = [];
    const animations = [animation(backdrop, [{opacity: 0}, {opacity: 1}], {duration, easing, fill: 'both'}, effects),
      animation(panel, [start, motion.matches ? {opacity: 1} : end], {duration, easing, fill: 'both'}, effects)];
    children.forEach(child => animations.push(animation(child, [{opacity: 0}, {opacity: 1}], {duration: motion.matches ? 120 : 180, delay: motion.matches ? 0 : 180, easing, fill: 'both'}, effects)));
    (panel.querySelector('[autofocus]') || visibleControls(panel)[0] || panel).focus({preventScroll: true});
    await Promise.all(animations);
    effects.forEach(effect => effect.cancel());
    if (current?.panel === panel) transitioning = false;
  }

  async function closeWindow() {
    if (!current || transitioning) return;
    transitioning = true;
    const state = current;
    const {panel, opener, backdrop} = state;
    const duration = motion.matches ? 100 : 340;
    const end = motion.matches ? {opacity: 0} : fromOrigin(panel, usableOrigin(opener));
    const effects = [];
    const animations = [animation(backdrop, [{opacity: 1}, {opacity: 0}], {duration, easing, fill: 'both'}, effects),
      animation(panel, [motion.matches ? {opacity: 1} : {transform: 'none', opacity: 1, borderRadius: getComputedStyle(panel).borderRadius}, end], {duration, easing, fill: 'both'}, effects)];
    [...panel.children].forEach(child => animations.push(animation(child, [{opacity: 1}, {opacity: 0}], {duration: motion.matches ? 100 : 110, easing, fill: 'both'}, effects)));
    await Promise.all(animations);
    panel.hidden = true;
    effects.forEach(effect => effect.cancel());
    panel.classList.remove('zoom-window--active');
    panel.style.display = state.originalDisplay;
    panel.inert = state.panelInert;
    if (state.oldTabindex === null) panel.removeAttribute('tabindex'); else panel.setAttribute('tabindex', state.oldTabindex);
    if (state.placeholder.isConnected) state.placeholder.replaceWith(panel); else document.body.append(panel);
    state.layer.remove();
    state.inertStates.forEach(([element, wasInert]) => { if (element.isConnected) element.inert = wasInert; });
    document.body.style.overflow = state.bodyOverflow;
    document.documentElement.style.overflow = state.htmlOverflow;
    current = null;
    transitioning = false;
    if (opener?.isConnected && typeof opener.focus === 'function') opener.focus({preventScroll: true});
  }

  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const close = event.target.closest('[data-close]');
    if (close && current?.panel.contains(close)) { event.preventDefault(); closeWindow(); return; }
    const opener = event.target.closest('[data-open]');
    if (!opener || opener.disabled || opener.getAttribute('aria-disabled') === 'true') return;
    const id = opener.getAttribute('data-open');
    const panel = [...document.querySelectorAll('[data-window]')].find(element => element.dataset.window === id || element.id === id);
    if (!panel) return;
    event.preventDefault();
    openWindow(opener, panel);
  });

  document.addEventListener('keydown', event => {
    if (!current) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeWindow(); return; }
    if (event.key !== 'Tab') return;
    const controls = visibleControls(current.panel);
    if (!controls.length) { event.preventDefault(); current.panel.focus(); return; }
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || !current.panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !current.panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
  });

  let touch = null;
  document.addEventListener('touchstart', event => {
    if (!current || transitioning || event.touches.length !== 1 || !current.panel.contains(event.target)) return;
    let element = event.target;
    while (element && element !== current.panel) { if (element.scrollTop > 0) return; element = element.parentElement; }
    if (current.panel.scrollTop > 0) return;
    touch = {x: event.touches[0].clientX, y: event.touches[0].clientY};
  }, {passive: true});
  document.addEventListener('touchend', event => {
    if (!touch || !event.changedTouches.length) return;
    const dx = event.changedTouches[0].clientX - touch.x;
    const dy = event.changedTouches[0].clientY - touch.y;
    touch = null;
    if (dy > 80 && dy > Math.abs(dx) * 1.5) closeWindow();
  }, {passive: true});
  document.addEventListener('touchcancel', () => { touch = null; }, {passive: true});
})();
