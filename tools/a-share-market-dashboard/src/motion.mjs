// State changes commit synchronously; animation never owns application state.
const runningMotion = new WeakMap();
const activeMotion = new Set();
const visibilityMotion = new WeakMap();
const motionReturnFocus = new WeakMap();
const motionQueues = new WeakMap();

export function requestMotion(element) {
  if (element) motionQueues.get(element.ownerDocument)?.(element);
}

export function reducedMotion(element) {
  const win = element?.ownerDocument?.defaultView;
  return !win || element.ownerDocument.hidden || win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function motionOptions(element, kind = 'change') {
  const style = element.ownerDocument.defaultView.getComputedStyle(element);
  return {
    duration: parseFloat(style.getPropertyValue(`--motion-${kind}`)) || 160,
    easing: style.getPropertyValue(kind === 'exit' ? '--motion-ease-exit' : '--motion-ease').trim() || 'ease-out',
    fill: 'both',
  };
}

function playMotion(element, frames, kind = 'change', done = () => {}) {
  runningMotion.get(element)?.cancel();
  if (reducedMotion(element) || !element.animate) { done(); return null; }
  const animation = element.animate(frames, motionOptions(element, kind));
  runningMotion.set(element, animation);
  const entry = { animation, finish: done };
  activeMotion.add(entry);
  animation.finished.then(() => {
    if (runningMotion.get(element) === animation) {
      runningMotion.delete(element);
      done();
      animation.cancel();
    }
  }, () => {}).finally(() => {
    if (runningMotion.get(element) === animation) runningMotion.delete(element);
    activeMotion.delete(entry);
  });
  return animation;
}

// Bound compositing to visible, viewport-sized regions, even in long archives.
export function revealMotion(element, kind = 'change', budget = 4) {
  if (!element || reducedMotion(element) || element.closest('[hidden],[inert]')) return 0;
  const win = element.ownerDocument.defaultView;
  const pending = [element];
  const candidates = [];
  let inspected = 0;
  while (pending.length && inspected++ < 24 && candidates.length < budget) {
    const node = pending.shift();
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= win.innerHeight || rect.right <= 0 || rect.left >= win.innerWidth) continue;
    if (rect.height > win.innerHeight || rect.width > win.innerWidth) {
      pending.push(...Array.from(node.children).slice(0, 12));
      continue;
    }
    candidates.push(node);
  }
  const snapshots = candidates.map(node => ({ node, opacity: runningMotion.has(node) ? win.getComputedStyle(node).opacity : '.82' }));
  for (const { node, opacity } of snapshots) playMotion(node, [{ opacity }, { opacity: 1 }], kind);
  return snapshots.length;
}

export function setMotionVisibility(element, visible) {
  if (!element) return;
  const previous = visibilityMotion.get(element);
  if (previous?.visible === visible || (!previous && element.hidden === !visible)) return;
  const state = { visible };
  visibilityMotion.set(element, state);
  const wasHidden = element.hidden;
  if (visible && wasHidden) motionReturnFocus.set(element, element.ownerDocument.activeElement);
  if (!visible) motionReturnFocus.get(element)?.focus({ preventScroll: true });
  const opacity = wasHidden ? '0' : element.ownerDocument.defaultView.getComputedStyle(element).opacity;
  element.hidden = false;
  element.inert = !visible;
  if (!visible) element.setAttribute('aria-hidden', 'true');
  else element.removeAttribute('aria-hidden');
  const dialog = element.querySelector('.diary-dialog');
  if (dialog) {
    const transform = wasHidden ? 'translateY(6px) scale(.985)' : element.ownerDocument.defaultView.getComputedStyle(dialog).transform;
    playMotion(dialog, [{ transform }, { transform: visible ? 'none' : 'translateY(3px) scale(.99)' }], visible ? 'enter' : 'exit');
  }
  playMotion(element, [{ opacity }, { opacity: visible ? 1 : 0 }], visible ? 'enter' : 'exit', () => {
    if (visibilityMotion.get(element) !== state) return;
    element.hidden = !visible;
    visibilityMotion.delete(element);
  });
}

export function moveWithMotion(element, update) {
  if (!element || reducedMotion(element) || !element.isConnected) { update(); return; }
  const before = element.getBoundingClientRect();
  runningMotion.get(element)?.cancel();
  update();
  const after = element.getBoundingClientRect();
  if (!before.width || !after.width) { revealMotion(element); return; }
  const x = before.left - after.left, y = before.top - after.top;
  if (Math.abs(x) + Math.abs(y) < 1) return;
  if (Math.abs(y) > element.ownerDocument.defaultView.innerHeight) { revealMotion(element); return; }
  playMotion(element, [{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], 'enter');
}

export function motionScrollOptions(element, options = {}) {
  return { ...options, behavior: reducedMotion(element) ? 'instant' : 'smooth' };
}

export function initMotion(document) {
  const win = document.defaultView;
  const preference = win.matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = win.matchMedia('(max-width:760px)');
  const sidebar = document.getElementById('sidebar');
  const navigation = sidebar?.querySelector('.nav-stack');
  const syncNavigation = () => {
    if (navigation) navigation.inert = mobile.matches && !sidebar.classList.contains('is-open');
  };
  syncNavigation();
  mobile.addEventListener('change', syncNavigation);
  const queued = new Set();
  let frame = 0, suspended = false;
  const flush = () => {
    frame = 0;
    const batch = [...queued];
    queued.clear();
    // A parent update explains its children's change; do not stack animations.
    let budget = 4;
    for (const node of batch.filter(node => !batch.some(parent => parent !== node && parent.contains(node))).slice(0, 4)) {
      budget -= revealMotion(node, 'change', budget);
      if (!budget) break;
    }
  };
  const queue = node => {
    if (!node || suspended || document.body.classList.contains('is-starting') || reducedMotion(node)) return;
    queued.add(node);
    if (!frame) frame = win.requestAnimationFrame(flush);
  };
  motionQueues.set(document, queue);
  const boundary = '[data-motion-content], [role="status"], [aria-live="polite"], .featured-reader-body, .reader-quotes-list';
  const contentObserver = new win.MutationObserver(records => {
    // Only named feedback/content regions are eligible. No chart-pointer tracking.
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const region = target?.closest(boundary);
      if (region && !region.contains(document.activeElement) && !target.closest('svg, [data-motion-direct], .monthly-index-readout, .chart-readout-tooltip, .plan-readout')) queue(region);
    }
  });
  for (const node of document.querySelectorAll(boundary)) {
    if (!node.parentElement?.closest(boundary)) contentObserver.observe(node, { childList: true, subtree: true, characterData: true });
  }
  const stateObserver = new win.MutationObserver(records => {
    for (const { target } of records) {
      if (target === sidebar) { syncNavigation(); continue; }
      if (target.matches('.view') && !target.classList.contains('is-active')) continue;
      queue(target.matches('.featured-split') ? target.querySelector(target.classList.contains('is-focused') ? '.featured-reader' : '.featured-list') : target);
    }
  });
  for (const node of document.querySelectorAll('.view, .featured-split, [data-featured-author-panel], #risk-source-view, #risk-state-view, [data-nasdaq-panel], #tracking-form, #todo-create-form')) {
    stateObserver.observe(node, { attributes: true, attributeFilter: ['class', 'hidden'] });
  }
  if (sidebar) stateObserver.observe(sidebar, { attributes: true, attributeFilter: ['class'] });
  const toggle = event => {
    if (event.target.matches('details[open]')) {
      for (const child of [...event.target.children].filter(child => child.tagName !== 'SUMMARY').slice(0, 4)) queue(child);
    }
  };
  const stop = () => {
    document.documentElement.toggleAttribute('data-motion-paused', document.hidden);
    if (!preference.matches && !document.hidden && !suspended) return;
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0; queued.clear();
    for (const entry of activeMotion) { entry.finish(); entry.animation.cancel(); }
    activeMotion.clear();
  };
  const dragStart = () => { suspended = true; stop(); };
  const dragEnd = () => { suspended = false; };
  document.addEventListener('toggle', toggle, true);
  document.addEventListener('dragstart', dragStart);
  document.addEventListener('dragend', dragEnd);
  document.addEventListener('drop', dragEnd);
  document.addEventListener('visibilitychange', stop);
  preference.addEventListener('change', stop);
  return { destroy() {
    motionQueues.delete(document);
    suspended = true; stop(); contentObserver.disconnect(); stateObserver.disconnect();
    document.removeEventListener('toggle', toggle, true);
    document.removeEventListener('dragstart', dragStart);
    document.removeEventListener('dragend', dragEnd);
    document.removeEventListener('drop', dragEnd);
    document.removeEventListener('visibilitychange', stop);
    preference.removeEventListener('change', stop);
    mobile.removeEventListener('change', syncNavigation);
    if (navigation) navigation.inert = false;
  } };
}
