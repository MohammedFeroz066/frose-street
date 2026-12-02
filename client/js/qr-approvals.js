(function () {
  'use strict';

  var pendingOrders = [];
  var lastSeenIds = new Set();
  var pollTimer = null;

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
    var clear = window.FroseSafeDom.clear;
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
            style: 'min-height:44px;min-width:44px;',
            on: { click: function () { modal.remove(); } },
          }, '✕'),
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

  function renderApprovalsStrip() {
    var root = document.getElementById('qr-approvals-strip');
    if (!root || !window.FroseSafeDom) return;
    var el = window.FroseSafeDom.el;
    var clear = window.FroseSafeDom.clear;

    var flags = getVendorFlags();
    if (!flags.qr_self_ordering) {
      root.style.display = 'none';
      clear(root);
      return;
    }

    if (pendingOrders.length === 0) {
      root.style.display = 'none';
      clear(root);
      return;
    }

    root.style.display = 'flex';
    clear(root);

    root.appendChild(
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;' }, [
        el('div', { style: 'display:flex;align-items:center;gap:8px;' }, [
          el('span', { class: 'saas-pill saas-pill-amber' }, pendingOrders.length + ' QR Pending'),
          el('strong', { style: 'font-size:14px;' }, 'QR Payment Approvals'),
        ]),
      ]),
    );

    var list = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px;width:100%;' });

    pendingOrders.forEach(function (order) {
      var modeBadge = order.orderSource === 'QR_DINE_IN' && order.tableLabel
        ? order.tableLabel
        : 'PARCEL';
      var payLabel = order.paymentMethod === 'split'
        ? 'Split: ' + formatRupees(order.paymentSplitCashPaise) + ' Cash + ' + formatRupees(order.paymentSplitUpiPaise) + ' UPI'
        : String(order.paymentMethod || 'cash').toUpperCase();

      var itemsSummary = (order.items || []).map(function (it) {
        return it.quantity + '× ' + it.itemName;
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

      list.appendChild(
        el('div', {
          class: 'saas-card',
          'data-qr-pending-id': order.id,
          style: 'padding:12px;display:flex;flex-direction:column;gap:8px;border:1.5px solid var(--accent-amber, #F59E0B);',
        }, [
          el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;' }, [
            el('span', { class: 'saas-pill saas-pill-emerald' }, modeBadge),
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
              style: 'min-height:44px;flex:1;',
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
                    if (window.FroseUI && window.FroseUI.showToast) {
                      window.FroseUI.showToast('Token #' + j.order.tokenNo + ' approved & sent to Kitchen!', 'success');
                    }
                    await fetchPendingQrOrders();
                  }
                },
              },
            }, '✓ Payment Received'),
            el('button', {
              type: 'button',
              class: 'saas-btn saas-btn-secondary',
              style: 'min-height:44px;color:var(--accent-rose);',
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
                    await fetchPendingQrOrders();
                  }
                },
              },
            }, '✕ Reject'),
          ].filter(Boolean)),
        ].filter(Boolean)),
      );
    });

    root.appendChild(list);
  }

  async function fetchPendingQrOrders() {
    var flags = getVendorFlags();
    if (!flags.qr_self_ordering) {
      pendingOrders = [];
      renderApprovalsStrip();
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
      renderApprovalsStrip();
    } catch (_) {}
  }

  function init() {
    fetchPendingQrOrders();
    pollTimer = setInterval(fetchPendingQrOrders, 4000);
    window.addEventListener('frose:ws-message', function (ev) {
      var msg = ev.detail;
      if (msg && (msg.event === 'qr:order_pending' || msg.event === 'qr:order_approved' || msg.event === 'qr:order_rejected')) {
        fetchPendingQrOrders();
      }
    });
  }

  window.FroseQrApprovals = { refresh: fetchPendingQrOrders };
  document.addEventListener('DOMContentLoaded', init);
})();
