/**
 * FROSE STREET — Safe DOM & Image URL Helper
 * Classic-script-safe IIFE providing createElement/textContent builders and strict URL sanitization.
 */
(function (global) {
  'use strict';

  var SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
  var MAX_DATA_IMAGE_CHARS = 180000;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function safeImageUrl(url) {
    if (!url || typeof url !== 'string') return '';
    var trimmed = url.trim();
    if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return '';

    if (trimmed.charAt(0) === '/' && trimmed.charAt(1) !== '/') {
      return trimmed;
    }

    if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
      return trimmed.length <= MAX_DATA_IMAGE_CHARS ? trimmed : '';
    }

    try {
      var parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        return parsed.href;
      }
    } catch (_) {}

    return '';
  }

  function applyAttrs(node, attrs, isSvg) {
    if (!attrs || typeof attrs !== 'object') return;
    var keys = Object.keys(attrs);
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var val = attrs[key];
      if (val === null || val === undefined || val === false) continue;

      if (key === 'className' || key === 'class') {
        node.setAttribute('class', String(val));
      } else if (key === 'style') {
        if (typeof val === 'string') {
          node.setAttribute('style', val);
        } else if (typeof val === 'object') {
          var styleKeys = Object.keys(val);
          for (var s = 0; s < styleKeys.length; s++) {
            node.style[styleKeys[s]] = val[styleKeys[s]];
          }
        }
      } else if (key === 'dataset' && typeof val === 'object') {
        var dsKeys = Object.keys(val);
        for (var d = 0; d < dsKeys.length; d++) {
          if (val[dsKeys[d]] !== undefined && val[dsKeys[d]] !== null) {
            node.dataset[dsKeys[d]] = String(val[dsKeys[d]]);
          }
        }
      } else if (key === 'on' && typeof val === 'object') {
        var evtKeys = Object.keys(val);
        for (var e = 0; e < evtKeys.length; e++) {
          if (typeof val[evtKeys[e]] === 'function') {
            node.addEventListener(evtKeys[e], val[evtKeys[e]]);
          }
        }
      } else if (!isSvg && (key === 'value' || key === 'checked' || key === 'selected' || key === 'disabled')) {
        node[key] = val;
        if (val === true) node.setAttribute(key, '');
      } else {
        node.setAttribute(key, val === true ? '' : String(val));
      }
    }
  }

  function appendChildren(node, children) {
    if (children === null || children === undefined || typeof children === 'boolean') return;
    if (Array.isArray(children)) {
      for (var i = 0; i < children.length; i++) {
        appendChildren(node, children[i]);
      }
      return;
    }
    if (typeof children === 'object' && children.nodeType !== undefined) {
      node.appendChild(children);
      return;
    }
    node.appendChild(global.document.createTextNode(String(children)));
  }

  function el(tag, attrs, children) {
    var node = global.document.createElement(tag);
    applyAttrs(node, attrs, false);
    if (arguments.length >= 3) {
      appendChildren(node, children);
    }
    return node;
  }

  function svgEl(tag, attrs, children) {
    var node = global.document.createElementNS(SVG_NS, tag);
    applyAttrs(node, attrs, true);
    if (arguments.length >= 3) {
      appendChildren(node, children);
    }
    return node;
  }

  function clear(node) {
    if (!node) return node;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
    return node;
  }

  function makeEyeIcon(isVisible) {
    if (isVisible) {
      return svgEl('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, [
        svgEl('path', { d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94' }),
        svgEl('path', { d: 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19' }),
        svgEl('line', { x1: 1, y1: 1, x2: 23, y2: 23 }),
      ]);
    }
    return svgEl('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, [
      svgEl('path', { d: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z' }),
      svgEl('circle', { cx: 12, cy: 12, r: 3 }),
    ]);
  }

  function wrapPasswordInput(inputEl, opts) {
    var options = opts || {};
    var noun = options.noun || 'PIN';
    var toggleBtn = el('button', {
      type: 'button',
      class: 'saas-btn saas-btn-secondary btn-toggle-pin-eye',
      'aria-label': 'Show ' + noun,
      'aria-pressed': 'false',
      title: 'Show ' + noun,
      style: 'min-width: 44px; min-height: 44px; padding: 0; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;',
      on: {
        click: function () {
          var showing = inputEl.type === 'text';
          inputEl.type = showing ? 'password' : 'text';
          var nowVisible = !showing;
          toggleBtn.setAttribute('aria-label', (nowVisible ? 'Hide ' : 'Show ') + noun);
          toggleBtn.setAttribute('title', (nowVisible ? 'Hide ' : 'Show ') + noun);
          toggleBtn.setAttribute('aria-pressed', nowVisible ? 'true' : 'false');
          clear(toggleBtn);
          toggleBtn.appendChild(makeEyeIcon(nowVisible));
        },
      },
    }, [makeEyeIcon(false)]);

    inputEl.style.flex = '1';
    inputEl.style.minWidth = '0';

    return el('div', { style: 'display: flex; align-items: center; gap: 6px; width: 100%;' }, [
      inputEl,
      toggleBtn,
    ]);
  }

  var api = {
    el: el,
    svgEl: svgEl,
    clear: clear,
    safeImageUrl: safeImageUrl,
    wrapPasswordInput: wrapPasswordInput,
  };

  global.FroseSafeDom = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
