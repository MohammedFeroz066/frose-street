(function () {
  'use strict';

  var el = window.FroseSafeDom.el;
  var clear = window.FroseSafeDom.clear;

  var pathParts = window.location.pathname.split('/').filter(Boolean);
  var slug = decodeURIComponent(pathParts[pathParts.length - 1] || '');
  var queryParams = new URLSearchParams(window.location.search);
  var tableQuery = (queryParams.get('table') || '').trim();

  var PHONE_KEY = 'frose_qr_phone_' + slug;
  var TRACKING_KEY = 'frose_qr_tracking_' + slug;

  var stallData = null;
  var selectedCategory = 'All';
  var cart = new Map(); // key: menuItemId, value: { item, quantity }
  var paymentMethod = 'cash';
  var splitCashPaise = 0;
  var splitUpiPaise = 0;
  var proofBase64 = null;
  var activeTrackingToken = localStorage.getItem(TRACKING_KEY) || '';
  var activePhone = localStorage.getItem(PHONE_KEY) || '';
  var eventSource = null;
  var pollTimer = null;
  var readyAlertPlayed = false;

  function formatRupees(paise) {
    var num = Number(paise || 0);
    if (num % 100 === 0) return '₹' + (num / 100);
    return '₹' + (num / 100).toFixed(2);
  }

  function showOnlyScreen(screenId) {
    ['qr-unavailable-screen', 'qr-phone-gate', 'qr-menu-screen', 'qr-tracker-screen'].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.hidden = id !== screenId;
    });
  }

  function hideSplash() {
    var splash = document.getElementById('qr-splash-screen');
    if (!splash) return;
    splash.classList.add('fade-out');
    setTimeout(function () {
      splash.hidden = true;
    }, 260);
  }

  function playReadyChime() {
    try {
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      var ctx = new AudioCtx();
      [587.33, 880].forEach(function (freq, idx) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.18, ctx.currentTime + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.14);
        osc.stop(ctx.currentTime + idx * 0.14 + 0.32);
      });
    } catch (_) {}
  }

  function validateTenDigitPhone(raw) {
    var digits = String(raw || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    if (!/^[6-9]\d{9}$/.test(digits)) return null;
    return digits;
  }

  function getCartTotalPaise() {
    var total = 0;
    cart.forEach(function (entry) {
      total += Number(entry.item.pricePaise) * Number(entry.quantity);
    });
    return total;
  }

  function getCartCount() {
    var count = 0;
    cart.forEach(function (entry) {
      count += Number(entry.quantity);
    });
    return count;
  }

  function renderCategoryRail() {
    var rail = document.getElementById('qr-category-rail');
    if (!rail || !stallData) return;
    clear(rail);

    var catNames = ['All'];
    (stallData.categories || []).forEach(function (c) {
      if (c.name && catNames.indexOf(c.name) === -1) catNames.push(c.name);
    });
    (stallData.items || []).forEach(function (it) {
      if (it.category && catNames.indexOf(it.category) === -1) catNames.push(it.category);
    });

    catNames.forEach(function (name) {
      rail.appendChild(
        el(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: 'qr-cat-pill' + (selectedCategory === name ? ' active' : ''),
            'aria-selected': selectedCategory === name ? 'true' : 'false',
            on: {
              click: function () {
                selectedCategory = name;
                renderCategoryRail();
                renderMenuGrid();
              },
            },
          },
          [name],
        ),
      );
    });
  }

  function renderMenuGrid() {
    var grid = document.getElementById('qr-menu-grid');
    if (!grid || !stallData) return;
    clear(grid);

    var items = (stallData.items || []).filter(function (it) {
      if (!it.isAvailable) return false;
      if (selectedCategory === 'All') return true;
      return it.category === selectedCategory;
    });

    if (items.length === 0) {
      grid.appendChild(
        el('div', { class: 'saas-card', style: 'text-align:center; color: var(--text-muted);' }, [
          'No dishes available in this category.',
        ]),
      );
      return;
    }

    items.forEach(function (item) {
      var entry = cart.get(item.id);
      var qty = entry ? entry.quantity : 0;

      var controls = qty === 0
        ? el(
            'button',
            {
              type: 'button',
              class: 'qr-qty-btn add',
              'data-item-id': item.id,
              on: {
                click: function () {
                  cart.set(item.id, { item: item, quantity: 1 });
                  renderMenuGrid();
                  renderCartBar();
                },
              },
            },
            ['+ Add'],
          )
        : el('div', { class: 'qr-qty-controls' }, [
            el(
              'button',
              {
                type: 'button',
                class: 'qr-qty-btn',
                'aria-label': 'Decrease ' + item.name,
                on: {
                  click: function () {
                    if (qty <= 1) cart.delete(item.id);
                    else cart.set(item.id, { item: item, quantity: qty - 1 });
                    renderMenuGrid();
                    renderCartBar();
                  },
                },
              },
              ['−'],
            ),
            el('span', { class: 'qr-qty-val' }, [String(qty)]),
            el(
              'button',
              {
                type: 'button',
                class: 'qr-qty-btn',
                'aria-label': 'Increase ' + item.name,
                on: {
                  click: function () {
                    cart.set(item.id, { item: item, quantity: qty + 1 });
                    renderMenuGrid();
                    renderCartBar();
                  },
                },
              },
              ['+'],
            ),
          ]);

      grid.appendChild(
        el('article', { class: 'qr-item-card', 'data-menu-item': item.id }, [
          el('div', { class: 'qr-item-info' }, [
            el('div', { class: 'qr-item-name' }, [
              el('span', { class: 'qr-veg-dot' + (item.isVeg === false ? ' nonveg' : '') }),
              el('span', {}, [item.name]),
            ]),
            el('div', { class: 'qr-item-price' }, [formatRupees(item.pricePaise)]),
          ]),
          controls,
        ]),
      );
    });
  }

  function renderCartBar() {
    var bar = document.getElementById('qr-cart-bar');
    var countEl = document.getElementById('qr-cart-count-text');
    var totalEl = document.getElementById('qr-cart-total-text');
    if (!bar) return;

    var count = getCartCount();
    if (count === 0) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    if (countEl) countEl.textContent = count === 1 ? '1 item' : count + ' items';
    if (totalEl) totalEl.textContent = formatRupees(getCartTotalPaise());
  }

  function renderMenuScreen() {
    showOnlyScreen('qr-menu-screen');
    var nameEl = document.getElementById('qr-menu-stall-name');
    var badgeEl = document.getElementById('qr-order-context-badge');
    var phoneChip = document.getElementById('qr-header-phone-chip');
    if (nameEl) nameEl.textContent = stallData.stall.businessName;
    if (badgeEl) {
      if (stallData.orderContext && stallData.orderContext.mode === 'QR_DINE_IN' && stallData.orderContext.tableLabel) {
        badgeEl.textContent = 'DINE-IN · ' + stallData.orderContext.tableLabel;
      } else {
        badgeEl.textContent = 'PARCEL / TAKEAWAY';
      }
    }
    if (phoneChip && activePhone) {
      phoneChip.textContent = '+91 ' + activePhone;
      phoneChip.hidden = false;
    }
    renderCategoryRail();
    renderMenuGrid();
    renderCartBar();
  }

  function updateCheckoutUpiView() {
    var totalPaise = getCartTotalPaise();
    var splitBox = document.getElementById('qr-split-inputs');
    var upiBox = document.getElementById('qr-upi-scanner-box');
    var proofBox = document.getElementById('qr-proof-upload-box');
    var upiLabel = document.getElementById('qr-upi-amount-label');
    var qrContainer = document.getElementById('qr-upi-qr-container');
    var openAppLink = document.getElementById('btn-qr-open-upi-app');

    if (splitBox) splitBox.hidden = paymentMethod !== 'split';

    var upiAmountPaise = paymentMethod === 'upi' ? totalPaise : paymentMethod === 'split' ? splitUpiPaise : 0;
    var showUpi = (paymentMethod === 'upi' || paymentMethod === 'split') && upiAmountPaise > 0;

    if (upiBox) upiBox.hidden = !showUpi;
    var flags = (stallData && stallData.stall && stallData.stall.featureFlags) || {};
    if (proofBox) {
      proofBox.hidden = !(flags.qr_allow_payment_proof && (paymentMethod === 'upi' || paymentMethod === 'split'));
    }

    if (showUpi && stallData && stallData.stall) {
      var amtStr = (upiAmountPaise / 100).toFixed(2);
      if (upiLabel) upiLabel.textContent = 'Scan & Pay ' + formatRupees(upiAmountPaise) + ' via UPI';
      var upiId = stallData.stall.upiId || '';
      var payee = stallData.stall.payeeName || stallData.stall.businessName || 'FROSE Stall';
      var upiUri = upiId
        ? 'upi://pay?pa=' + encodeURIComponent(upiId) + '&pn=' + encodeURIComponent(payee) + '&am=' + amtStr + '&cu=INR&tn=Order'
        : 'upi://pay?pn=' + encodeURIComponent(payee) + '&am=' + amtStr + '&cu=INR&tn=Order';

      if (qrContainer && window.FroseQrLocal && typeof window.FroseQrLocal.toSvgElement === 'function') {
        clear(qrContainer);
        qrContainer.appendChild(window.FroseQrLocal.toSvgElement(upiUri, 180));
      }
      if (openAppLink) openAppLink.setAttribute('href', upiUri);
    }
  }

  function openCheckoutSheet() {
    var sheet = document.getElementById('qr-checkout-sheet');
    var itemsEl = document.getElementById('qr-checkout-items');
    var totalEl = document.getElementById('qr-checkout-total-amount');
    var optPhoneWrap = document.getElementById('qr-phone-optional-wrap');
    var errEl = document.getElementById('qr-checkout-error');
    if (!sheet || !itemsEl) return;

    clear(itemsEl);
    var totalPaise = getCartTotalPaise();
    cart.forEach(function (entry) {
      itemsEl.appendChild(
        el('div', { class: 'qr-checkout-line' }, [
          el('span', {}, [entry.quantity + ' × ' + entry.item.name]),
          el('span', { class: 'qr-mono' }, [formatRupees(entry.item.pricePaise * entry.quantity)]),
        ]),
      );
    });
    if (totalEl) totalEl.textContent = formatRupees(totalPaise);
    if (errEl) errEl.hidden = true;

    var flags = (stallData && stallData.stall && stallData.stall.featureFlags) || {};
    if (optPhoneWrap) optPhoneWrap.hidden = Boolean(flags.qr_require_phone_on_entry);

    // Default split to ~half cash / half upi in integer paise
    splitCashPaise = Math.floor(totalPaise / 2 / 100) * 100 || Math.min(totalPaise - 100, 100);
    if (splitCashPaise <= 0 && totalPaise > 100) splitCashPaise = 100;
    splitUpiPaise = Math.max(0, totalPaise - splitCashPaise);
    var cashInp = document.getElementById('qr-split-cash-rupees');
    var upiInp = document.getElementById('qr-split-upi-rupees');
    if (cashInp) cashInp.value = splitCashPaise > 0 ? String(splitCashPaise / 100) : '';
    if (upiInp) upiInp.value = splitUpiPaise > 0 ? String(splitUpiPaise / 100) : '';

    updateCheckoutUpiView();
    sheet.hidden = false;
  }

  function renderTrackerOrder(order) {
    showOnlyScreen('qr-tracker-screen');
    var awaitingEl = document.getElementById('qr-tracker-awaiting');
    var awaitingRefEl = document.getElementById('qr-awaiting-ref-code');
    var confirmedEl = document.getElementById('qr-tracker-confirmed');
    var rejectedEl = document.getElementById('qr-tracker-rejected');
    var tokenEl = document.getElementById('qr-tracker-token');
    var receiptEl = document.getElementById('qr-tracker-receipt');
    var metaEl = document.getElementById('qr-tracker-meta');
    var itemsEl = document.getElementById('qr-tracker-items');

    var approval = order.paymentApprovalStatus || 'AWAITING_PAYMENT_APPROVAL';
    if (awaitingEl) awaitingEl.hidden = approval !== 'AWAITING_PAYMENT_APPROVAL';
    if (awaitingRefEl && order.qrRefCode) awaitingRefEl.textContent = order.qrRefCode;
    if (confirmedEl) confirmedEl.hidden = approval !== 'APPROVED';
    if (rejectedEl) rejectedEl.hidden = approval !== 'REJECTED';

    if (approval === 'APPROVED') {
      if (tokenEl) tokenEl.textContent = '#' + String(order.tokenNumber || 0);
      if (receiptEl) receiptEl.textContent = order.receiptNumber ? 'Receipt: ' + order.receiptNumber : '';

      var stepConf = document.getElementById('qr-step-confirmed');
      var stepCook = document.getElementById('qr-step-cooking');
      var stepReady = document.getElementById('qr-step-ready');
      var st = order.status || 'pending';
      if (stepConf) stepConf.classList.add('active');
      if (stepCook) stepCook.classList.toggle('active', st === 'preparing' || st === 'ready' || st === 'served');
      if (stepReady) stepReady.classList.toggle('active', st === 'ready' || st === 'served');

      if ((st === 'ready' || st === 'served') && !readyAlertPlayed) {
        readyAlertPlayed = true;
        playReadyChime();
      }
    }

    if (metaEl) {
      clear(metaEl);
      var modeLabel = order.orderSource === 'QR_DINE_IN' && order.tableLabel ? 'DINE-IN · ' + order.tableLabel : 'PARCEL';
      metaEl.appendChild(el('span', { class: 'qr-context-badge' }, [modeLabel]));
      if (order.qrRefCode && approval === 'APPROVED') {
        metaEl.appendChild(el('span', { class: 'qr-mono' }, ['Ref: ' + order.qrRefCode]));
      }
      metaEl.appendChild(el('span', { class: 'qr-mono' }, [formatRupees(order.totalPaise) + ' (' + String(order.paymentMethod || '').toUpperCase() + ')']));
      if (order.hasProof) {
        metaEl.appendChild(el('span', { class: 'qr-context-badge' }, ['Proof Attached']));
      }
    }

    if (itemsEl) {
      clear(itemsEl);
      (order.items || []).forEach(function (it) {
        itemsEl.appendChild(
          el('div', { class: 'qr-checkout-line' }, [
            el('span', {}, [it.quantity + ' × ' + it.itemName]),
            el('span', { class: 'qr-mono' }, [formatRupees(it.lineTotalPaise)]),
          ]),
        );
      });
    }
  }

  function startOrderTracking(token) {
    activeTrackingToken = token;
    localStorage.setItem(TRACKING_KEY, token);
    if (eventSource) {
      try { eventSource.close(); } catch (_) {}
      eventSource = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }

    try {
      eventSource = new EventSource('/api/v1/public/orders/' + encodeURIComponent(token) + '/stream');
      eventSource.addEventListener('order_update', function (ev) {
        try {
          var parsed = JSON.parse(ev.data);
          if (parsed && parsed.order) renderTrackerOrder(parsed.order);
        } catch (_) {}
      });
    } catch (_) {}

    pollTimer = setInterval(async function () {
      try {
        var res = await fetch('/api/v1/public/orders/' + encodeURIComponent(token));
        if (res && res.ok) {
          var data = await res.json();
          if (data && data.order) renderTrackerOrder(data.order);
        }
      } catch (_) {}
    }, 4000);
  }

  async function compressProofFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read file')); };
      reader.onload = function () {
        var rawUrl = String(reader.result || '');
        if (file.size <= 220 * 1024 && (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp')) {
          resolve(rawUrl);
          return;
        }
        var img = new Image();
        img.onerror = function () { reject(new Error('Invalid image file')); };
        img.onload = function () {
          var maxW = 960;
          var scale = img.width > maxW ? maxW / img.width : 1;
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function wireEvents() {
    document.getElementById('btn-qr-theme-cycle')?.addEventListener('click', function () {
      if (window.FroseTheme) window.FroseTheme.cycleTheme();
    });

    document.getElementById('qr-phone-form')?.addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = document.getElementById('qr-entry-phone');
      var errEl = document.getElementById('qr-phone-error');
      var clean = validateTenDigitPhone(inp ? inp.value : '');
      if (!clean) {
        if (errEl) {
          errEl.textContent = 'Please enter a valid 10-digit Indian mobile number.';
          errEl.hidden = false;
        }
        return;
      }
      if (errEl) errEl.hidden = true;
      activePhone = clean;
      localStorage.setItem(PHONE_KEY, clean);
      renderMenuScreen();
    });

    document.getElementById('btn-qr-open-checkout')?.addEventListener('click', openCheckoutSheet);
    document.getElementById('btn-qr-close-checkout')?.addEventListener('click', function () {
      var sheet = document.getElementById('qr-checkout-sheet');
      if (sheet) sheet.hidden = true;
    });

    document.querySelectorAll('.qr-pay-mode-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.qr-pay-mode-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        paymentMethod = btn.getAttribute('data-pay-mode') || 'cash';
        updateCheckoutUpiView();
      });
    });

    document.getElementById('qr-split-cash-rupees')?.addEventListener('input', function (e) {
      var total = getCartTotalPaise();
      var cashVal = Math.round(Number(e.target.value || 0) * 100);
      splitCashPaise = Math.max(0, cashVal);
      splitUpiPaise = Math.max(0, total - splitCashPaise);
      var upiInp = document.getElementById('qr-split-upi-rupees');
      if (upiInp) upiInp.value = splitUpiPaise > 0 ? String(splitUpiPaise / 100) : '0';
      updateCheckoutUpiView();
    });

    document.getElementById('qr-split-upi-rupees')?.addEventListener('input', function (e) {
      var total = getCartTotalPaise();
      var upiVal = Math.round(Number(e.target.value || 0) * 100);
      splitUpiPaise = Math.max(0, upiVal);
      splitCashPaise = Math.max(0, total - splitUpiPaise);
      var cashInp = document.getElementById('qr-split-cash-rupees');
      if (cashInp) cashInp.value = splitCashPaise > 0 ? String(splitCashPaise / 100) : '0';
      updateCheckoutUpiView();
    });

    document.getElementById('qr-proof-file')?.addEventListener('change', async function (e) {
      var file = e.target.files && e.target.files[0];
      var statusEl = document.getElementById('qr-proof-status');
      if (!file) {
        proofBase64 = null;
        if (statusEl) statusEl.textContent = '';
        return;
      }
      try {
        if (statusEl) statusEl.textContent = 'Compressing proof...';
        proofBase64 = await compressProofFile(file);
        if (statusEl) statusEl.textContent = '✓ Payment proof attached';
      } catch (err) {
        proofBase64 = null;
        if (statusEl) statusEl.textContent = err.message || 'Invalid image';
      }
    });

    document.getElementById('btn-qr-submit-order')?.addEventListener('click', async function () {
      var btn = document.getElementById('btn-qr-submit-order');
      var errEl = document.getElementById('qr-checkout-error');
      if (errEl) errEl.hidden = true;

      var totalPaise = getCartTotalPaise();
      if (totalPaise <= 0) return;

      if (paymentMethod === 'split') {
        if (
          !Number.isSafeInteger(splitCashPaise) ||
          !Number.isSafeInteger(splitUpiPaise) ||
          splitCashPaise <= 0 ||
          splitUpiPaise <= 0 ||
          splitCashPaise + splitUpiPaise !== totalPaise
        ) {
          if (errEl) {
            errEl.textContent = 'Cash and UPI split must both be > ₹0 and equal ' + formatRupees(totalPaise);
            errEl.hidden = false;
          }
          return;
        }
      }

      var optPhoneInp = document.getElementById('qr-checkout-phone');
      var chosenPhone = activePhone || (optPhoneInp && optPhoneInp.value.trim() ? validateTenDigitPhone(optPhoneInp.value) : null);

      var itemsPayload = [];
      cart.forEach(function (entry) {
        itemsPayload.push({ menuItemId: entry.item.id, quantity: entry.quantity });
      });

      if (btn) btn.disabled = true;
      try {
        var res = await fetch('/api/v1/public/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-FROSE-CSRF': '1',
          },
          body: JSON.stringify({
            slug: slug,
            tableCode: stallData.orderContext && stallData.orderContext.tableCode ? stallData.orderContext.tableCode : null,
            customerPhone: chosenPhone || null,
            items: itemsPayload,
            paymentMethod: paymentMethod,
            ...(paymentMethod === 'split' ? { paymentSplitCashPaise: splitCashPaise, paymentSplitUpiPaise: splitUpiPaise } : {}),
            ...(proofBase64 ? { paymentProofBase64: proofBase64 } : {}),
          }),
        });
        var json = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          if (errEl) {
            errEl.textContent = json.message || 'Could not place order. Please try again.';
            errEl.hidden = false;
          }
          return;
        }

        document.getElementById('qr-checkout-sheet').hidden = true;
        cart.clear();
        proofBase64 = null;
        readyAlertPlayed = false;
        renderTrackerOrder(json.order);
        startOrderTracking(json.trackingToken);
      } catch (_) {
        if (errEl) {
          errEl.textContent = 'Network error. Please retry.';
          errEl.hidden = false;
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    document.getElementById('btn-qr-new-order')?.addEventListener('click', function () {
      localStorage.removeItem(TRACKING_KEY);
      activeTrackingToken = '';
      if (eventSource) {
        try { eventSource.close(); } catch (_) {}
        eventSource = null;
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      renderMenuScreen();
    });
  }

  async function init() {
    wireEvents();
    var splashPromise = new Promise(function (resolve) { setTimeout(resolve, 450); });
    var apiUrl = '/api/v1/public/stalls/' + encodeURIComponent(slug) + (tableQuery ? '?table=' + encodeURIComponent(tableQuery) : '');
    var fetchPromise = fetch(apiUrl).then(async function (res) {
      var data = await res.json().catch(function () { return {}; });
      return { ok: res.ok, data: data };
    }).catch(function () {
      return { ok: false, data: {} };
    });

    var results = await Promise.all([splashPromise, fetchPromise]);
    var resp = results[1];
    hideSplash();

    if (!resp.ok || !resp.data || !resp.data.available) {
      var titleEl = document.getElementById('qr-unavailable-title');
      var msgEl = document.getElementById('qr-unavailable-msg');
      if (resp.data && resp.data.paused) {
        if (titleEl) titleEl.textContent = (resp.data.stall?.businessName || 'Stall') + ' — Ordering Paused';
        if (msgEl) msgEl.textContent = 'QR self-ordering is temporarily paused during rush hour. Please place your order at the counter.';
      }
      showOnlyScreen('qr-unavailable-screen');
      return;
    }

    stallData = resp.data;
    document.title = stallData.stall.businessName + ' — FROSE Street';

    if (activeTrackingToken) {
      try {
        var trRes = await fetch('/api/v1/public/orders/' + encodeURIComponent(activeTrackingToken));
        if (trRes && trRes.ok) {
          var trJson = await trRes.json();
          if (trJson && trJson.order && trJson.order.status !== 'delivered' && trJson.order.status !== 'cancelled') {
            renderTrackerOrder(trJson.order);
            startOrderTracking(activeTrackingToken);
            return;
          }
        }
      } catch (_) {}
      localStorage.removeItem(TRACKING_KEY);
      activeTrackingToken = '';
    }

    var flags = stallData.stall.featureFlags || {};
    if (flags.qr_require_phone_on_entry && !activePhone) {
      var gateName = document.getElementById('qr-phone-stall-name');
      if (gateName) gateName.textContent = stallData.stall.businessName;
      showOnlyScreen('qr-phone-gate');
      return;
    }

    renderMenuScreen();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
