/**
 * FROSE Street — Unified Profile & Settings Hub (Phase 4: UX-05)
 * Renders cleanly into #settings-panel-root (in /billing unified workspace)
 * and keeps compatibility with #settings-modal on legacy hubs.
 */
(function () {
  'use strict';

  var currentVendor = null;
  var pairedDevices = [];
  var subscriptionStatus = null;
  var vendorTables = [];
  var GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  var FSSAI_REGEX = /^\d{14}$/;

  function toast(msg, variant) {
    if (window.FroseUI && typeof window.FroseUI.showToast === 'function') {
      window.FroseUI.showToast(msg, variant || 'success');
    }
  }

  function loadVendorFromStorage() {
    try {
      var raw = localStorage.getItem('frose_current_vendor');
      currentVendor = raw ? JSON.parse(raw) : {
        id: 'v-stall-default',
        businessName: 'FROSE Street Stall',
        ownerName: 'Stall Owner',
        phone: '',
        upiId: '',
        payeeName: 'FROSE Street Stall',
        taxMode: 'unregistered',
        gstin: '',
        fssaiNumber: '',
        gstRateBps: 0,
        stallAddress: '',
      };
    } catch (_) {
      currentVendor = {};
    }
  }

  async function hydrateVendorProfileFromServer() {
    try {
      if (!localStorage.getItem('frose_session_active')) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      var fn = window.froseApiFetch || fetch;
      var res = await fn('/api/v1/auth/me', { credentials: 'same-origin' });
      if (res && res.ok) {
        var profile = await res.json();
        if (profile && profile.id) {
          currentVendor = Object.assign({}, currentVendor || {}, profile);
          localStorage.setItem('frose_current_vendor', JSON.stringify(currentVendor));
          if (profile.upiId) {
            localStorage.setItem('frose_custom_upi_id', profile.upiId);
          } else {
            localStorage.removeItem('frose_custom_upi_id');
          }
          if (profile.payeeName) {
            localStorage.setItem('frose_custom_payee_name', profile.payeeName);
          }
          if (window.FroseIdbStore && typeof window.FroseIdbStore.setMeta === 'function') {
            await window.FroseIdbStore.setMeta('vendor_profile', {
              vendor_id: currentVendor.id,
              value: currentVendor,
            });
          }
        }
      }
      var devRes = await fn('/api/v1/devices', { credentials: 'same-origin' });
      if (devRes && devRes.ok) {
        var devJson = await devRes.json();
        if (Array.isArray(devJson.devices)) pairedDevices = devJson.devices;
      }
      var subRes = await fn('/api/v1/subscriptions/status', { credentials: 'same-origin' });
      if (subRes && subRes.ok) {
        subscriptionStatus = await subRes.json();
      }
      if (currentVendor && currentVendor.featureFlags && currentVendor.featureFlags.qr_self_ordering === true) {
        var tblRes = await fn('/api/v1/tables', { credentials: 'same-origin' });
        if (tblRes && tblRes.ok) {
          var tblJson = await tblRes.json();
          vendorTables = Array.isArray(tblJson.tables) ? tblJson.tables : [];
          currentVendor.qrOrderingPaused = Boolean(tblJson.qrOrderingPaused);
          if (tblJson.publicSlug) currentVendor.publicSlug = tblJson.publicSlug;
        }
      } else {
        vendorTables = [];
      }
    } catch (_) {}
  }

  function syncTaxModeFields() {
    var modeEl = document.getElementById('sett-tax-mode');
    var rateEl = document.getElementById('sett-gst-rate-bps');
    var gstinEl = document.getElementById('sett-gstin');
    if (!modeEl) return;
    var mode = modeEl.value || 'unregistered';
    if (rateEl) {
      if (mode !== 'regular') {
        rateEl.value = '0';
        rateEl.disabled = true;
      } else {
        rateEl.disabled = false;
        if (rateEl.value === '0') {
          rateEl.value = currentVendor && currentVendor.gstRateBps ? String(currentVendor.gstRateBps) : '500';
        }
      }
    }
    if (gstinEl) {
      gstinEl.required = mode === 'composition' || mode === 'regular';
    }
  }

  window.onTaxModeChange = syncTaxModeFields;

  function downloadBrandedStandeePng(opts) {
    if (!window.FroseQrLocal || typeof window.FroseQrLocal.toDataUrl !== 'function') {
      toast('QR generator unavailable', 'error');
      return;
    }
    var qrDataUrl = window.FroseQrLocal.toDataUrl(opts.url, 420);
    var img = new Image();
    img.onload = function () {
      var canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 860;
      var ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Obsidian background
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, 640, 860);

      // Emerald top accent bar
      ctx.fillStyle = '#10B981';
      ctx.fillRect(0, 0, 640, 18);

      // Brand wordmark
      ctx.fillStyle = '#10B981';
      ctx.font = '900 28px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FROSE STREET', 320, 74);

      // Stall name
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(String(opts.stallName || 'FROSE Stall').slice(0, 28), 320, 128);

      // White QR frame
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(100, 168, 440, 440, 24);
      } else {
        ctx.rect(100, 168, 440, 440);
      }
      ctx.fill();

      ctx.drawImage(img, 124, 192, 392, 392);

      // Headline & sublabel
      ctx.fillStyle = '#10B981';
      ctx.font = '900 34px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(String(opts.headline || 'SCAN TO ORDER'), 320, 680);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(String(opts.sublabel || 'Fast Mobile Self-Ordering'), 320, 725);

      ctx.fillStyle = '#64748B';
      ctx.font = '500 16px "JetBrains Mono", monospace';
      ctx.fillText(String(opts.url || '').slice(0, 48), 320, 795);

      var a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = opts.filename || 'frose-qr-standee.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('Branded QR Standee PNG downloaded', 'success');
    };
    img.src = qrDataUrl;
  }

  async function renderSettingsHub() {
    var root = document.getElementById('settings-panel-root');
    if (!root || !window.FroseSafeDom) return;
    var el = window.FroseSafeDom.el;
    var svgEl = window.FroseSafeDom.svgEl;
    var clear = window.FroseSafeDom.clear;
    var safeImageUrl = window.FroseSafeDom.safeImageUrl;
    clear(root);

    var v = currentVendor || {};
    var customQr = localStorage.getItem('frose_custom_scanner_qr');
    var safeQr = safeImageUrl(customQr);
    var activeTheme = window.FroseTheme ? window.FroseTheme.getTheme() : 'light';

    var pendingCount = 0;
    if (window.FroseIdbStore && typeof window.FroseIdbStore.getUnsyncedOutboxCount === 'function') {
      try {
        pendingCount = await window.FroseIdbStore.getUnsyncedOutboxCount(v.id);
      } catch (_) {}
    }

    var persisted = false;
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      try { persisted = await navigator.storage.persisted(); } catch (_) {}
    }

    var i18nRef = window.FroseI18n || null;
    var trSet = function (k, fb) {
      if (i18nRef && typeof i18nRef.t === 'function') {
        var out = i18nRef.t(k);
        if (out && out !== k) return out;
      }
      return fb;
    };

    root.appendChild(
      el('div', { style: 'margin-bottom: 14px;' }, [
        el('h2', { style: 'margin: 0; font-size: 20px; font-weight: 900;' }, trSet('settings.title', 'Settings & Stall Profile')),
        el('div', { style: 'font-size: 12.5px; color: var(--text-muted);' }, (v.businessName || 'Stall Counter') + (v.phone ? ' · +91 ' + v.phone : '')),
      ])
    );

    var stack = el('div', { class: 'pos-list-stack' });

    // 1. Stall Profile + 2. Tax & Compliance
    stack.appendChild(
      el('section', { class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 12px;' }, [
        el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, '1. Stall Profile & Tax Compliance'),
        el('div', { style: 'display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px;' }, [
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-business-name' }, 'Stall Business Name *'),
            el('input', { type: 'text', id: 'sett-business-name', class: 'saas-input', value: v.businessName || '' }),
          ]),
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-owner-name' }, 'Owner Name'),
            el('input', { type: 'text', id: 'sett-owner-name', class: 'saas-input', value: v.ownerName || '' }),
          ]),
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-phone' }, 'Registered Mobile'),
            el('input', { type: 'text', id: 'sett-phone', class: 'saas-input', value: v.phone ? '+91 ' + v.phone : '', readonly: true }),
          ]),
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-address' }, 'Stall Address (Prints on Receipt)'),
            el('input', { type: 'text', id: 'sett-address', class: 'saas-input', maxlength: 240, value: v.stallAddress || v.address || v.city || '' }),
          ]),
        ]),
        el('div', { style: 'display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px;' }, [
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-tax-mode' }, 'GST Registration Mode'),
            el('select', {
              id: 'sett-tax-mode',
              class: 'saas-select',
              value: v.taxMode || 'unregistered',
              on: { change: syncTaxModeFields },
            }, [
              el('option', { value: 'unregistered', selected: (v.taxMode || 'unregistered') === 'unregistered' }, 'Unregistered (Cash Memo)'),
              el('option', { value: 'composition', selected: v.taxMode === 'composition' }, 'GST Composition (Bill of Supply)'),
              el('option', { value: 'regular', selected: v.taxMode === 'regular' }, 'Regular GST (Tax Invoice)'),
            ]),
          ]),
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-gstin' }, '15-Char GSTIN'),
            el('input', { type: 'text', id: 'sett-gstin', class: 'saas-input', maxlength: 15, value: v.gstin || '', placeholder: 'e.g. 36AABCU9603R1ZM' }),
          ]),
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-gst-rate-bps' }, 'GST Rate Slab'),
            el('select', { id: 'sett-gst-rate-bps', class: 'saas-select' }, [
              el('option', { value: '500', selected: Number(v.gstRateBps ?? 500) === 500 }, '5% GST (2.5% + 2.5%)'),
              el('option', { value: '0', selected: Number(v.gstRateBps) === 0 }, '0% Exempt'),
              el('option', { value: '1200', selected: Number(v.gstRateBps) === 1200 }, '12% GST (6% + 6%)'),
              el('option', { value: '1800', selected: Number(v.gstRateBps) === 1800 }, '18% GST (9% + 9%)'),
            ]),
          ]),
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-fssai-number' }, '14-Digit FSSAI Number'),
            el('input', { type: 'text', id: 'sett-fssai-number', class: 'saas-input', maxlength: 14, inputmode: 'numeric', value: v.fssaiNumber || '', placeholder: '14-digit FSSAI' }),
          ]),
        ]),
        el('button', {
          type: 'button',
          id: 'btn-save-stall-profile',
          class: 'saas-btn saas-btn-primary',
          on: { click: window.saveStallProfile },
        }, 'Save Profile & Tax Compliance'),
      ])
    );

    // 3. UPI Payment QR & Multi-UPI Manager
    var upiList = Array.isArray(v.upiIds) ? v.upiIds : [];
    var effectiveUpiId = (v.upiId || (upiList.find(function (u) { return u.isDefault; }) || {}).upiId || '').trim();
    var effectivePayee = (v.payeeName || localStorage.getItem('frose_custom_payee_name') || v.businessName || 'Stall Counter').trim();
    var generatedQrUrl = '';
    if (!safeQr && effectiveUpiId && window.FroseQrLocal && typeof window.FroseQrLocal.toDataUrl === 'function') {
      try {
        var previewUri = 'upi://pay?pa=' + encodeURIComponent(effectiveUpiId) + '&pn=' + encodeURIComponent(effectivePayee) + '&cu=INR';
        generatedQrUrl = window.FroseQrLocal.toDataUrl(previewUri, 140);
      } catch (_) {}
    }

    var qrPreviewNode = safeQr
      ? el('img', { src: safeQr, alt: 'Custom UPI QR', style: 'width: 72px; height: 72px; object-fit: contain; border-radius: 10px;' })
      : (generatedQrUrl
        ? el('img', { id: 'sett-dynamic-qr-preview', src: generatedQrUrl, alt: 'UPI QR Preview', style: 'width: 72px; height: 72px; object-fit: contain; border-radius: 8px; image-rendering: pixelated;' })
        : svgEl('svg', { viewBox: '0 0 24 24', width: 32, height: 32, fill: 'none', stroke: '#64748B', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
            svgEl('rect', { x: 3, y: 3, width: 7, height: 7, rx: 1 }),
            svgEl('rect', { x: 14, y: 3, width: 7, height: 7, rx: 1 }),
            svgEl('rect', { x: 3, y: 14, width: 7, height: 7, rx: 1 }),
            svgEl('path', { d: 'M14 14h3v3h-3zM17 17h4v4h-4zM14 20h3' }),
          ]));

    var fileInput = el('input', {
      type: 'file',
      id: 'sett-scanner-file',
      accept: 'image/*',
      style: 'display: none;',
      on: { change: window.handleScannerImageUpload },
    });

    var savedUpiSelectorNode = null;
    if (upiList.length > 0) {
      var selectOptions = upiList.map(function (entry) {
        return el('option', {
          value: entry.id,
          selected: entry.isDefault || entry.upiId === effectiveUpiId,
        }, entry.upiId + (entry.isDefault ? ' (Active)' : ''));
      });
      var activeEntry = upiList.find(function (u) { return u.isDefault; }) || upiList[0];
      savedUpiSelectorNode = el('div', { class: 'saas-field' }, [
        el('label', { class: 'saas-label', for: 'sett-upi-select' }, 'Saved Counter UPI IDs'),
        el('div', { style: 'display: flex; gap: 8px; align-items: center;' }, [
          el('select', {
            id: 'sett-upi-select',
            class: 'saas-input',
            style: 'flex: 1;',
            on: { change: window.selectActiveUpiId },
          }, selectOptions),
          el('button', {
            type: 'button',
            id: 'btn-remove-upi-id',
            class: 'saas-btn saas-btn-danger',
            style: 'min-width: 44px; min-height: 44px; padding: 0 12px;',
            'aria-label': 'Remove selected UPI ID',
            on: { click: function () {
              var sel = document.getElementById('sett-upi-select');
              window.removeVendorUpiId(sel ? sel.value : (activeEntry && activeEntry.id));
            } },
          }, 'Remove'),
        ]),
      ]);
    }

    stack.appendChild(
      el('section', { class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 12px;' }, [
        el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, '2. UPI Payment QR (Manual Soundbox/App Confirmation)'),
        el('div', { style: 'display: flex; align-items: center; gap: 14px; background: var(--bg-subtle); padding: 12px; border-radius: var(--radius-md);' }, [
          el('div', { id: 'sett-qr-preview-box', style: 'width: 72px; height: 72px; border-radius: 10px; background: #FFF; display: flex; align-items: center; justify-content: center; flex-shrink: 0;' }, [qrPreviewNode]),
          el('div', { style: 'flex: 1; min-width: 0;' }, [
            el('div', { id: 'sett-qr-vpa-display', style: 'font-size: 13px; font-weight: 800;' }, effectiveUpiId ? 'VPA: ' + effectiveUpiId : 'Set up payment QR'),
            fileInput,
            el('button', {
              type: 'button',
              class: 'saas-btn saas-btn-secondary',
              style: 'margin-top: 6px; min-height: 44px;',
              on: { click: function () { fileInput.click(); } },
            }, 'Upload Counter QR Image'),
          ]),
        ]),
        savedUpiSelectorNode,
        el('div', { style: 'display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px;' }, [
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-upi-id' }, 'Add / Update Counter UPI VPA *'),
            el('input', { type: 'text', id: 'sett-upi-id', class: 'saas-input', value: effectiveUpiId, placeholder: 'e.g. stall@okaxis' }),
            el('div', { id: 'sett-upi-error', style: 'display: none; color: #ef4444; font-size: 12px; font-weight: 700; margin-top: 4px;' }),
          ]),
          el('div', { class: 'saas-field' }, [
            el('label', { class: 'saas-label', for: 'sett-payee-name' }, 'Payee Name'),
            el('input', { type: 'text', id: 'sett-payee-name', class: 'saas-input', value: effectivePayee }),
          ]),
        ]),
        el('button', {
          type: 'button',
          id: 'btn-save-upi-settings',
          class: 'saas-btn saas-btn-primary',
          on: { click: window.savePaymentScanner },
        }, 'Save UPI QR Settings'),
      ].filter(Boolean))
    );

    // 3B. SaaS Master Stall QR & Optional Dine-In Tables Manager (Feature-Flagged)
    var flags = v.featureFlags || {};
    if (flags.qr_self_ordering === true) {
      var publicSlug = v.publicSlug || 'stall';
      var masterUrl = window.location.origin + '/order/' + encodeURIComponent(publicSlug);
      var masterQrEl = window.FroseQrLocal && typeof window.FroseQrLocal.toSvgElement === 'function'
        ? window.FroseQrLocal.toSvgElement(masterUrl, 136)
        : el('div', {}, 'QR');
      var isPaused = Boolean(v.qrOrderingPaused);

      stack.appendChild(
        el('section', { id: 'sett-master-qr-card', class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 12px;' }, [
          el('div', { style: 'display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;' }, [
            el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, 'Master Stall QR (Parcel / Takeaway)'),
            el('span', {
              id: 'sett-qr-status-pill',
              class: 'saas-pill ' + (isPaused ? 'saas-pill-amber' : 'saas-pill-emerald'),
            }, isPaused ? 'PAUSED' : 'LIVE'),
          ]),
          el('div', { style: 'display: flex; align-items: center; gap: 14px; flex-wrap: wrap; background: var(--bg-subtle); padding: 12px; border-radius: var(--radius-md);' }, [
            el('div', { style: 'background: #FFF; padding: 8px; border-radius: 12px; border: 1px solid var(--border-subtle); flex-shrink: 0;' }, [masterQrEl]),
            el('div', { style: 'flex: 1; min-width: 200px; display: flex; flex-direction: column; gap: 8px;' }, [
              el('div', { style: 'font-size: 12.5px; color: var(--text-muted);' }, 'Customers scan this Master QR to browse your live menu and place Parcel / Takeaway orders.'),
              el('div', { id: 'sett-master-qr-url', style: 'font-family: "JetBrains Mono", monospace; font-size: 12px; font-weight: 700; word-break: break-all;' }, masterUrl),
              el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px;' }, [
                el('button', {
                  type: 'button',
                  id: 'btn-copy-master-qr',
                  class: 'saas-btn saas-btn-secondary',
                  style: 'min-height: 44px;',
                  on: {
                    click: async function () {
                      try {
                        await navigator.clipboard.writeText(masterUrl);
                        toast('Master QR link copied', 'success');
                      } catch (_) {
                        toast(masterUrl, 'info');
                      }
                    },
                  },
                }, 'Copy Link'),
                el('button', {
                  type: 'button',
                  id: 'btn-download-master-qr',
                  class: 'saas-btn saas-btn-primary',
                  style: 'min-height: 44px;',
                  on: {
                    click: function () {
                      downloadBrandedStandeePng({
                        url: masterUrl,
                        stallName: v.businessName || 'FROSE Stall',
                        headline: 'SCAN TO ORDER',
                        sublabel: 'Parcel / Takeaway Self-Ordering',
                        filename: publicSlug + '-standee-qr.png',
                      });
                    },
                  },
                }, 'Download Standee PNG'),
                el('button', {
                  type: 'button',
                  id: 'btn-toggle-qr-pause',
                  class: 'saas-btn ' + (isPaused ? 'saas-btn-primary' : 'saas-btn-secondary'),
                  style: 'min-height: 44px;',
                  on: {
                    click: async function () {
                      var fn = window.froseApiFetch || fetch;
                      var res = await fn('/api/v1/tables/qr-pause', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'same-origin',
                        body: JSON.stringify({ paused: !isPaused }),
                      });
                      if (res && res.ok) {
                        var j = await res.json();
                        currentVendor.qrOrderingPaused = Boolean(j.qrOrderingPaused);
                        localStorage.setItem('frose_current_vendor', JSON.stringify(currentVendor));
                        renderSettingsHub();
                        toast(currentVendor.qrOrderingPaused ? 'QR Ordering paused for rush hour' : 'QR Ordering resumed', 'success');
                      } else {
                        toast('Failed to toggle QR ordering', 'error');
                      }
                    },
                  },
                }, isPaused ? 'Resume QR Ordering' : 'Pause QR Ordering'),
              ]),
            ]),
          ]),
        ])
      );

      if (flags.qr_dine_in_tables === true) {
        var tableRows = vendorTables.length === 0
          ? [el('div', { style: 'font-size: 13px; color: var(--text-muted); padding: 8px 0;' }, 'No dine-in tables configured yet. Add a table or bulk-generate below.')]
          : vendorTables.map(function (tbl) {
              var tblUrl = masterUrl + '?table=' + encodeURIComponent(tbl.tableCode);
              return el('div', {
                'data-table-id': tbl.id,
                style: 'display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); background: var(--bg-subtle);',
              }, [
                el('div', { style: 'min-width: 140px;' }, [
                  el('div', { style: 'font-weight: 800; font-size: 14px;' }, tbl.label + ' (' + tbl.tableCode + ')'),
                  el('div', { style: 'font-size: 11.5px; color: var(--text-muted); font-family: "JetBrains Mono", monospace;' }, '/order/' + publicSlug + '?table=' + tbl.tableCode),
                ]),
                el('div', { style: 'display: flex; flex-wrap: wrap; gap: 6px; align-items: center;' }, [
                  el('button', {
                    type: 'button',
                    class: 'saas-btn saas-btn-secondary',
                    style: 'min-height: 44px; padding: 0 12px; font-size: 12.5px;',
                    on: {
                      click: function () {
                        downloadBrandedStandeePng({
                          url: tblUrl,
                          stallName: v.businessName || 'FROSE Stall',
                          headline: String(tbl.label || tbl.tableCode).toUpperCase() + ' — SCAN TO ORDER',
                          sublabel: 'Dine-In Table Ordering',
                          filename: publicSlug + '-' + tbl.tableCode.toLowerCase() + '-qr.png',
                        });
                      },
                    },
                  }, 'Download QR PNG'),
                  el('button', {
                    type: 'button',
                    class: 'saas-btn saas-btn-secondary',
                    style: 'min-height: 44px; padding: 0 12px; font-size: 12.5px;',
                    on: {
                      click: async function () {
                        var fn = window.froseApiFetch || fetch;
                        var res = await fn('/api/v1/tables/' + encodeURIComponent(tbl.id), {
                          method: 'PUT',
                          headers: { 'Content-Type': 'application/json' },
                          credentials: 'same-origin',
                          body: JSON.stringify({ isActive: !tbl.isActive }),
                        });
                        if (res && res.ok) {
                          await hydrateVendorProfileFromServer();
                          renderSettingsHub();
                          toast(tbl.isActive ? 'Table paused' : 'Table activated', 'success');
                        }
                      },
                    },
                  }, tbl.isActive ? 'Active' : 'Inactive'),
                  el('button', {
                    type: 'button',
                    class: 'saas-btn saas-btn-secondary',
                    style: 'min-height: 44px; padding: 0 12px; font-size: 12.5px; color: var(--accent-rose);',
                    on: {
                      click: async function () {
                        var fn = window.froseApiFetch || fetch;
                        var res = await fn('/api/v1/tables/' + encodeURIComponent(tbl.id), {
                          method: 'DELETE',
                          credentials: 'same-origin',
                        });
                        if (res && res.ok) {
                          await hydrateVendorProfileFromServer();
                          renderSettingsHub();
                          toast('Table deleted', 'success');
                        }
                      },
                    },
                  }, 'Delete'),
                ]),
              ]);
            });

        stack.appendChild(
          el('section', { id: 'sett-dinein-tables-card', class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 12px;' }, [
            el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, 'Dine-In Tables & Scanners'),
            el('div', { style: 'display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; align-items: end;' }, [
              el('div', { class: 'saas-field' }, [
                el('label', { class: 'saas-label', for: 'sett-table-code' }, 'Table Code'),
                el('input', { type: 'text', id: 'sett-table-code', class: 'saas-input', placeholder: 'e.g. T1' }),
              ]),
              el('div', { class: 'saas-field' }, [
                el('label', { class: 'saas-label', for: 'sett-table-label' }, 'Display Label'),
                el('input', { type: 'text', id: 'sett-table-label', class: 'saas-input', placeholder: 'e.g. Table 1' }),
              ]),
              el('button', {
                type: 'button',
                id: 'btn-add-single-table',
                class: 'saas-btn saas-btn-primary',
                style: 'min-height: 44px;',
                on: {
                  click: async function () {
                    var code = (document.getElementById('sett-table-code')?.value || '').trim();
                    var label = (document.getElementById('sett-table-label')?.value || '').trim();
                    if (!code || !label) { toast('Enter table code and label', 'error'); return; }
                    var fn = window.froseApiFetch || fetch;
                    var res = await fn('/api/v1/tables', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      credentials: 'same-origin',
                      body: JSON.stringify({ tableCode: code, label: label }),
                    });
                    if (res && res.ok) {
                      await hydrateVendorProfileFromServer();
                      renderSettingsHub();
                      toast('Table added', 'success');
                    } else {
                      var err = res ? await res.json().catch(function () { return {}; }) : {};
                      toast(err.message || 'Failed to add table', 'error');
                    }
                  },
                },
              }, '+ Add Table'),
            ]),
            el('div', { style: 'display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding-top: 8px; border-top: 1px solid var(--border-subtle);' }, [
              el('span', { style: 'font-size: 12.5px; font-weight: 700;' }, 'Quick Bulk Add:'),
              el('input', { type: 'number', id: 'sett-bulk-start', class: 'saas-input', value: '1', min: '1', max: '200', style: 'width: 72px;' }),
              el('span', {}, 'to'),
              el('input', { type: 'number', id: 'sett-bulk-end', class: 'saas-input', value: '5', min: '1', max: '200', style: 'width: 72px;' }),
              el('button', {
                type: 'button',
                id: 'btn-bulk-add-tables',
                class: 'saas-btn saas-btn-secondary',
                style: 'min-height: 44px;',
                on: {
                  click: async function () {
                    var s = Number(document.getElementById('sett-bulk-start')?.value || 1);
                    var e = Number(document.getElementById('sett-bulk-end')?.value || 5);
                    var fn = window.froseApiFetch || fetch;
                    var res = await fn('/api/v1/tables', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      credentials: 'same-origin',
                      body: JSON.stringify({ bulkStart: s, bulkEnd: e }),
                    });
                    if (res && res.ok) {
                      await hydrateVendorProfileFromServer();
                      renderSettingsHub();
                      toast('Tables created', 'success');
                    } else {
                      toast('Failed to bulk create tables', 'error');
                    }
                  },
                },
              }, 'Generate Tables'),
            ]),
            el('div', { id: 'sett-tables-list', style: 'display: flex; flex-direction: column; gap: 8px;' }, tableRows),
          ])
        );
      }
    }

    // 4. Appearance, Theme & Language
    var activeLang = window.FroseI18n ? window.FroseI18n.getLanguage() : 'en';
    var langPills = (window.FroseI18n ? window.FroseI18n.SUPPORTED_LANGS : [
      { code: 'en', nativeLabel: 'English' },
      { code: 'te', nativeLabel: 'తెలుగు' },
      { code: 'hi', nativeLabel: 'हिन्दी' },
      { code: 'ta', nativeLabel: 'தமிழ்' },
    ]).map(function (lang) {
      return el('button', {
        type: 'button',
        class: 'saas-seg-btn' + (activeLang === lang.code ? ' active' : ''),
        'data-lang-choice': lang.code,
        style: 'min-height: 44px;',
        on: {
          click: function () {
            if (window.FroseI18n) window.FroseI18n.setLanguage(lang.code);
            renderSettingsHub();
            toast('Language: ' + lang.nativeLabel, 'success');
          },
        },
      }, lang.nativeLabel);
    });

    var themeCards = [
      { id: 'light', label: 'Crisp Light', swatch: 'swatch-light' },
      { id: 'dark', label: 'Obsidian Dark', swatch: 'swatch-dark' },
      { id: 'sunlight', label: 'Sunlight Outdoor', swatch: 'swatch-sunlight' },
    ].map(function (t) {
      return el('button', {
        type: 'button',
        class: 'pos-theme-card' + (activeTheme === t.id ? ' active' : ''),
        'data-theme-choice': t.id,
        on: {
          click: function () {
            if (window.FroseTheme) window.FroseTheme.setTheme(t.id);
            renderSettingsHub();
            toast('Theme: ' + t.label, 'success');
          },
        },
      }, [
        el('span', { class: 'pos-theme-swatch ' + t.swatch }),
        el('span', {}, t.label),
      ]);
    });

    stack.appendChild(
      el('section', { class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 12px;' }, [
        el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, window.FroseI18n ? window.FroseI18n.t('settings.appearance_heading') : '3. Appearance & Theme'),
        el('div', { class: 'pos-theme-grid' }, themeCards),
        el('div', { style: 'padding-top: 8px; border-top: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 8px;' }, [
          el('div', { style: 'font-size: 13.5px; font-weight: 800;' }, window.FroseI18n ? window.FroseI18n.t('settings.language_heading') : 'Language / భాష / भाषा / மொழி'),
          el('div', { style: 'font-size: 12px; color: var(--text-muted);' }, window.FroseI18n ? window.FroseI18n.t('settings.language_sub') : 'Switch staff UI language across Billing, Kitchen & Packaging'),
          el('div', { class: 'saas-segmented', id: 'settings-language-selector', style: 'display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px;' }, langPills),
        ]),
      ])
    );

    // 5. Kitchen & Packaging Devices
    var devList = el('div', { class: 'pos-list-stack' });
    if (pairedDevices.length === 0) {
      devList.appendChild(el('div', { style: 'font-size: 13px; color: var(--text-muted);' }, 'No paired kitchen or packaging displays yet.'));
    } else {
      pairedDevices.forEach(function (d) {
        devList.appendChild(
          el('div', { class: 'pos-cart-row' }, [
            el('div', {}, [
              el('div', { style: 'font-size: 13.5px; font-weight: 800;' }, (d.deviceName || d.device_name || 'Display') + ' (' + String(d.role || '').toUpperCase() + ')'),
              el('div', { style: 'font-size: 11.5px; color: var(--text-muted);' }, d.isActive !== false ? 'Active' : 'Revoked'),
            ]),
            el('button', {
              type: 'button',
              class: 'saas-btn saas-btn-danger',
              style: 'min-height: 44px; padding: 0 12px;',
              on: { click: function () { revokePairedDevice(d.id); } },
            }, 'Revoke'),
          ])
        );
      });
    }

    stack.appendChild(
      el('section', { class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 12px;' }, [
        el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, '4. Kitchen & Packaging Displays'),
        el('div', { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 10px;' }, [
          el('button', {
            type: 'button',
            id: 'btn-pair-kitchen-qr',
            class: 'saas-btn saas-btn-secondary',
            on: { click: function () { openPairingModal('cook'); } },
          }, [
            svgEl('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
              svgEl('rect', { x: 2, y: 3, width: 20, height: 14, rx: 2 }),
              svgEl('line', { x1: 8, y1: 21, x2: 16, y2: 21 }),
              svgEl('line', { x1: 12, y1: 17, x2: 12, y2: 21 }),
            ]),
            el('span', {}, 'Pair Kitchen QR'),
          ]),
          el('button', {
            type: 'button',
            id: 'btn-pair-packer-qr',
            class: 'saas-btn saas-btn-secondary',
            on: { click: function () { openPairingModal('packer'); } },
          }, [
            svgEl('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
              svgEl('path', { d: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z' }),
            ]),
            el('span', {}, 'Pair Packaging QR'),
          ]),
        ]),
        devList,
      ])
    );

    // 6. Security & Staff PIN + 4-6 Digit Owner Authorization PIN
    var wrapPwd = window.FroseSafeDom.wrapPasswordInput;
    var pinInput = el('input', {
      type: 'password',
      id: 'sett-staff-pin',
      class: 'saas-input tabular-nums',
      maxlength: 6,
      inputmode: 'numeric',
      placeholder: '4-6 digit terminal lock PIN',
    });

    var ownerPinInput = el('input', {
      type: 'password',
      id: 'sett-owner-pin',
      class: 'saas-input tabular-nums',
      maxlength: 6,
      inputmode: 'numeric',
      placeholder: v.hasOwnerPin ? 'New 4-6 digit Owner PIN' : 'Set 4-6 digit Owner PIN',
    });
    var ownerPinConfirmInput = el('input', {
      type: 'password',
      id: 'sett-owner-pin-confirm',
      class: 'saas-input tabular-nums',
      maxlength: 6,
      inputmode: 'numeric',
      placeholder: 'Confirm 4-6 digit Owner PIN',
    });
    var ownerPinAuthInput = el('input', {
      type: 'password',
      id: 'sett-owner-pin-auth',
      class: 'saas-input',
      placeholder: 'Current Owner PIN or Account Password',
    });
    var ownerPinErrorEl = el('div', {
      id: 'sett-owner-pin-error',
      role: 'alert',
      style: 'display: none; color: #ef4444; font-size: 12.5px; font-weight: 700;',
    });

    stack.appendChild(
      el('section', { class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 12px;' }, [
        el('div', { style: 'display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;' }, [
          el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, '5. Security & Owner PIN'),
          el('span', {
            id: 'settings-owner-pin-pill',
            class: 'saas-pill ' + (v.hasOwnerPin ? 'saas-pill-emerald' : 'saas-pill-amber'),
          }, v.hasOwnerPin ? 'Owner PIN Configured' : 'Owner PIN Not Set'),
        ]),
        el('div', { style: 'font-size: 12.5px; color: var(--text-muted);' }, 'Owner Authorization PIN protects editing/deleting expenses and adjusting Net Profit.'),
        v.hasOwnerPin ? el('div', { class: 'saas-field' }, [
          el('label', { class: 'saas-label', for: 'sett-owner-pin-auth' }, 'Current Owner PIN or Account Password *'),
          wrapPwd ? wrapPwd(ownerPinAuthInput, { noun: 'current PIN' }) : ownerPinAuthInput,
        ]) : null,
        el('div', { class: 'saas-field' }, [
          el('label', { class: 'saas-label', for: 'sett-owner-pin' }, v.hasOwnerPin ? 'New Owner PIN (4-6 digits) *' : 'Create Owner PIN (4-6 digits) *'),
          wrapPwd ? wrapPwd(ownerPinInput, { noun: 'PIN' }) : ownerPinInput,
        ]),
        el('div', { class: 'saas-field' }, [
          el('label', { class: 'saas-label', for: 'sett-owner-pin-confirm' }, 'Confirm Owner PIN *'),
          wrapPwd ? wrapPwd(ownerPinConfirmInput, { noun: 'confirm PIN' }) : ownerPinConfirmInput,
        ]),
        ownerPinErrorEl,
        el('button', {
          type: 'button',
          id: 'btn-save-owner-pin',
          class: 'saas-btn saas-btn-primary',
          on: {
            click: async function () {
              ownerPinErrorEl.style.display = 'none';
              ownerPinErrorEl.textContent = '';
              var pin = String(ownerPinInput.value || '').trim();
              var confirmPin = String(ownerPinConfirmInput.value || '').trim();
              if (!/^\d{4,6}$/.test(pin)) {
                ownerPinErrorEl.textContent = 'Enter a 4 to 6 digit numeric Owner PIN.';
                ownerPinErrorEl.style.display = 'block';
                toast('Enter a 4 to 6 digit numeric Owner PIN', 'warning');
                return;
              }
              if (pin !== confirmPin) {
                ownerPinErrorEl.textContent = 'New PIN and Confirm PIN do not match.';
                ownerPinErrorEl.style.display = 'block';
                toast('PINs do not match', 'warning');
                return;
              }
              var payload = { pin: pin };
              if (v.hasOwnerPin) {
                var authVal = String(ownerPinAuthInput.value || '').trim();
                if (!authVal) {
                  ownerPinErrorEl.textContent = 'Enter your current Owner PIN or account password.';
                  ownerPinErrorEl.style.display = 'block';
                  toast('Enter current Owner PIN or account password', 'warning');
                  return;
                }
                if (/^\d{4,6}$/.test(authVal)) payload.currentPin = authVal;
                else payload.accountPassword = authVal;
              }
              try {
                var fn = window.froseApiFetch || fetch;
                var res = await fn('/api/v1/auth/owner-pin', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
                  body: JSON.stringify(payload),
                });
                var data = await res.json().catch(function () { return {}; });
                if (res && res.ok) {
                  currentVendor = Object.assign({}, currentVendor || {}, { hasOwnerPin: true });
                  localStorage.setItem('frose_current_vendor', JSON.stringify(currentVendor));
                  ownerPinInput.value = '';
                  ownerPinConfirmInput.value = '';
                  ownerPinAuthInput.value = '';
                  toast('Owner PIN saved', 'success');
                  renderSettingsHub();
                } else {
                  if (data && data.code === 'CURRENT_AUTH_REQUIRED') {
                    currentVendor = Object.assign({}, currentVendor || {}, { hasOwnerPin: true });
                    localStorage.setItem('frose_current_vendor', JSON.stringify(currentVendor));
                    renderSettingsHub();
                  }
                  var errMsg = data?.error?.message || data?.detail || data?.message || 'Could not update Owner PIN';
                  ownerPinErrorEl.textContent = errMsg;
                  ownerPinErrorEl.style.display = 'block';
                  toast(errMsg, 'danger');
                }
              } catch (_) {
                ownerPinErrorEl.textContent = 'Network error updating Owner PIN';
                ownerPinErrorEl.style.display = 'block';
                toast('Network error updating Owner PIN', 'danger');
              }
            },
          },
        }, v.hasOwnerPin ? 'Change Owner PIN' : 'Set Owner PIN'),
        el('div', { style: 'padding-top: 8px; border-top: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 8px;' }, [
          el('label', { class: 'saas-label', for: 'sett-staff-pin' }, 'Offline Terminal Quick PIN'),
          el('div', { style: 'display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: center;' }, [
            wrapPwd ? wrapPwd(pinInput, { noun: 'Quick PIN' }) : pinInput,
            el('button', {
              type: 'button',
              id: 'btn-save-staff-pin',
              class: 'saas-btn saas-btn-slate',
              on: {
                click: async function () {
                  var pin = String(pinInput.value || '').trim();
                  if (!/^\d{4,6}$/.test(pin)) {
                    toast('Enter a 4 to 6 digit numeric PIN', 'warning');
                    return;
                  }
                  try {
                    var fn = window.froseApiFetch || fetch;
                    var res = await fn('/api/v1/auth/setup-pin', {
                      method: 'POST',
                      credentials: 'same-origin',
                      headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
                      body: JSON.stringify({ pin: pin }),
                    });
                    if (res && res.ok) {
                      pinInput.value = '';
                      toast('Terminal PIN updated', 'success');
                    } else {
                      var errD = await res.json().catch(function () { return {}; });
                      toast(errD?.error?.message || errD?.detail || errD?.message || 'Could not update PIN', 'danger');
                    }
                  } catch (_) {
                    toast('Network error updating PIN', 'danger');
                  }
                },
              },
            }, 'Update PIN'),
          ]),
        ]),
      ].filter(Boolean))
    );

    // 6. Subscription & Plan Status
    var sub = subscriptionStatus || {
      plan: v.edition || 'cloud',
      status: v.subscriptionStatus || 'trial_active',
      daysRemaining: null,
      periodEnd: v.subscriptionExpiresAt ? String(v.subscriptionExpiresAt).slice(0, 10) : null,
      isReadOnly: false,
    };
    var subDays = typeof sub.daysRemaining === 'number' ? sub.daysRemaining : null;
    var subBadgeCls = 'saas-pill-emerald';
    var subStatusLabel = 'Active';
    if (sub.isReadOnly || sub.status === 'expired_readonly') {
      subBadgeCls = 'saas-pill-rose';
      subStatusLabel = 'Expired (Read-Only)';
    } else if (sub.status === 'grace_period') {
      subBadgeCls = 'saas-pill-rose';
      subStatusLabel = 'Grace Period';
    } else if (sub.status === 'trial_expiring' || (subDays !== null && subDays <= 3)) {
      subBadgeCls = 'saas-pill-amber';
      subStatusLabel = 'Expiring Soon';
    } else if (sub.status === 'trial_active') {
      subStatusLabel = '14-Day Free Trial';
    }
    var planLabel = sub.plan === 'local' ? 'Local Offline Edition' : 'Cloud Sync + Analytics';

    stack.appendChild(
      el('section', { id: 'settings-subscription-card', class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 10px;' }, [
        el('div', { style: 'display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;' }, [
          el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, trSet('settings.subscription_heading', '6. Subscription & Plan Status')),
          el('span', { class: 'saas-pill ' + subBadgeCls, id: 'settings-sub-status-pill' }, subStatusLabel),
        ]),
        el('div', { class: 'pos-summary-box' }, [
          el('div', { class: 'pos-summary-line' }, [
            el('span', {}, 'Plan Edition'),
            el('span', { style: 'font-weight: 800; color: var(--text-primary);' }, planLabel),
          ]),
          el('div', { class: 'pos-summary-line' }, [
            el('span', {}, 'Days Remaining'),
            el('span', { class: 'tabular-nums', style: 'font-weight: 800; color: var(--text-primary);' }, subDays !== null ? String(Math.max(0, subDays)) + ' days' : 'Synced when online'),
          ]),
          sub.periodEnd ? el('div', { class: 'pos-summary-line' }, [
            el('span', {}, 'Valid Through (IST)'),
            el('span', { class: 'tabular-nums' }, String(sub.periodEnd).slice(0, 10)),
          ]) : null,
        ]),
        el('button', {
          type: 'button',
          class: 'saas-btn saas-btn-secondary',
          style: 'min-height: 44px;',
          on: {
            click: function () {
              if (typeof window.contactSuperAdminWhatsApp === 'function') {
                window.contactSuperAdminWhatsApp();
              } else {
                toast('Contact FROSE Street support to renew or upgrade plan', 'success');
              }
            },
          },
        }, 'Renew / Upgrade Plan'),
      ])
    );

    // 7. System, App Updates, Offline Health & Safe Logout
    var updater = window.FrosePwaUpdater || null;
    var verInfo = updater && typeof updater.getVersionInfo === 'function' ? updater.getVersionInfo() : null;
    var verText = updater && typeof updater.formatVersionLabel === 'function'
      ? updater.formatVersionLabel(verInfo)
      : 'v1.0.0';
    var hasWaitingUpdate = Boolean(updater && typeof updater.hasWaitingUpdate === 'function' && updater.hasWaitingUpdate());
    var i18n = window.FroseI18n || null;
    var tr = function (k, fb) {
      if (i18n && typeof i18n.t === 'function') {
        var val = i18n.t(k);
        if (val && val !== k) return val;
      }
      return fb;
    };

    var appVersionEl = el('span', { id: 'settings-app-version', class: 'tabular-nums' }, verText);
    var updateReadyBadge = el(
      'span',
      {
        id: 'settings-update-badge',
        class: 'saas-pill saas-pill-emerald',
        style: hasWaitingUpdate ? '' : 'display: none;',
      },
      tr('pwa.update_ready', 'Update ready')
    );

    var btnCheckUpdates = el(
      'button',
      {
        type: 'button',
        id: 'btn-settings-check-updates',
        class: 'saas-btn saas-btn-secondary',
        style: 'min-height: 44px;',
        on: {
          click: async function () {
            if (!window.FrosePwaUpdater || typeof window.FrosePwaUpdater.checkForUpdates !== 'function') {
              toast(tr('pwa.latest_version', "You're on the latest version"), 'success');
              return;
            }
            btnCheckUpdates.disabled = true;
            btnCheckUpdates.textContent = tr('pwa.checking', 'Checking...');
            try {
              var result = await window.FrosePwaUpdater.checkForUpdates({ manual: true });
              var latest = window.FrosePwaUpdater.getVersionInfo();
              if (latest) {
                appVersionEl.textContent = window.FrosePwaUpdater.formatVersionLabel(latest);
              }
              if (result && result.status === 'update-ready') {
                updateReadyBadge.style.display = '';
                btnUpdateNow.style.display = '';
              }
            } finally {
              btnCheckUpdates.disabled = false;
              btnCheckUpdates.textContent = tr('pwa.check_updates', 'Check for Updates');
            }
          },
        },
      },
      tr('pwa.check_updates', 'Check for Updates')
    );

    var btnUpdateNow = el(
      'button',
      {
        type: 'button',
        id: 'btn-settings-update-now',
        class: 'saas-btn saas-btn-primary',
        style: hasWaitingUpdate ? 'min-height: 44px;' : 'min-height: 44px; display: none;',
        on: {
          click: function () {
            if (window.FrosePwaUpdater && typeof window.FrosePwaUpdater.applyUpdate === 'function') {
              window.FrosePwaUpdater.applyUpdate();
            }
          },
        },
      },
      tr('pwa.update_now', 'Update Now')
    );

    stack.appendChild(
      el('section', { class: 'saas-card', style: 'display: flex; flex-direction: column; gap: 12px;' }, [
        el('div', { style: 'display: flex; align-items: center; justify-content: space-between; gap: 8px;' }, [
          el('h3', { style: 'margin: 0; font-size: 16px; font-weight: 800;' }, '6. System & Offline Health'),
          updateReadyBadge,
        ]),
        el('div', { class: 'pos-summary-box' }, [
          el('div', { class: 'pos-summary-line' }, [el('span', {}, 'Queued Offline Orders'), el('span', {}, String(pendingCount))]),
          el('div', { class: 'pos-summary-line' }, [el('span', {}, 'Persistent Storage'), el('span', {}, persisted ? 'Granted' : 'Standard')]),
          el('div', { class: 'pos-summary-line' }, [el('span', {}, tr('pwa.app_version', 'App Version')), appVersionEl]),
        ]),
        el('div', { style: 'display: grid; grid-template-columns: 1fr; gap: 8px;' }, [
          btnCheckUpdates,
          btnUpdateNow,
        ]),
        el('div', { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 10px;' }, [
          el('button', {
            type: 'button',
            id: 'btn-settings-sync-now',
            class: 'saas-btn saas-btn-secondary',
            on: { click: window.forceCloudSync },
          }, [
            svgEl('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
              svgEl('polyline', { points: '23 4 23 10 17 10' }),
              svgEl('polyline', { points: '1 20 1 14 7 14' }),
              svgEl('path', { d: 'M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15' }),
            ]),
            el('span', {}, 'Sync Now'),
          ]),
          el('button', {
            type: 'button',
            id: 'btn-settings-logout',
            class: 'saas-btn saas-btn-danger',
            on: { click: function () { if (window.handleLogout) window.handleLogout(); } },
          }, [
            svgEl('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
              svgEl('path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }),
              svgEl('polyline', { points: '16 17 21 12 16 7' }),
              svgEl('line', { x1: 21, y1: 12, x2: 9, y2: 12 }),
            ]),
            el('span', {}, 'Sign Out'),
          ]),
        ]),
      ])
    );

    root.appendChild(stack);
    syncTaxModeFields();
  }

  async function openPairingModal(role) {
    var body = document.getElementById('device-pairing-sheet-body');
    if (!body || !window.FroseSafeDom) return;
    var el = window.FroseSafeDom.el;
    var clear = window.FroseSafeDom.clear;
    clear(body);
    body.appendChild(el('div', { class: 'saas-skeleton' }));
    if (window.FroseUI) window.FroseUI.openSheet('device-pairing-sheet');

    try {
      var fn = window.froseApiFetch || fetch;
      var res = await fn('/api/v1/devices/pairing-token', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
        body: JSON.stringify({ role: role, deviceName: role === 'cook' ? 'Kitchen Display' : 'Packaging Board' }),
      });
      var data = await res.json().catch(function () { return {}; });
      clear(body);
      if (!res || !res.ok || !data.pairingToken) {
        body.appendChild(el('p', { style: 'color: var(--accent-rose);' }, data?.error?.message || 'Could not generate pairing QR'));
        return;
      }
      var targetPage = role === 'packer' ? '/packaging.html' : '/kitchen.html';
      var pairUrl = window.location.origin + targetPage + '?pair=' + encodeURIComponent(data.pairingToken);
      var qrDataUrl = window.FroseQrLocal ? window.FroseQrLocal.toDataUrl(pairUrl, 220) : '';
      var qrVisual = qrDataUrl
        ? el('img', { src: qrDataUrl, alt: 'Device Pairing QR', style: 'width: 190px; height: 190px; border-radius: 12px; background: #FFF; padding: 8px; image-rendering: pixelated;' })
        : (window.FroseQrLocal ? window.FroseQrLocal.toSvgElement(pairUrl, 190) : el('div', {}, 'QR ready'));

      var countdownEl = el('div', { id: 'pairing-qr-countdown', style: 'font-size: 12px; font-weight: 700; color: var(--text-muted);' }, 'Expires in 05:00');
      var remainingSec = Number(data.expiresInSeconds || 300);
      if (window.__frosePairingTimer) clearInterval(window.__frosePairingTimer);
      window.__frosePairingTimer = setInterval(function () {
        if (!document.body.contains(countdownEl)) {
          clearInterval(window.__frosePairingTimer);
          window.__frosePairingTimer = null;
          return;
        }
        remainingSec = Math.max(0, remainingSec - 1);
        var mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
        var secs = String(remainingSec % 60).padStart(2, '0');
        countdownEl.textContent = remainingSec > 0 ? ('Expires in ' + mins + ':' + secs) : 'QR Expired — Generate a new QR';
        if (remainingSec === 0) {
          countdownEl.style.color = 'var(--accent-rose)';
          clearInterval(window.__frosePairingTimer);
          window.__frosePairingTimer = null;
        }
      }, 1000);

      body.appendChild(
        el('div', { style: 'text-align: center; display: flex; flex-direction: column; gap: 12px; align-items: center;' }, [
          el('div', { style: 'font-size: 13px; color: var(--text-muted);' }, 'Scan on your ' + (role === 'cook' ? 'Kitchen' : 'Packaging') + ' phone (single-use):'),
          qrVisual,
          countdownEl,
          el('button', {
            type: 'button',
            id: 'btn-copy-pairing-link',
            'data-pair-url': pairUrl,
            class: 'saas-btn saas-btn-secondary saas-btn-block',
            style: 'min-height: 44px;',
            on: {
              click: async function () {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                  await navigator.clipboard.writeText(pairUrl);
                  toast('Pairing link copied', 'success');
                }
              },
            },
          }, 'Copy Pairing Link'),
        ])
      );
    } catch (_) {
      clear(body);
      body.appendChild(el('p', { style: 'color: var(--accent-rose);' }, 'Network error generating pairing QR'));
    }
  }

  async function revokePairedDevice(deviceId) {
    try {
      var fn = window.froseApiFetch || fetch;
      var res = await fn('/api/v1/devices/' + deviceId, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-FROSE-CSRF': '1' },
      });
      if (res && res.ok) {
        pairedDevices = pairedDevices.filter(function (d) { return d.id !== deviceId; });
        toast('Device revoked', 'success');
        renderSettingsHub();
      }
    } catch (_) {
      toast('Failed to revoke device', 'danger');
    }
  }

  window.saveStallProfile = async function () {
    var bName = document.getElementById('sett-business-name')?.value.trim();
    var oName = document.getElementById('sett-owner-name')?.value.trim();
    var addr = document.getElementById('sett-address')?.value.trim() || '';
    var taxMode = document.getElementById('sett-tax-mode')?.value || 'unregistered';
    var gstinRaw = document.getElementById('sett-gstin')?.value.trim().toUpperCase() || '';
    var fssaiRaw = document.getElementById('sett-fssai-number')?.value.trim() || '';
    var gstRateRaw = parseInt(document.getElementById('sett-gst-rate-bps')?.value || '0', 10);

    if (!bName) {
      toast('Business name is required', 'warning');
      return;
    }
    if ((taxMode === 'composition' || taxMode === 'regular') && !gstinRaw) {
      toast('15-char GSTIN required for Composition/Regular mode', 'warning');
      return;
    }
    if (gstinRaw && !GSTIN_REGEX.test(gstinRaw)) {
      toast('Invalid 15-character GSTIN format', 'danger');
      return;
    }
    if (fssaiRaw && !FSSAI_REGEX.test(fssaiRaw)) {
      toast('FSSAI number must be 14 digits', 'danger');
      return;
    }

    var effectiveGstRateBps = taxMode === 'regular' && [0, 500, 1200, 1800].includes(gstRateRaw) ? gstRateRaw : 0;
    var payload = {
      businessName: bName,
      ownerName: oName || undefined,
      stallAddress: addr || null,
      taxMode: taxMode,
      gstin: gstinRaw || null,
      fssaiNumber: fssaiRaw || null,
      gstRateBps: effectiveGstRateBps,
    };

    if (localStorage.getItem('frose_session_active') && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        var fn = window.froseApiFetch || fetch;
        var res = await fn('/api/v1/auth/profile', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
          body: JSON.stringify(payload),
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          toast(data?.error?.message || data?.message || 'Failed to save profile', 'danger');
          return;
        }
        if (data && data.vendor) {
          currentVendor = Object.assign({}, currentVendor || {}, data.vendor);
        }
      } catch (_) {
        toast('Offline: saved locally', 'warning');
      }
    }

    currentVendor = currentVendor || {};
    currentVendor.businessName = bName;
    if (oName) currentVendor.ownerName = oName;
    currentVendor.address = addr;
    currentVendor.stallAddress = addr || null;
    currentVendor.taxMode = taxMode;
    currentVendor.gstin = gstinRaw || null;
    currentVendor.fssaiNumber = fssaiRaw || null;
    currentVendor.gstRateBps = effectiveGstRateBps;

    localStorage.setItem('frose_current_vendor', JSON.stringify(currentVendor));
    if (window.FroseIdbStore && currentVendor.id && typeof window.FroseIdbStore.setMeta === 'function') {
      try {
        await window.FroseIdbStore.setMeta('vendor_profile', {
          vendor_id: currentVendor.id,
          value: currentVendor,
        });
      } catch (_) {}
    }
    if (window.__FROSE_WORKSPACE__ && window.__FROSE_WORKSPACE__.refreshProfileUI) {
      window.__FROSE_WORKSPACE__.refreshProfileUI();
    }
    renderSettingsHub();
    toast('Stall profile & compliance saved', 'success');
  };

  function syncLegacyIndexUpiDom() {
    var v = currentVendor || {};
    var upiEl = document.getElementById('sett-upi-id');
    var payeeEl = document.getElementById('sett-payee-name');
    var vpaDisplay = document.getElementById('sett-qr-vpa-display');
    if (upiEl && document.activeElement !== upiEl) {
      upiEl.value = v.upiId || '';
    }
    if (payeeEl && document.activeElement !== payeeEl) {
      payeeEl.value = v.payeeName || v.businessName || '';
    }
    if (vpaDisplay) {
      vpaDisplay.textContent = v.upiId ? 'VPA: ' + v.upiId : 'Set up payment QR';
    }
  }

  async function persistVendorUpiState(nextVendor) {
    currentVendor = Object.assign({}, currentVendor || {}, nextVendor || {});
    localStorage.setItem('frose_current_vendor', JSON.stringify(currentVendor));
    if (currentVendor.upiId) {
      localStorage.setItem('frose_custom_upi_id', currentVendor.upiId);
    } else {
      localStorage.removeItem('frose_custom_upi_id');
    }
    if (currentVendor.payeeName) {
      localStorage.setItem('frose_custom_payee_name', currentVendor.payeeName);
    } else {
      localStorage.removeItem('frose_custom_payee_name');
    }
    if (window.FroseIdbStore && currentVendor.id && typeof window.FroseIdbStore.setMeta === 'function') {
      try {
        await window.FroseIdbStore.setMeta('vendor_profile', {
          vendor_id: currentVendor.id,
          value: currentVendor,
        });
      } catch (_) {}
    }
    syncLegacyIndexUpiDom();
    await renderSettingsHub();
  }

  window.selectActiveUpiId = async function (e) {
    var entryId = e && e.target ? e.target.value : '';
    if (!entryId) return;
    if (localStorage.getItem('frose_session_active') && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        var fn = window.froseApiFetch || fetch;
        var res = await fn('/api/v1/auth/upi-ids/' + encodeURIComponent(entryId), {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
          body: JSON.stringify({ isDefault: true }),
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          toast(data?.error?.message || data?.message || 'Failed to switch UPI ID', 'danger');
          return;
        }
        await persistVendorUpiState({ upiId: data.upiId, upiIds: data.upiIds });
        toast('Active UPI ID set to ' + data.upiId, 'success');
      } catch (_) {
        toast('Network error switching UPI ID', 'danger');
      }
    }
  };

  window.removeVendorUpiId = async function (entryId) {
    if (!entryId) return;
    if (localStorage.getItem('frose_session_active') && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        var fn = window.froseApiFetch || fetch;
        var res = await fn('/api/v1/auth/upi-ids/' + encodeURIComponent(entryId), {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'X-FROSE-CSRF': '1' },
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          toast(data?.error?.message || data?.message || 'Failed to remove UPI ID', 'danger');
          return;
        }
        await persistVendorUpiState({ upiId: data.upiId, upiIds: data.upiIds });
        toast('UPI ID removed', 'success');
      } catch (_) {
        toast('Network error removing UPI ID', 'danger');
      }
    }
  };

  window.savePaymentScanner = async function () {
    var upiId = (document.getElementById('sett-upi-id')?.value || '').trim();
    var payee = (document.getElementById('sett-payee-name')?.value || '').trim();
    var errEl = document.getElementById('sett-upi-error');
    if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }
    var vpaRegex = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
    if (!upiId || !vpaRegex.test(upiId)) {
      var msg = 'Enter a valid UPI ID (e.g. stall@okaxis)';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
      toast(msg, 'warning');
      return;
    }

    var saveBtn = document.getElementById('btn-save-upi-settings');
    if (saveBtn) {
      if (saveBtn.disabled) return;
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
    }

    try {
      var serverState = { upiId: upiId };
      if (payee) serverState.payeeName = payee;

      if (localStorage.getItem('frose_session_active') && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        var fn = window.froseApiFetch || fetch;
        var res = await fn('/api/v1/auth/upi-ids', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
          body: JSON.stringify({
            upiId: upiId,
            setDefault: true,
          }),
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          var errMsg = data?.error?.message || data?.message || 'Failed to save UPI ID';
          if (errEl) { errEl.textContent = errMsg; errEl.style.display = 'block'; }
          toast(errMsg, 'danger');
          return;
        }
        serverState.upiId = data.upiId || upiId;
        serverState.upiIds = Array.isArray(data.upiIds) ? data.upiIds : [];

        if (payee) {
          var pRes = await fn('/api/v1/auth/profile', {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
            body: JSON.stringify({ payeeName: payee }),
          });
          if (pRes && pRes.ok) {
            var pData = await pRes.json().catch(function () { return {}; });
            if (pData && pData.vendor) {
              serverState = Object.assign({}, pData.vendor, serverState);
            }
          }
        }
      }

      await persistVendorUpiState(serverState);
      toast('UPI QR settings saved', 'success');
    } catch (_) {
      toast('Network error saving UPI settings', 'danger');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save UPI QR Settings';
      }
    }
  };

  window.handleScannerImageUpload = function (event) {
    var file = event.target?.files?.[0];
    if (!file || !file.type.startsWith('image/')) {
      toast('Select a valid image file', 'warning');
      return;
    }
    var reader = new FileReader();
    reader.onload = function (e) {
      localStorage.setItem('frose_custom_scanner_qr', e.target.result);
      renderSettingsHub();
      toast('Custom UPI QR image saved', 'success');
    };
    reader.readAsDataURL(file);
  };

  window.forceCloudSync = async function () {
    var engine = window.__FROSE_SYNC_ENGINE__;
    if (engine && typeof engine.flushOutbox === 'function') {
      var res = await engine.flushOutbox({ force: true });
      var snap = await engine.getStatusSnapshot();
      toast('Sync: ' + res.synced + ' synced, ' + snap.pendingCount + ' pending', 'success');
      renderSettingsHub();
      return;
    }
    toast('Sync completed: 0 pending', 'success');
  };

  async function initSettings() {
    loadVendorFromStorage();
    await hydrateVendorProfileFromServer();
    syncLegacyIndexUpiDom();
    var root = document.getElementById('settings-panel-root');
    var active = document.activeElement;
    if (!root || !active || !root.contains(active)) {
      await renderSettingsHub();
    }
    if (!window.__FROSE_SETTINGS_PWA_SUBSCRIBED__ && window.FrosePwaUpdater && typeof window.FrosePwaUpdater.subscribe === 'function') {
      window.__FROSE_SETTINGS_PWA_SUBSCRIBED__ = true;
      window.FrosePwaUpdater.subscribe(function (snap) {
        var verNode = document.getElementById('settings-app-version');
        var badgeNode = document.getElementById('settings-update-badge');
        var nowBtn = document.getElementById('btn-settings-update-now');
        if (verNode && snap && snap.versionInfo) {
          verNode.textContent = window.FrosePwaUpdater.formatVersionLabel(snap.versionInfo);
        }
        if (badgeNode) {
          badgeNode.style.display = snap && snap.hasWaitingUpdate ? '' : 'none';
        }
        if (nowBtn) {
          nowBtn.style.display = snap && snap.hasWaitingUpdate ? '' : 'none';
        }
      });
    }
    if (!window.__FROSE_SETTINGS_LANG_SUBSCRIBED__) {
      window.__FROSE_SETTINGS_LANG_SUBSCRIBED__ = true;
      window.addEventListener('frose:language-changed', function () {
        renderSettingsHub();
      });
    }
  }

  window.initSettingsModal = initSettings;
  window.__FROSE_SETTINGS_REFRESH__ = renderSettingsHub;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSettings);
  } else {
    initSettings();
  }
})();
