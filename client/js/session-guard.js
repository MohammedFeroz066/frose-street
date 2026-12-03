(function () {
  var rawPath = window.location.pathname || '/';
  var path = rawPath.split('?')[0].split('#')[0];
  if (!path || path === '/' || path === '/index') path = '/index.html';
  else if (!path.endsWith('.html')) path = path + '.html';

  var isAdmin = path === '/admin.html';
  var isBilling = path === '/billing.html';
  var isIndex = path === '/index.html';
  var isKitchen = path === '/kitchen.html';
  var isPackaging = path === '/packaging.html';

  if (isAdmin && 'caches' in window) {
    caches.keys().then(function (names) {
      names.forEach(function (name) {
        if (name.indexOf('v9') !== -1 || name.indexOf('admin') !== -1) {
          caches.delete(name);
        }
      });
    });
  }

  function getDeviceSession() {
    try {
      var raw = localStorage.getItem('frose_device_session');
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.isDevice ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function setDeviceSession(me) {
    try {
      if (me && me.isDevice) {
        localStorage.setItem('frose_session_active', '1');
        if (me.businessName) {
          localStorage.setItem('frose_stall_name', me.businessName);
        }
        localStorage.setItem(
          'frose_device_session',
          JSON.stringify({
            isDevice: true,
            role: me.role,
            deviceId: me.deviceId || null,
            lockedPortal: me.lockedPortal || (me.role === 'packer' ? '/packaging.html' : '/kitchen.html'),
            businessName: me.businessName || '',
          }),
        );
      }
    } catch (_) {}
  }

  function clearDeviceSession() {
    try {
      localStorage.removeItem('frose_session_active');
      localStorage.removeItem('frose_device_session');
      sessionStorage.removeItem('frose_nav_stack_v1');
    } catch (_) {}
  }

  function showStatusScreen(titleText, subtitleText, iconKind) {
    function mount() {
      var existing = document.getElementById('frose-kiosk-status-overlay');
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

      var theme = (document.documentElement && document.documentElement.getAttribute('data-theme')) || 'light';
      var isDark = theme === 'dark';
      var pageBg = isDark ? '#0F172A' : '#F8FAFC';
      var cardBg = isDark ? '#1E293B' : '#FFFFFF';
      var borderCol = isDark ? '#334155' : '#E2E8F0';
      var titleCol = isDark ? '#F8FAFC' : '#0F172A';
      var subCol = isDark ? '#CBD5E1' : '#475569';

      var overlay = document.createElement('div');
      overlay.id = 'frose-kiosk-status-overlay';
      overlay.setAttribute('role', 'alertdialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.style.cssText =
        'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:' +
        pageBg +
        ';color:' +
        titleCol +
        ';font-family:Inter,system-ui,-apple-system,sans-serif;';

      var card = document.createElement('div');
      card.style.cssText =
        'width:100%;max-width:400px;background:' +
        cardBg +
        ';border:1px solid ' +
        borderCol +
        ';border-radius:20px;padding:28px 24px;text-align:center;box-shadow:0 20px 50px rgba(15,23,42,0.16);display:flex;flex-direction:column;align-items:center;gap:14px;';

      var badge = document.createElement('div');
      var isWarn = iconKind === 'revoked' || iconKind === 'error';
      badge.style.cssText =
        'width:56px;height:56px;border-radius:16px;display:flex;align-items:center;justify-content:center;' +
        (isWarn
          ? 'background:rgba(225,29,72,0.12);color:#E11D48;'
          : 'background:rgba(16,185,129,0.12);color:#059669;');

      var svgNs = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(svgNs, 'svg');
      svg.setAttribute('width', '28');
      svg.setAttribute('height', '28');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.75');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');

      if (isWarn) {
        var circle = document.createElementNS(svgNs, 'circle');
        circle.setAttribute('cx', '12');
        circle.setAttribute('cy', '12');
        circle.setAttribute('r', '10');
        var l1 = document.createElementNS(svgNs, 'line');
        l1.setAttribute('x1', '15');
        l1.setAttribute('y1', '9');
        l1.setAttribute('x2', '9');
        l1.setAttribute('y2', '15');
        var l2 = document.createElementNS(svgNs, 'line');
        l2.setAttribute('x1', '9');
        l2.setAttribute('y1', '9');
        l2.setAttribute('x2', '15');
        l2.setAttribute('y2', '15');
        svg.appendChild(circle);
        svg.appendChild(l1);
        svg.appendChild(l2);
      } else {
        var rect = document.createElementNS(svgNs, 'rect');
        rect.setAttribute('x', '3');
        rect.setAttribute('y', '3');
        rect.setAttribute('width', '18');
        rect.setAttribute('height', '18');
        rect.setAttribute('rx', '3');
        svg.appendChild(rect);
      }
      badge.appendChild(svg);

      var h1 = document.createElement('h1');
      h1.style.cssText = 'margin:0;font-size:20px;font-weight:800;letter-spacing:-0.02em;color:' + titleCol + ';';
      h1.textContent = titleText;

      var p = document.createElement('p');
      p.style.cssText = 'margin:0;font-size:14px;line-height:1.5;color:' + subCol + ';';
      p.textContent = subtitleText;

      card.appendChild(badge);
      card.appendChild(h1);
      card.appendChild(p);
      overlay.appendChild(card);

      if (document.body) {
        document.body.appendChild(overlay);
      }
    }

    if (document.body) {
      mount();
    } else {
      document.addEventListener('DOMContentLoaded', mount, { once: true });
    }
  }

  window.FroseKiosk = {
    getDeviceSession: getDeviceSession,
    setDeviceSession: setDeviceSession,
    clearDeviceSession: clearDeviceSession,
    showStatusScreen: showStatusScreen,
  };

  // 1. Check for QR pairing parameter (?pair=, ?pair_token=, or ?token=) on Kitchen or Packaging
  var urlParams = new URLSearchParams(window.location.search || '');
  var pairToken = urlParams.get('pair') || urlParams.get('pair_token') || urlParams.get('token');

  if (pairToken && (isKitchen || isPackaging)) {
    window.__FROSE_PAIRING_PROMISE__ = (async function () {
      try {
        var isMobile = /Mobile|Android|iPhone|iPad/i.test(navigator.userAgent || '');
        var defaultName = (isPackaging ? 'Packaging Station' : 'Kitchen Display') + ' (' + (isMobile ? 'Mobile' : 'Tablet') + ')';
        var pairRes = await fetch('/api/v1/devices/pair', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-FROSE-CSRF': '1',
          },
          body: JSON.stringify({
            pairingToken: pairToken,
            deviceName: defaultName,
          }),
        });

        try {
          window.history.replaceState({}, '', window.location.pathname);
        } catch (_) {}

        var pairJson = await pairRes.json().catch(function () { return {}; });
        if (!pairRes.ok || !pairJson.device) {
          clearDeviceSession();
          showStatusScreen(
            'Pairing QR Expired or Invalid',
            'Ask the stall owner to generate a fresh QR in Settings.',
            'error',
          );
          return null;
        }

        var meRes = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
        var meJson = meRes.ok ? await meRes.json().catch(function () { return null; }) : null;
        var sessionInfo = meJson && meJson.role
          ? meJson
          : {
              vendorId: pairJson.device.vendorId,
              businessName: pairJson.device.businessName || '',
              role: pairJson.device.role,
              isDevice: true,
              deviceId: pairJson.device.id,
              lockedPortal: pairJson.device.role === 'packer' ? '/packaging.html' : '/kitchen.html',
            };

        setDeviceSession(sessionInfo);

        if (sessionInfo.lockedPortal && path !== sessionInfo.lockedPortal) {
          window.location.replace(sessionInfo.lockedPortal);
          return sessionInfo;
        }

        try {
          window.dispatchEvent(new CustomEvent('frose:session-ready', { detail: sessionInfo }));
        } catch (_) {}

        return sessionInfo;
      } catch (_) {
        try {
          window.history.replaceState({}, '', window.location.pathname);
        } catch (_) {}
        showStatusScreen(
          'Pairing QR Expired or Invalid',
          'Ask the stall owner to generate a fresh QR in Settings.',
          'error',
        );
        return null;
      }
    })();
    return;
  }

  // 2. Synchronous Kiosk Route Lock if already paired as a device
  var cachedDevice = getDeviceSession();
  if (cachedDevice && cachedDevice.lockedPortal && path !== cachedDevice.lockedPortal) {
    window.location.replace(cachedDevice.lockedPortal);
    return;
  }

  // 3. Standard Session Presence Check
  var session = localStorage.getItem('frose_session_active') || localStorage.getItem('frose_license_token');
  if (!session) {
    window.location.replace('/login.html');
    return;
  }

  // 4. Async authoritative /auth/me verification (enforces role lock & live revocation)
  window.__FROSE_SESSION_VERIFY_PROMISE__ = (async function () {
    try {
      var res = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
      if (res.status === 401) {
        var errBody = await res.json().catch(function () { return {}; });
        if (errBody.code === 'DEVICE_REVOKED' || cachedDevice) {
          clearDeviceSession();
          showStatusScreen(
            'Access Revoked by Owner',
            'Ask the owner for a new QR to reconnect.',
            'revoked',
          );
          return null;
        }
        clearDeviceSession();
        window.location.replace('/login.html');
        return null;
      }

      if (!res.ok) return null;
      var me = await res.json().catch(function () { return null; });
      if (!me) return null;

      if (me.isDevice === true) {
        setDeviceSession(me);
        if (me.lockedPortal && path !== me.lockedPortal) {
          window.location.replace(me.lockedPortal);
          return me;
        }
      } else {
        try {
          localStorage.removeItem('frose_device_session');
        } catch (_) {}
      }

      try {
        window.dispatchEvent(new CustomEvent('frose:session-ready', { detail: me }));
      } catch (_) {}
      return me;
    } catch (_) {
      return null;
    }
  })();

  if (isIndex) {
    try {
      var vendorStr = localStorage.getItem('frose_current_vendor');
      if (vendorStr) {
        var vendor = JSON.parse(vendorStr);
        if (vendor && (vendor.isSuperadmin || vendor.role === 'superadmin')) {
          window.location.replace('/admin.html');
        }
      }
    } catch (e) {}
  }

  if (isBilling) {
    var PURGE_KEY = 'frose_clean_slate_2026_v99_permanent_empty';
    if (!localStorage.getItem(PURGE_KEY)) {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && (k.indexOf('frose_dishes') === 0 || k.indexOf('frose_cats') === 0 || k === 'frose_custom_menu_catalog' || k.indexOf('frose_menu') === 0)) {
          localStorage.removeItem(k);
        }
      }
      localStorage.setItem(PURGE_KEY, 'true');
    }
  }
})();
