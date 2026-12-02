(function () {
  'use strict';

  var pendingOrders = [];
  var lastSeenIds = new Set();
  var pollTimer = null;
  var filterQuery = '';

  function getVendorFlags() {
    try {
      var v = JSON.parse(localStorage.getItem('frose_current_vendor') || '{}');
      return (v && v.featureFlags) || {};
    } catch (_) {
      return {};
    }
  }

  function formatRupees(paise) {
    var num = Number(paise || 0);
    return num % 100 === 0 ? '₹' + (num / 100) : '₹' + (num / 100).toFixed(2);
  }

  function playAlertChime() {
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      var ctx = new AudioCtx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 784;
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
    } catch (_) {}
  }

  function openProofPreview(orderId) {
    if (!window.FroseSafeDom) return;
    var el = window.FroseSafeDom.el;
    var svgEl = window.FroseSafeDom.svgEl;
    var existing = document.getElementById('qr-proof-preview-modal');
    if (existing) existing.remove();

    var modal = el('div', {
      id: 'qr-proof-preview-modal',
      style: 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.75);display:flex;align-items:center;justify-content:center;padding:16px;',
      on: {
        click: function (e) {
          if (e.target === modal) modal.remove();
        },
      },
    }, [
      el('div', { class: 'saas-card', style: 'max-width:440px;width:100%;display:flex;flex-direction:column;gap:12px;' }, [
        el('div', { style: 'display:flex;align-items:center;justify-content:space-between;' }, [
          el('strong', { style: 'font-size:15px;' }, 'Customer Payment Proof'),
          el('button', {
            type: 'button',
            class: 'saas-btn saas-btn-secondary',
            style: 'min-height:44px;min-width:44px;padding:0;',
            'aria-label': 'Close proof preview',
            on: { click: function () { modal.remove(); } },
          }, [
            svgEl('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75 }, [
              svgEl('line', { x1: 18, y1: 6, x2: 6, y2: 18 }),
              svgEl('line', { x1: 6, y1: 6, x2: 18, y2: 18 }),
            ]),
          ]),
        ]),
        el('img', {
          src: '/api/v1/orders/' + encodeURIComponent(orderId) + '/payment-proof',
          alt: 'Payment proof screenshot',
          style: 'width:100%;max-height:65vh;object-fit:contain;border-radius:10px;background:#0F172A;',
        }),
      ]),
    ]);
    document.body.appendChild(modal);
  }

  function syncTriggerAndBadge(pulse) {
    var trigger = document.getElementById('btn-online-orders-trigger');
    var badge = document.getElementById('online-orders-unread-badge');
    var drawerCount = document.getElementById('online-orders-drawer-count');
    var flags = getVendorFlags();

    if (!flags.qr_self_ordering) {
      if (trigger) trigger.hidden = true;
      if (badge) badge.hidden = true;
      return;
    }

    if (trigger) trigger.hidden = false;
    var count = pendingOrders.length;
    if (drawerCount) drawerCount.textContent = String(count);

    if (badge) {
      if (count <= 0) {
        badge.hidden = true;
        badge.textContent = '0';
        badge.classList.remove('is-pulsing');
      } else {
        badge.hidden = false;
        badge.textContent = count > 99 ? '99+' : String(count);
        if (pulse) {
          badge.classList.remove('is-pulsing');
          void badge.offsetWidth;
          badge.classList.add('is-pulsing');
        }
      }
    }
  }

  function renderDrawerBody() {
    var body = document.getElementById('online-orders-drawer-body');
    if (!body || !window.FroseSafeDom) return;
    var el = window.FroseSafeDom.el;
    var svgEl = window.FroseSafeDom.svgEl;
    var clear = window.FroseSafeDom.clear;
    clear(body);

    var q = filterQuery.trim().toLowerCase();
    var visibleOrders = q
      ? pendingOrders.filter(function (o) {
          var ref = String(o.qrRefCode || '').toLowerCase();
          var tbl = String(o.tableLabel || '').toLowerCase();
          var ph = String(o.customerPhone || '').toLowerCase();
          return ref.indexOf(q) !== -1 || tbl.indexOf(q) !== -1 || ph.indexOf(q) !== -1;
        })
      : pendingOrders;

    if (visibleOrders.length === 0) {
      body.appendChild(
        el('div', { class: 'online-orders-empty' }, [
          svgEl('svg', { width: 32, height: 32, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75 }, [
            svgEl('path', { d: 'M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z' }),
            svgEl('line', { x1: 3, y1: 6, x2: 21, y2: 6 }),
            svgEl('path', { d: 'M16 10a4 4 0 0 1-8 0' }),
          ]),
          el('strong', { style: 'font-size:14px;color:var(--text-primary);' }, q ? 'No matching pending orders' : 'No pending QR orders'),
          el('span', { style: 'font-size:12.5px;' }, q ? 'Try clearing the filter.' : 'New customer QR orders will appear here live.'),
        ]),
      );
      return;
    }

    visibleOrders.forEach(function (order) {
      var modeBadge = order.orderSource === 'QR_DINE_IN' && order.tableLabel
        ? order.tableLabel
        : 'PARCEL';
      var payLabel = order.paymentMethod === 'split'
        ? 'Split: ' + formatRupees(order.paymentSplitCashPaise) + ' Cash + ' + formatRupees(order.paymentSplitUpiPaise) + ' UPI'
        : String(order.paymentMethod || 'cash').toUpperCase();

      var itemsSummary = (order.items || []).map(function (it) {
        return it.quantity + ' x ' + it.itemName;
      }).join(', ');

      var proofNode = order.hasProof
        ? el('button', {
            type: 'button',
            class: 'saas-btn saas-btn-secondary',
            style: 'min-height:44px;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;',
            'data-qr-view-proof': order.id,
            on: { click: function () { openProofPreview(order.id); } },
          }, [
            el('img', {
              src: '/api/v1/orders/' + encodeURIComponent(order.id) + '/payment-proof',
              alt: 'Proof',
              style: 'width:28px;height:28px;object-fit:cover;border-radius:6px;',
            }),
            el('span', {}, 'View Proof'),
          ])
        : null;

      body.appendChild(
        el('div', {
          class: 'saas-card',
          'data-qr-pending-id': order.id,
          'data-qr-ref-code': order.qrRefCode || '',
          style: 'padding:12px;display:flex;flex-direction:column;gap:8px;border:1.5px solid var(--accent-amber, #F59E0B);',
        }, [
          el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;' }, [
            el('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' }, [
              order.qrRefCode ? el('span', { class: 'qr-ref-pill', 'data-qr-ref-badge': order.qrRefCode }, order.qrRefCode) : null,
              el('span', { class: 'saas-pill saas-pill-emerald' }, modeBadge),
            ].filter(Boolean)),
            el('strong', { style: 'font-family:"JetBrains Mono",monospace;font-size:16px;' }, formatRupees(order.totalPaise)),
          ]),
          order.customerPhone
            ? el('div', { style: 'font-size:12px;font-weight:700;color:var(--text-muted);font-family:"JetBrains Mono",monospace;' }, '+' + order.customerPhone)
            : null,
          el('div', { style: 'font-size:13px;font-weight:600;' }, itemsSummary),
          el('div', { style: 'font-size:12px;font-weight:800;color:var(--accent-primary);' }, payLabel),
          el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;' }, [
            proofNode,
            el('button', {
              type: 'button',
              class: 'saas-btn saas-btn-primary',
              style: 'min-height:44px;flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;',
              'data-qr-approve': order.id,
              on: {
                click: async function () {
                  var fn = window.froseApiFetch || fetch;
                  var res = await fn('/api/v1/orders/' + encodeURIComponent(order.id) + '/approve-payment', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'X-FROSE-CSRF': '1' },
                  });
                  if (res && res.ok) {
                    var j = await res.json();
                    pendingOrders = pendingOrders.filter(function (o) { return o.id !== order.id; });
                    lastSeenIds.delete(order.id);
                    syncTriggerAndBadge(false);
                    renderDrawerBody();
                    if (window.FroseUI && window.FroseUI.showToast) {
                      window.FroseUI.showToast('Token #' + j.order.tokenNo + ' approved & sent to Kitchen!', 'success');
                    }
                  }
                },
              },
            }, [
              svgEl('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }, [
                svgEl('polyline', { points: '20 6 9 17 4 12' }),
              ]),
              el('span', {}, 'Payment Received'),
            ]),
            el('button', {
              type: 'button',
              class: 'saas-btn saas-btn-secondary',
              style: 'min-height:44px;color:var(--accent-rose);display:inline-flex;align-items:center;justify-content:center;gap:4px;',
              'data-qr-reject': order.id,
              on: {
                click: async function () {
                  var fn = window.froseApiFetch || fetch;
                  var res = await fn('/api/v1/orders/' + encodeURIComponent(order.id) + '/reject-payment', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'X-FROSE-CSRF': '1' },
                  });
                  if (res && res.ok) {
                    pendingOrders = pendingOrders.filter(function (o) { return o.id !== order.id; });
                    lastSeenIds.delete(order.id);
                    syncTriggerAndBadge(false);
                    renderDrawerBody();
                  }
                },
              },
            }, 'Reject'),
          ].filter(Boolean)),
        ].filter(Boolean)),
      );
    });
  }

  async function fetchPendingQrOrders() {
    var flags = getVendorFlags();
    if (!flags.qr_self_ordering) {
      pendingOrders = [];
      syncTriggerAndBadge(false);
      renderDrawerBody();
      return;
    }
    try {
      if (!localStorage.getItem('frose_session_active')) return;
      var fn = window.froseApiFetch || fetch;
      var res = await fn('/api/v1/orders/qr-pending', { credentials: 'same-origin' });
      if (!res || !res.ok) return;
      var data = await res.json();
      var nextList = Array.isArray(data.orders) ? data.orders : [];
      var hasNew = nextList.some(function (o) { return !lastSeenIds.has(o.id); });
      lastSeenIds = new Set(nextList.map(function (o) { return o.id; }));
      pendingOrders = nextList;
      if (hasNew && nextList.length > 0) playAlertChime();
      syncTriggerAndBadge(hasNew && nextList.length > 0);
      renderDrawerBody();
    } catch (_) {}
  }

  function openOnlineOrdersDrawer() {
    renderDrawerBody();
    if (window.FroseUI && typeof window.FroseUI.openSheet === 'function') {
      window.FroseUI.openSheet('online-orders-drawer');
    } else {
      document.getElementById('online-orders-drawer')?.classList.add('active');
    }
    fetchPendingQrOrders();
  }

  function closeOnlineOrdersDrawer() {
    if (window.FroseUI && typeof window.FroseUI.closeSheet === 'function') {
      window.FroseUI.closeSheet('online-orders-drawer');
    } else {
      document.getElementById('online-orders-drawer')?.classList.remove('active');
    }
  }

  function init() {
    document.getElementById('btn-online-orders-trigger')?.addEventListener('click', openOnlineOrdersDrawer);
    document.getElementById('btn-close-online-orders-drawer')?.addEventListener('click', closeOnlineOrdersDrawer);
    document.getElementById('online-orders-filter-input')?.addEventListener('input', function (e) {
      filterQuery = e.target.value || '';
      renderDrawerBody();
    });

    syncTriggerAndBadge(false);
    fetchPendingQrOrders();
    pollTimer = setInterval(fetchPendingQrOrders, 4000);
    window.addEventListener('frose:ws-message', function (ev) {
      var msg = ev.detail;
      if (msg && (msg.event === 'qr:order_pending' || msg.event === 'qr:order_approved' || msg.event === 'qr:order_rejected')) {
        fetchPendingQrOrders();
      }
    });
  }

  window.FroseQrApprovals = {
    refresh: fetchPendingQrOrders,
    openDrawer: openOnlineOrdersDrawer,
    closeDrawer: closeOnlineOrdersDrawer,
  };
  document.addEventListener('DOMContentLoaded', init);
})();
