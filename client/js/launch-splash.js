/**
 * FROSE Street — Cold-Launch Splash Animation (BRAND-03)
 * - Runs once per cold app session via sessionStorage ('frose_cold_launch_v1')
 * - 100% CSP-compliant DOM construction (safe createElement APIs only, zero inline styles)
 * - Theme-aware: Light/Sunlight (#F4F7F6 + logo-lockup-light.svg), Dark (#0F172A + logo-lockup-dark.svg)
 * - ~820ms total 60fps GPU transform/opacity sequence; pointer-events: none immediately on exit
 */
(function (global) {
  'use strict';

  var SESSION_KEY = 'frose_cold_launch_v1';

  function hasAlreadyLaunched() {
    try {
      return global.sessionStorage && global.sessionStorage.getItem(SESSION_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function markLaunched() {
    try {
      if (global.sessionStorage) {
        global.sessionStorage.setItem(SESSION_KEY, '1');
      }
    } catch (_) {}
  }

  function isDarkTheme() {
    try {
      var docEl = global.document && global.document.documentElement;
      if (docEl && docEl.getAttribute('data-theme') === 'dark') return true;
      if (global.FroseTheme && typeof global.FroseTheme.getTheme === 'function') {
        return global.FroseTheme.getTheme() === 'dark';
      }
    } catch (_) {}
    return false;
  }

  function prefersReducedMotion() {
    try {
      return Boolean(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function mountSplash() {
    var doc = global.document;
    if (!doc || !doc.body || doc.getElementById('frose-launch-splash')) return;

    var dark = isDarkTheme();
    var reduced = prefersReducedMotion();

    var overlay = doc.createElement('div');
    overlay.id = 'frose-launch-splash';
    overlay.className = 'frose-launch-splash' + (dark ? ' is-dark' : '');
    overlay.setAttribute('role', 'presentation');
    overlay.setAttribute('aria-hidden', 'true');

    var card = doc.createElement('div');
    card.className = 'frose-launch-card';

    var lockup = doc.createElement('img');
    lockup.className = 'frose-launch-lockup';
    lockup.src = dark ? '/icons/logo-lockup-dark.svg' : '/icons/logo-lockup-light.svg';
    lockup.alt = 'FROSE Street';
    lockup.width = 216;
    lockup.height = 171;
    lockup.decoding = 'sync';

    var shimmerTrack = doc.createElement('div');
    shimmerTrack.className = 'frose-launch-shimmer-track';

    var shimmerBar = doc.createElement('div');
    shimmerBar.className = 'frose-launch-shimmer-bar';
    shimmerTrack.appendChild(shimmerBar);

    card.appendChild(lockup);
    card.appendChild(shimmerTrack);
    overlay.appendChild(card);
    doc.body.appendChild(overlay);

    var exitDelayMs = reduced ? 180 : 760;
    var removeDelayMs = reduced ? 240 : 1040;

    global.setTimeout(function () {
      overlay.classList.add('is-exiting');
    }, exitDelayMs);

    global.setTimeout(function () {
      if (overlay.parentNode) {
        overlay.parentNode.removeChild(overlay);
      }
    }, removeDelayMs);
  }

  if (hasAlreadyLaunched()) {
    return;
  }
  markLaunched();

  if (global.document) {
    if (global.document.body) {
      mountSplash();
    } else {
      global.document.addEventListener('DOMContentLoaded', mountSplash, { once: true });
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
