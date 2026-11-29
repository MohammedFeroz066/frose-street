(function () {
  window.openModal = function (id) {
    document.getElementById(id)?.classList.add('active');
    document.body.classList.add('modal-open');
    document.documentElement.classList.add('modal-open');
  };
  window.closeModal = function (id) {
    document.getElementById(id)?.classList.remove('active');
    const activeModals = document.querySelectorAll('.modal-overlay.active');
    if (activeModals.length === 0) {
      document.body.classList.remove('modal-open');
      document.documentElement.classList.remove('modal-open');
    }
  };
  window.switchTab = function (tab, targetEl) {
    document.querySelectorAll('.nav-tab-pill').forEach(btn => btn.classList.remove('active'));
    if (targetEl) targetEl.classList.add('active');
    if (tab === 'inventory') {
      window.location.href = '/menu-setup';
      return;
    }
    if (window.FroseNav && typeof window.FroseNav.recordIndexTab === 'function') {
      window.FroseNav.recordIndexTab(tab);
    }
  };
  window.handleLogout = async function () {
    if (window.FroseIdbStore && typeof window.FroseIdbStore.safeLogout === 'function') {
      await window.FroseIdbStore.safeLogout({ confirmMessage: 'Sign out of Stall Client session?' });
      return;
    }
    if (confirm('Sign out of Stall Client session?')) {
      try {
        const fn = window.froseApiFetch || fetch;
        await fn('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-FROSE-CSRF': '1' } });
      } catch (e) {}
      localStorage.removeItem('frose_session_active');
      try {
        sessionStorage.removeItem('frose_nav_stack_v1');
        sessionStorage.removeItem('returnTo');
        sessionStorage.removeItem('next');
      } catch (_) {}
      window.location.replace('/login.html');
    }
  };
  window.toggleUserMenu = function () {
    if (confirm('Stall Client Account: Switch stall or sign out?')) {
      window.handleLogout();
    }
  };

  try {
    const vStr = localStorage.getItem('frose_current_vendor');
    if (vStr) {
      const v = JSON.parse(vStr);
      if (v.businessName) {
        const el = document.getElementById('stall-owner-name');
        if (el) el.textContent = v.businessName + '!';
        const sStall = document.getElementById('settings-client-stall');
        if (sStall) sStall.textContent = v.businessName;
      }
      if (v.ownerName) {
        const sOwner = document.getElementById('settings-client-owner');
        if (sOwner) sOwner.textContent = v.ownerName;
        const hOwner = document.getElementById('sett-header-owner-name');
        if (hOwner) hOwner.textContent = v.ownerName + (v.phone ? ' · +91 ' + v.phone : '');
        const sAvatar = document.getElementById('settings-client-avatar');
        if (sAvatar) sAvatar.textContent = v.ownerName.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
      }
      if (v.phone) {
        const sPhone = document.getElementById('settings-client-phone');
        if (sPhone) sPhone.textContent = '+91 ' + v.phone;
      }
    }
  } catch (e) {}

  async function hydrateHubGalla() {
    try {
      if (!localStorage.getItem('frose_session_active') || navigator.onLine === false) return;
      const fn = window.froseApiFetch || fetch;
      const res = await fn('/api/v1/galla/summary', { credentials: 'same-origin' });
      if (!res || !res.ok) return;
      const data = await res.json();
      const s = data && data.summary ? data.summary : null;
      if (!s) return;
      const fmt = (paise) => {
        if (window.FroseUI && typeof window.FroseUI.formatINR === 'function') return window.FroseUI.formatINR(paise);
        return '₹' + Math.round(Number(paise || 0) / 100);
      };
      const tEl = document.getElementById('galla-total-sales');
      const cEl = document.getElementById('galla-cash-sales');
      const uEl = document.getElementById('galla-upi-sales');
      if (tEl) tEl.textContent = fmt(s.totalSalesPaise);
      if (cEl) cEl.textContent = fmt(s.cashSalesPaise);
      if (uEl) uEl.textContent = fmt(s.upiSalesPaise);
    } catch (_) {}
  }

  hydrateHubGalla();
})();
