/**
 * FROSE Street — Cold-Launch Splash Animation (BRAND-03)
 * - Runs once per cold app session via sessionStorage ('frose_cold_launch_v1')
 * - 100% CSP-compliant DOM construction (createElement / createElementNS only, zero raw HTML injection)
 * - Direct inline SVG shapes + GPU-only transform/opacity transitions
 * - Theme-aware: Light/Sunlight (#F4F7F6), Dark (#0F172A)
 * - ~850ms staged 60fps sequence: emblem (0-280ms) -> wordmark (200-520ms) -> shimmer (0-780ms) -> exit
 */
(function (global) {
  'use strict';

  var SESSION_KEY = 'frose_cold_launch_v1';
  var SVG_NS = 'http://www.w3.org/2000/svg';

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

  function createSvgEl(doc, tag, attrs) {
    var el = doc.createElementNS(SVG_NS, tag);
    var keys = Object.keys(attrs);
    for (var i = 0; i < keys.length; i += 1) {
      el.setAttribute(keys[i], String(attrs[keys[i]]));
    }
    return el;
  }

  function buildEmblemSvg(doc, dark) {
    var strokeColor = dark ? '#F8FAFC' : '#0F172A';
    var awningDark = dark ? '#059669' : '#047857';

    var svg = createSvgEl(doc, 'svg', {
      viewBox: '0 0 120 120',
      width: '96',
      height: '96',
      role: 'img',
      'aria-label': 'FROSE Street Emblem'
    });

    svg.appendChild(createSvgEl(doc, 'rect', {
      x: '27', y: '73', width: '23', height: '29', fill: '#10B981'
    }));

    svg.appendChild(createSvgEl(doc, 'path', {
      d: 'M27,42 L27,102 L50,102 M18,73 L57,73',
      fill: 'none',
      stroke: strokeColor,
      'stroke-width': '4.5',
      'stroke-linecap': 'square',
      'stroke-linejoin': 'miter'
    }));

    svg.appendChild(createSvgEl(doc, 'path', {
      d: 'M91,42 L91,54 L57,54 L57,102 L67,102 L67,79 L87,79 L87,67 L67,67 L67,54',
      fill: 'none',
      stroke: strokeColor,
      'stroke-width': '4.5',
      'stroke-linecap': 'square',
      'stroke-linejoin': 'miter'
    }));

    var stripes = [
      { d: 'M25,16 L39,16 L33,36 A9,8.5 0 0 1 15,36 Z', fill: '#10B981' },
      { d: 'M39,16 L53,16 L51,36 A9,8.5 0 0 1 33,36 Z', fill: awningDark },
      { d: 'M53,16 L67,16 L69,36 A9,8.5 0 0 1 51,36 Z', fill: '#10B981' },
      { d: 'M67,16 L81,16 L87,36 A9,8.5 0 0 1 69,36 Z', fill: awningDark },
      { d: 'M81,16 L95,16 L105,36 A9,8.5 0 0 1 87,36 Z', fill: '#10B981' }
    ];
    for (var i = 0; i < stripes.length; i += 1) {
      svg.appendChild(createSvgEl(doc, 'path', stripes[i]));
    }

    svg.appendChild(createSvgEl(doc, 'path', {
      d: 'M25,16 L95,16 L105,36 A9,8.5 0 0 1 87,36 A9,8.5 0 0 1 69,36 A9,8.5 0 0 1 51,36 A9,8.5 0 0 1 33,36 A9,8.5 0 0 1 15,36 Z',
      fill: 'none',
      stroke: strokeColor,
      'stroke-width': '4.5',
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round'
    }));

    return svg;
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

    var emblemWrap = doc.createElement('div');
    emblemWrap.className = 'frose-launch-emblem';
    emblemWrap.appendChild(buildEmblemSvg(doc, dark));

    var wordmark = doc.createElement('div');
    wordmark.className = 'frose-launch-wordmark';

    var title = doc.createElement('div');
    title.className = 'frose-launch-title';
    title.textContent = 'FROSE';

    var subtitle = doc.createElement('div');
    subtitle.className = 'frose-launch-subtitle';
    subtitle.textContent = 'STREET';

    wordmark.appendChild(title);
    wordmark.appendChild(subtitle);

    var shimmerTrack = doc.createElement('div');
    shimmerTrack.className = 'frose-launch-shimmer-track';

    var shimmerBar = doc.createElement('div');
    shimmerBar.className = 'frose-launch-shimmer-bar';
    shimmerTrack.appendChild(shimmerBar);

    card.appendChild(emblemWrap);
    card.appendChild(wordmark);
    card.appendChild(shimmerTrack);
    overlay.appendChild(card);
    doc.body.appendChild(overlay);

    var exitDelayMs = reduced ? 180 : 780;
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
