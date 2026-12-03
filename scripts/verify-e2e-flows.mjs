#!/usr/bin/env node
/**
 * FROSE Street — Gate 8: Mandatory End-to-End Business Flow Regression Suite
 * Executes real user interactions in live Playwright Chromium (360x800 & 390x844):
 *  1. Billing POS Live Cart Flow (add items, verify cart bar & header, decrement, checkout modal, theme cycle)
 *  2. Billing Workspace Tabs Flow (Bill -> Orders -> Menu -> Payments -> Settings + Gate 7 text scanner)
 *  3. Cross-Portal Integrity Flow (index.html -> kitchen.html -> packaging.html -> menu-setup.html)
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const PROOF_DIR = path.join(ROOT, '_e2e_proof_screenshots');
const PROD_PROOF_DIR = path.join(ROOT, '_prod_readiness_screenshots');
const QR_SAAS_PROOF_DIR = path.join(ROOT, '_qr_saas_screenshots');
const QR_UX_PATCH_PROOF_DIR = path.join(ROOT, '_qr_ux_patch_screenshots');
const PAIR_KIOSK_PROOF_DIR = path.join(ROOT, '_pair_kiosk_screenshots');

const MOBILE_VIEWPORTS = [
  { name: '360x800', width: 360, height: 800 },
  { name: '390x844', width: 390, height: 844 },
];

const MOCK_MENU_ITEMS = [
  {
    id: 'dish-dosa',
    name: 'Masala dosa',
    category: 'Idly',
    pricePaise: 5000,
    isVeg: true,
    isAvailable: true,
    variants: null,
  },
  {
    id: 'dish-idly',
    name: 'Butter idly',
    category: 'Momos',
    pricePaise: 5000,
    isVeg: true,
    isAvailable: true,
    variants: null,
  },
];

function resolvePlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require('playwright');
  } catch {
    const npxRoot = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
    if (fs.existsSync(npxRoot)) {
      for (const dir of fs.readdirSync(npxRoot)) {
        const candidate = path.join(npxRoot, dir, 'node_modules', 'playwright');
        if (fs.existsSync(candidate)) return require(candidate);
      }
    }
    throw new Error('Playwright not found in node_modules or npx cache.');
  }
}

function resolveChromiumExecutable() {
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (!fs.existsSync(pwDir)) return undefined;
  const entries = fs.readdirSync(pwDir).sort().reverse();
  for (const entry of entries) {
    if (entry.startsWith('chromium_headless_shell-')) {
      const exe = path.join(pwDir, entry, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
      if (fs.existsSync(exe)) return exe;
    }
    if (entry.startsWith('chromium-')) {
      const exe = path.join(pwDir, entry, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  return undefined;
}

async function waitForServer(baseUrl, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for server at ${baseUrl}`);
}

async function startLocalServerIfNeeded() {
  if (process.env.FROSE_BASE_URL) {
    return { baseUrl: process.env.FROSE_BASE_URL.replace(/\/$/, ''), stop: async () => {} };
  }
  const port = 3457;
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxCli = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const child = spawn(process.execPath, [tsxCli, 'server/src/index.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer(baseUrl);
  return {
    baseUrl,
    stop: async () => {
      if (!child.killed) child.kill('SIGTERM');
    },
  };
}

async function assertNoCorruptedText(page, label, failures) {
  const hits = await page.evaluate(() => {
    const text = document.body ? document.body.innerText || '' : '';
    const patterns = [
      { name: 'raw-braces', re: /\{[a-zA-Z_][a-zA-Z0-9_.-]*\}/g },
      { name: 'double-braces', re: /\{\{.*?\}\}/g },
      { name: 'template-expr', re: /\$\{.*?\}/g },
      { name: 'undefined-word', re: /\bundefined\b/g },
      { name: 'nan-word', re: /\bNaN\b/g },
      { name: 'object-coercion', re: /\[object Object\]/g },
    ];
    const found = [];
    for (const p of patterns) {
      const m = text.match(p.re);
      if (m && m.length > 0) found.push(`${p.name}: ${m.slice(0, 3).join(', ')}`);
    }
    return found;
  });
  for (const h of hits) {
    failures.push(`[Gate 7/8 TextCorruption] ${label}: ${h}`);
  }
}

async function setupContext(browser, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();

  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`Console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`PageError: ${String(err)}`));
  page.on('response', (res) => {
    if (res.status() === 401) errors.push(`HTTP 401: ${res.url()}`);
  });

  await context.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/api/auth/me')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          data: { vendor: { id: 1, stallName: 'Test Stall', role: 'vendor', isSuperadmin: false } },
        }),
      });
    }
    if (url.includes('/api/v1/menu')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: MOCK_MENU_ITEMS }),
      });
    }
    if (url.includes('/api/v1/reports/summary')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          totalSalesPaise: 40000,
          cashSalesPaise: 25000,
          upiSalesPaise: 15000,
          expensesPaise: 5000,
          netProfitPaise: 35000,
          orderCount: 4,
          isClosed: false,
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'ok', items: [], orders: [], categories: [], data: { items: [], orders: [] } }),
    });
  });

  await page.addInitScript(() => {
    try {
      localStorage.setItem('frose_theme', 'light');
      localStorage.setItem('frose_ui_lang', 'en');
      localStorage.setItem('frose_session_active', '1');
      localStorage.setItem(
        'frose_current_vendor',
        JSON.stringify({ id: 1, stallName: 'Test Stall', role: 'vendor', isSuperadmin: false })
      );
      sessionStorage.setItem('frose_cold_launch_v1', '1');
    } catch {}
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__froseCspErrors = window.__froseCspErrors || [];
      window.__froseCspErrors.push(`${e.violatedDirective}:${e.blockedURI}`);
    });
  });

  return { context, page, errors };
}

async function runBillingFlows(browser, baseUrl, vp, failures) {
  const { context, page, errors } = await setupContext(browser, vp);
  const tag = `billing.html [${vp.name}]`;

  try {
    await page.goto(`${baseUrl}/billing.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#pos-dishes-grid [data-dish-id="dish-dosa"]', { timeout: 10000 });

    const catHeader = (await page.locator('#pos-category-header').innerText()).trim();
    if (!/^All\s*·\s*\d+\s*items?$/i.test(catHeader)) {
      failures.push(`[Gate 8 Header] ${tag}: Expected "All · N items", got "${catHeader}"`);
    }
    await assertNoCorruptedText(page, `${tag} initial`, failures);

    // Add 5x Masala dosa (₹50 each) + 3x Butter idly (₹50 each) = 8 items · ₹400
    const dosaCard = page.locator('[data-dish-id="dish-dosa"]');
    await dosaCard.locator('.saas-add-btn').click();
    for (let i = 0; i < 4; i++) {
      await dosaCard.locator('.saas-stepper-btn', { hasText: '+' }).click();
    }

    const idlyCard = page.locator('[data-dish-id="dish-idly"]');
    await idlyCard.locator('.saas-add-btn').click();
    for (let i = 0; i < 2; i++) {
      await idlyCard.locator('.saas-stepper-btn', { hasText: '+' }).click();
    }

    const pillStats8 = (await page.locator('#cart-pill-stats').innerText()).trim();
    if (pillStats8 !== '8 items · ₹400') {
      failures.push(`[Gate 8 Cart Add] ${tag}: Expected "8 items · ₹400", got "${pillStats8}"`);
    }
    await assertNoCorruptedText(page, `${tag} 8-items`, failures);

    if (vp.name === '390x844') {
      await page.screenshot({ path: path.join(PROOF_DIR, 'billing-cart-fixed.png'), fullPage: false });
    }

    // Decrement Masala dosa once -> 7 items · ₹350
    await dosaCard.locator('.saas-stepper-btn', { hasText: '−' }).click();
    const pillStats7 = (await page.locator('#cart-pill-stats').innerText()).trim();
    if (pillStats7 !== '7 items · ₹350') {
      failures.push(`[Gate 8 Cart Decrement] ${tag}: Expected "7 items · ₹350", got "${pillStats7}"`);
    }

    // Open Checkout modal and verify total
    await page.locator('#pos-floating-cart-pill').click();
    await page.waitForSelector('#checkout-drawer-modal.active', { timeout: 5000 });
    const checkoutTotal = (await page.locator('#checkout-grand-total').innerText()).trim();
    if (checkoutTotal !== '₹350') {
      failures.push(`[Gate 8 Checkout Total] ${tag}: Expected "₹350", got "${checkoutTotal}"`);
    }
    await assertNoCorruptedText(page, `${tag} checkout-modal`, failures);

    // Close Checkout modal
    await page.locator('#checkout-drawer-modal [aria-label="Close Checkout"]').click();
    await page.waitForTimeout(100);

    // Cycle themes (Light -> Dark -> Sunlight) and verify no clobbering
    for (const nextTheme of ['dark', 'sunlight', 'light']) {
      await page.locator('#btn-cycle-theme').click();
      await page.waitForTimeout(100);
      const pillAfterTheme = (await page.locator('#cart-pill-stats').innerText()).trim();
      const hdrAfterTheme = (await page.locator('#pos-category-header').innerText()).trim();
      if (pillAfterTheme !== '7 items · ₹350') {
        failures.push(`[Gate 8 Theme ${nextTheme}] ${tag}: Cart bar clobbered to "${pillAfterTheme}"`);
      }
      if (!/^All\s*·\s*2\s*items?$/i.test(hdrAfterTheme)) {
        failures.push(`[Gate 8 Theme ${nextTheme}] ${tag}: Header clobbered to "${hdrAfterTheme}"`);
      }
    }

    // Billing Workspace Tabs Flow: Bill -> Orders -> Menu -> Payments -> Settings
    for (const tab of ['orders', 'menu', 'payments', 'settings', 'bill']) {
      const tabLoc = page.locator(`.saas-bottom-nav .saas-nav-tab[data-tab="${tab}"]`);
      const cnt = await tabLoc.count();
      if (cnt === 0) {
        failures.push(`[Gate 8 TabMissing] ${tag} tab:${tab} not found at url=${page.url()}`);
        break;
      }
      await tabLoc.click({ timeout: 5000 });
      await page.waitForTimeout(150);
      await assertNoCorruptedText(page, `${tag} tab:${tab}`, failures);
    }

    const csp = await page.evaluate(() => window.__froseCspErrors || []);
    if (errors.length > 0) failures.push(`[Gate 8 RuntimeErrors] ${tag}: ${errors.join(' | ')}`);
    if (csp.length > 0) failures.push(`[Gate 8 CSP] ${tag}: ${csp.join(' | ')}`);
  } finally {
    await context.close();
  }
}

async function runCrossPortalFlow(browser, baseUrl, vp, failures) {
  const { context, page, errors } = await setupContext(browser, vp);
  const tag = `cross-portal [${vp.name}]`;

  try {
    // 1. index.html (Root portal: 0 back buttons, valid summary text)
    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(200);
    const homeBackCount = await page.locator('[data-nav-back]').count();
    if (homeBackCount !== 0) {
      failures.push(`[Gate 8 CrossPortal] ${tag} index.html must have 0 [data-nav-back], found ${homeBackCount}`);
    }
    await assertNoCorruptedText(page, `${tag} index.html`, failures);

    // 2. Child portals: kitchen.html, packaging.html, menu-setup.html
    for (const portal of ['/kitchen.html', '/packaging.html', '/menu-setup.html']) {
      await page.goto(`${baseUrl}${portal}`, { waitUntil: 'load' });
      await page.waitForTimeout(250);
      const backBtn = page.locator('[data-nav-back]').first();
      if (!(await backBtn.isVisible())) {
        failures.push(`[Gate 8 CrossPortal] ${tag} ${portal} missing visible [data-nav-back]`);
      } else {
        await backBtn.click({ trial: true, timeout: 5000 });
      }
      await assertNoCorruptedText(page, `${tag} ${portal}`, failures);
    }

    const csp = await page.evaluate(() => window.__froseCspErrors || []);
    if (errors.length > 0) failures.push(`[Gate 8 CrossPortal Errors] ${tag}: ${errors.join(' | ')}`);
    if (csp.length > 0) failures.push(`[Gate 8 CrossPortal CSP] ${tag}: ${csp.join(' | ')}`);
  } finally {
    await context.close();
  }
}

async function runAuthNavLifecycleGate(browser, baseUrl, failures) {
  const vp = { name: '390x844', width: 390, height: 844 };
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const tag = `Gate 9 AuthNav [${vp.name}]`;
  const errors = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`Console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`PageError: ${String(err)}`));
  page.on('dialog', (dialog) => dialog.accept().catch(() => {}));

  await context.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/api/v1/auth/logout')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'success' }),
      });
    }
    if (url.includes('/api/v1/auth/login')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'success',
          vendor: {
            id: 1,
            businessName: 'Test Stall',
            ownerName: 'Test Vendor',
            phone: '9876543210',
            role: 'vendor',
            isSuperadmin: false,
          },
        }),
      });
    }
    if (url.includes('/api/auth/me')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          data: { vendor: { id: 1, stallName: 'Test Stall', role: 'vendor', isSuperadmin: false } },
        }),
      });
    }
    if (url.includes('/api/v1/menu')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: MOCK_MENU_ITEMS }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'ok', items: [], orders: [], categories: [], data: { items: [], orders: [] } }),
    });
  });

  const isHomeUrl = (u) => {
    const p = new URL(u).pathname;
    return p === '/' || p === '/index.html';
  };
  const isLoginUrl = (u) => new URL(u).pathname.includes('/login');

  try {
    // Seed initial authenticated session on /index.html (without addInitScript so logout stays cleared)
    await page.goto(`${baseUrl}/login.html`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('frose_theme', 'light');
      localStorage.setItem('frose_ui_lang', 'en');
      localStorage.setItem('frose_session_active', '1');
      localStorage.setItem(
        'frose_current_vendor',
        JSON.stringify({ id: 1, businessName: 'Test Stall', ownerName: 'Test Vendor', phone: '9876543210', role: 'vendor', isSuperadmin: false })
      );
      sessionStorage.setItem('frose_cold_launch_v1', '1');
    });
    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(200);

    // 1. Click real Logout button -> assert /login.html and auth/nav storage cleared
    await page.locator('#btn-user-profile').click();
    await page.waitForSelector('#settings-modal.active', { timeout: 5000 });
    await page.locator('#settings-modal button[data-click="logoutFallback"]').click();
    await page.waitForURL((u) => u.pathname.includes('/login'), { timeout: 8000 });

    const afterLogout = await page.evaluate(() => ({
      session: localStorage.getItem('frose_session_active'),
      navStack: sessionStorage.getItem('frose_nav_stack_v1'),
    }));
    if (afterLogout.session !== null || afterLogout.navStack !== null) {
      failures.push(`[Gate 9 Logout] ${tag}: Expected cleared auth/nav storage, got ${JSON.stringify(afterLogout)}`);
    }

    // 2. Fill and submit real vendor credentials -> MUST land strictly on /index.html (never /billing.html)
    await page.fill('#login-phone', '9876543210');
    await page.fill('#login-password', 'TestPass@123');
    await page.click('#btn-submit-pwd');
    await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 8000 });
    if (!isHomeUrl(page.url())) {
      failures.push(`[Gate 9 PostLogin] ${tag}: Expected /index.html after vendor login, got ${page.url()}`);
    }

    // 3. Immediately run page.goBack() after fresh login -> MUST NEVER show /login.html
    await page.goBack().catch(() => {});
    await page.waitForTimeout(300);
    if (isLoginUrl(page.url())) {
      failures.push(`[Gate 9 BackAfterLogin] ${tag}: page.goBack() popped back to login screen (${page.url()})`);
    }

    // Ensure we are on /index.html for child portal checks
    if (!isHomeUrl(page.url())) {
      await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
    }

    // 4. Click into Billing -> click #btn-billing-back -> assert /index.html & authenticated
    await page.locator('#btn-billing').click();
    await page.waitForURL((u) => u.pathname.includes('/billing'), { timeout: 8000 });
    await page.locator('#btn-billing-back').click();
    await page.waitForURL((u) => isHomeUrl(u.href), { timeout: 8000 });
    const authedAfterBackBtn = await page.evaluate(() => localStorage.getItem('frose_session_active'));
    if (authedAfterBackBtn !== '1') {
      failures.push(`[Gate 9 BillingBackBtn] ${tag}: Lost auth session after #btn-billing-back`);
    }

    // 5. Click into Billing again -> execute page.goBack() -> assert /index.html, NOT /login.html
    await page.locator('#btn-billing').click();
    await page.waitForURL((u) => u.pathname.includes('/billing'), { timeout: 8000 });
    await page.goBack();
    await page.waitForURL((u) => !u.pathname.includes('/billing'), { timeout: 8000 });
    if (!isHomeUrl(page.url()) || isLoginUrl(page.url())) {
      failures.push(`[Gate 9 BillingGoBack] ${tag}: Expected /index.html on goBack(), got ${page.url()}`);
    }

    // 6. Open /billing.html directly in a fresh authenticated tab (empty history) -> click #btn-billing-back -> /index.html
    const freshTab = await context.newPage();
    await freshTab.goto(`${baseUrl}/billing.html`, { waitUntil: 'domcontentloaded' });
    await freshTab.waitForSelector('#btn-billing-back', { timeout: 5000 });
    await freshTab.locator('#btn-billing-back').click();
    await freshTab.waitForURL((u) => isHomeUrl(u.href), { timeout: 8000 });
    await freshTab.close();

    // 7. Repeat UI Back + page.goBack() check on kitchen.html, packaging.html, and menu-setup.html
    const childLinks = [
      { selector: '#btn-kitchen', pathPart: '/kitchen' },
      { selector: '#btn-packaging', pathPart: '/packaging' },
      { selector: 'a[href="/menu-setup"]', pathPart: '/menu-setup' },
    ];
    for (const child of childLinks) {
      if (!isHomeUrl(page.url())) {
        await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
      }
      await page.locator(child.selector).first().click();
      await page.waitForURL((u) => u.pathname.includes(child.pathPart), { timeout: 8000 });
      await page.locator('[data-nav-back]').first().click();
      await page.waitForURL((u) => isHomeUrl(u.href), { timeout: 8000 });

      await page.locator(child.selector).first().click();
      await page.waitForURL((u) => u.pathname.includes(child.pathPart), { timeout: 8000 });
      await page.goBack();
      await page.waitForURL((u) => !u.pathname.includes(child.pathPart), { timeout: 8000 });
      if (!isHomeUrl(page.url()) || isLoginUrl(page.url())) {
        failures.push(`[Gate 9 ChildGoBack] ${tag} ${child.pathPart}: Expected /index.html on goBack(), got ${page.url()}`);
      }
    }

    if (errors.length > 0) {
      failures.push(`[Gate 9 RuntimeErrors] ${tag}: ${errors.join(' | ')}`);
    }
  } finally {
    await context.close();
  }
}

async function runRealDbGate10(browser, baseUrl, failures) {
  const isHomeUrl = (urlStr) => {
    try {
      const p = new URL(urlStr).pathname;
      return p === '/' || p === '/index' || p === '/index.html';
    } catch {
      return false;
    }
  };
  const isLoginUrl = (urlStr) => {
    try {
      return new URL(urlStr).pathname.includes('/login');
    } catch {
      return false;
    }
  };
  const vp = { name: '390x844', width: 390, height: 844 };
  const tag = `Gate 10 RealDB [${vp.name}]`;
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  const csp = [];
  let allowExpected401 = false;
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (allowExpected401 && txt.includes('401 (Unauthorized)')) return;
      errors.push(`Console: ${txt}`);
    }
  });
  page.on('pageerror', (err) => errors.push(`PageError: ${String(err)}`));
  page.on('securitypolicyviolation', (e) => csp.push(`CSP: ${e.violatedDirective || e.type}`));
  const unexpected5xx = [];
  page.on('response', (res) => {
    if (res.status() >= 500) {
      unexpected5xx.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    // Register a fresh isolated vendor against REAL PostgreSQL (zero mocked APIs)
    const uniquePhone = '98' + String(Date.now()).slice(-8);
    const password = 'Gate10Pass@2026';
    await page.goto(`${baseUrl}/login.html`, { waitUntil: 'domcontentloaded' });
    const regResult = await page.evaluate(
      async ({ phone, pwd }) => {
        const res = await fetch('/api/v1/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
          credentials: 'same-origin',
          body: JSON.stringify({
            phone,
            password: pwd,
            businessName: 'Gate10 RealDB Stall',
            ownerName: 'Gate10 Owner',
            city: 'Hyderabad',
            edition: 'cloud',
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok && body.vendor) {
          localStorage.setItem('frose_session_active', '1');
          localStorage.setItem('frose_current_vendor', JSON.stringify(body.vendor));
        }
        return { ok: res.ok, status: res.status, body };
      },
      { phone: uniquePhone, pwd: password },
    );

    if (!regResult.ok) {
      failures.push(`[Gate 10 Setup] ${tag}: Failed to register test vendor (${regResult.status})`);
      return;
    }

    // 10A: Category CRUD (Create -> Rename -> Reload -> Delete -> Reload)
    await page.goto(`${baseUrl}/billing.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#btn-rail-add-category', { timeout: 10000 });
    await page.locator('#btn-rail-add-category').click();
    await page.fill('#input-new-section-name', 'Gate10 Momos');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/menu/categories') && r.request().method() === 'POST'),
      page.locator('#modal-add-section button[type="submit"]').click(),
    ]);
    await page.waitForSelector('#pos-category-sidebar [data-category="gate10-momos"]', { timeout: 6000 });

    // Switch to Menu tab & rename category
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="menu"]').click();
    await page.waitForSelector('#menu-category-manage-list', { timeout: 6000 });
    await page.screenshot({ path: path.join(PROD_PROOF_DIR, 'gate10-1-category-manage.png') });
    await page.locator('.btn-edit-category[data-edit-category="Gate10 Momos"]').click();
    await page.fill('#input-edit-category-name', 'Gate10 Tandoori');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/menu/categories/') && r.request().method() === 'PUT'),
      page.locator('#btn-submit-edit-category').click(),
    ]);
    await page.waitForSelector('[data-category-row="Gate10 Tandoori"]', { timeout: 6000 });

    // Hard reload and verify renamed category persists from PostgreSQL
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#pos-category-sidebar [data-category="gate10-tandoori"]', { timeout: 10000 });

    // Delete renamed category and verify persistence after reload
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="menu"]').click();
    await page.waitForSelector('.btn-delete-category[data-delete-category="Gate10 Tandoori"]', { timeout: 6000 });
    await page.locator('.btn-delete-category[data-delete-category="Gate10 Tandoori"]').click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/menu/categories/') && r.request().method() === 'DELETE'),
      page.locator('#btn-confirm-delete-category').click(),
    ]);
    await page.waitForSelector('#modal-delete-category.active', { state: 'detached', timeout: 5000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#pos-category-sidebar', { timeout: 10000 });
    const deletedStillPresent = await page.locator('#pos-category-sidebar [data-category="gate10-tandoori"]').count();
    if (deletedStillPresent > 0) {
      failures.push(`[Gate 10A] ${tag}: Deleted category still appeared after reload`);
    }

    // 10B: UPI ID Real DB Persistence + Billing UPI Checkout Reflection
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]').click();
    await page.waitForSelector('#sett-upi-id', { timeout: 8000 });
    await page.fill('#sett-upi-id', 'gate10stall@okaxis');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/upi-ids') && r.request().method() === 'POST'),
      page.locator('#btn-save-upi-settings').click(),
    ]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]', { timeout: 10000 });
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]').click();
    await page.waitForSelector('#sett-upi-id', { timeout: 8000 });
    const persistedUpi = await page.locator('#sett-upi-id').inputValue();
    if (persistedUpi !== 'gate10stall@okaxis') {
      failures.push(`[Gate 10B] ${tag}: Expected persisted UPI "gate10stall@okaxis" after reload, got "${persistedUpi}"`);
    }
    await page.screenshot({ path: path.join(PROD_PROOF_DIR, 'gate10-2-upi-settings.png') });

    // 10C: PIN Set/Change + Eye Toggle Real DB
    const ownerPinField = page.locator('#sett-owner-pin');
    const eyeBtn = ownerPinField.locator('..').locator('.btn-toggle-pin-eye');
    await eyeBtn.click();
    const typeAfterOpen = await ownerPinField.getAttribute('type');
    if (typeAfterOpen !== 'text') {
      failures.push(`[Gate 10C Eye] ${tag}: Expected type="text" after eye click, got "${typeAfterOpen}"`);
    }
    await page.screenshot({ path: path.join(PROD_PROOF_DIR, 'gate10-3-pin-eye-toggle.png') });
    await eyeBtn.click();
    const typeAfterClose = await ownerPinField.getAttribute('type');
    if (typeAfterClose !== 'password') {
      failures.push(`[Gate 10C Eye] ${tag}: Expected type="password" after 2nd eye click, got "${typeAfterClose}"`);
    }

    // Set initial leading-zero PIN "0482"
    await ownerPinField.fill('0482');
    await page.fill('#sett-owner-pin-confirm', '0482');
    const [pinSetRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/owner-pin') && r.request().method() === 'POST'),
      page.locator('#btn-save-owner-pin').click(),
    ]);
    if (!pinSetRes.ok()) {
      const errBody = await pinSetRes.text().catch(() => '');
      throw new Error(`[Gate 10C Set] ${tag}: POST /api/v1/auth/owner-pin returned ${pinSetRes.status()}: ${errBody}`);
    }
    await page.waitForSelector('#sett-owner-pin-auth', { timeout: 8000 });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/me')),
      page.reload({ waitUntil: 'domcontentloaded' }),
    ]);
    await page.waitForSelector('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]', { timeout: 8000 });
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]').click();
    await page.waitForSelector('#sett-owner-pin-auth', { timeout: 8000 });

    // Change PIN from "0482" to 6-digit leading-zero "009123"
    await page.fill('#sett-owner-pin-auth', '0482');
    await page.fill('#sett-owner-pin', '009123');
    await page.fill('#sett-owner-pin-confirm', '009123');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/auth/owner-pin') && r.request().method() === 'POST'),
      page.locator('#btn-save-owner-pin').click(),
    ]);

    allowExpected401 = true;
    const pinVerify = await page.evaluate(async () => {
      const rOld = await fetch('/api/v1/auth/owner-pin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
        credentials: 'same-origin',
        body: JSON.stringify({ pin: '0482' }),
      });
      const rNew = await fetch('/api/v1/auth/owner-pin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
        credentials: 'same-origin',
        body: JSON.stringify({ pin: '009123' }),
      });
      return { oldStatus: rOld.status, newStatus: rNew.status };
    });
    allowExpected401 = false;
    if (pinVerify.oldStatus !== 401 || pinVerify.newStatus !== 200) {
      failures.push(`[Gate 10C PIN] ${tag}: Expected old=401 new=200, got old=${pinVerify.oldStatus} new=${pinVerify.newStatus}`);
    }

    // 10D: Hierarchical Multi-Tab Back Nav (UI Back + Android goBack())
    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#btn-billing', { timeout: 8000 });
    await page.locator('#btn-billing').click();
    await page.waitForURL((u) => u.pathname.includes('billing'), { timeout: 8000 });
    await page.waitForSelector('.saas-bottom-nav .saas-nav-tab[data-tab="orders"]', { timeout: 8000 });

    // Switch across 3 sub-tabs: Orders -> Menu -> Settings
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="orders"]').click();
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="menu"]').click();
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]').click();

    // 1st UI Back click -> MUST stay on /billing.html and return to Bill home tab
    await page.locator('#btn-billing-back').click();
    await page.waitForTimeout(150);
    const tabAfter1stUiBack = await page.evaluate(() => document.querySelector('.saas-view-panel.active')?.getAttribute('data-tab-panel'));
    if (!page.url().includes('billing') || tabAfter1stUiBack !== 'bill') {
      failures.push(`[Gate 10D UI-Back 1] ${tag}: Expected billing Bill tab, got url=${page.url()} tab=${tabAfter1stUiBack}`);
    }

    // 2nd UI Back click while on Bill -> MUST exit to /index.html
    await page.locator('#btn-billing-back').click();
    await page.waitForURL((u) => isHomeUrl(u.href), { timeout: 8000 });

    // Repeat exact 3-tab flow with Android swipe-back (page.goBack())
    await page.locator('#btn-billing').click();
    await page.waitForURL((u) => u.pathname.includes('billing'), { timeout: 8000 });
    await page.waitForSelector('.saas-bottom-nav .saas-nav-tab[data-tab="orders"]', { timeout: 8000 });
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="orders"]').click();
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="menu"]').click();
    await page.locator('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]').click();

    await page.goBack();
    await page.waitForTimeout(150);
    const tabAfter1stGoBack = await page.evaluate(() => document.querySelector('.saas-view-panel.active')?.getAttribute('data-tab-panel'));
    if (!page.url().includes('billing') || tabAfter1stGoBack !== 'bill') {
      failures.push(`[Gate 10D goBack 1] ${tag}: Expected billing Bill tab, got url=${page.url()} tab=${tabAfter1stGoBack}`);
    }

    await page.goBack();
    await page.waitForURL((u) => isHomeUrl(u.href), { timeout: 8000 });
    if (isLoginUrl(page.url())) {
      failures.push(`[Gate 10D goBack 2] ${tag}: Bounced to login.html`);
    }

    // 10E: WhatsApp Receipt Share (Pre-rendered PNG Blob + Synchronous navigator.share)
    await page.locator('#btn-billing').click();
    await page.waitForURL((u) => u.pathname.includes('billing'), { timeout: 8000 });
    await page.waitForSelector('#btn-rail-add-category', { timeout: 8000 });

    // Create a dish via real API so we can complete a real bill
    const dishRes = await page.evaluate(async () => {
      const r = await fetch('/api/v1/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
        credentials: 'same-origin',
        body: JSON.stringify({ name: 'Gate10 Chai', pricePaise: 2000, category: 'Tea', isVeg: true }),
      });
      return r.ok;
    });
    if (!dishRes) {
      failures.push(`[Gate 10E Dish] ${tag}: Failed to create real test dish`);
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-dish-id]', { timeout: 8000 });
    await page.locator('[data-dish-id] .saas-add-btn').first().click();
    await page.locator('#pos-floating-cart-pill').click();
    await page.waitForSelector('#checkout-drawer-modal.active', { timeout: 5000 });
    await page.locator('#btn-pay-cash').click();
    await page.waitForSelector('#token-flash-modal.active', { timeout: 8000 });
    await page.locator('#token-flash-modal [data-click="openLastReceiptModal"]').click();
    await page.waitForSelector('#receipt-modal.active', { timeout: 6000 });

    // Wait for pre-rendered PNG File
    await page.waitForFunction(() => {
      const img = window.__FROSE_WORKSPACE__?.getPreRenderedReceiptImage?.();
      return Boolean(img && img.blob && img.blob.size > 1000 && img.file && img.file.type === 'image/png');
    }, { timeout: 6000 });

    await page.screenshot({ path: path.join(PROD_PROOF_DIR, 'gate10-4-whatsapp-receipt.png') });

    await page.evaluate(() => {
      window.__GATE10_SHARE_CALL__ = null;
      navigator.canShare = (d) => Boolean(d && Array.isArray(d.files) && d.files.length > 0);
      navigator.share = (d) => {
        window.__GATE10_SHARE_CALL__ = {
          fileCount: d.files.length,
          fileType: d.files[0]?.type,
          fileSize: d.files[0]?.size,
        };
        return Promise.resolve();
      };
    });
    await page.locator('#btn-share-receipt-image').click();
    const shareCall = await page.evaluate(() => window.__GATE10_SHARE_CALL__);
    if (!shareCall || shareCall.fileType !== 'image/png' || !(shareCall.fileSize > 1000)) {
      failures.push(`[Gate 10E Share] ${tag}: Expected synchronous navigator.share with PNG File >1000B, got ${JSON.stringify(shareCall)}`);
    }

    if (unexpected5xx.length > 0) {
      failures.push(`[Gate 10 5xx] ${tag}: ${unexpected5xx.join(' | ')}`);
    }
    if (errors.length > 0) {
      failures.push(`[Gate 10 RuntimeErrors] ${tag}: ${errors.join(' | ')}`);
    }
    if (csp.length > 0) {
      failures.push(`[Gate 10 CSP] ${tag}: ${csp.join(' | ')}`);
    }
  } finally {
    await context.close();
  }
}

async function runRealDbGate11(browser, baseUrl, failures) {
  const vp = { name: '390x844', width: 390, height: 844 };
  const tag = `Gate 11 SaaS QR [${vp.name}]`;
  fs.mkdirSync(QR_SAAS_PROOF_DIR, { recursive: true });
  fs.mkdirSync(QR_UX_PATCH_PROOF_DIR, { recursive: true });

  // Mint ephemeral Super Admin JWT using jose directly (no hardcoded admin credentials)
  const dotenv = await import('dotenv');
  dotenv.config();
  const { SignJWT } = await import('jose');
  const jwtSecret = process.env.JWT_SECRET || 'frose-street-default-dev-secret-key-32chars';
  const jwtKid = process.env.JWT_KID_CURRENT || 'k1';
  const secretKey = new TextEncoder().encode(jwtSecret);
  const saToken = await new SignJWT({
    sub: '00000000-0000-4000-8000-000000000099',
    phone: '9000000099',
    businessName: 'FROSE HQ',
    role: 'superadmin',
    edition: 'cloud',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT', kid: jwtKid })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + 900)
    .sign(secretKey);

  const vendorContext = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const customerContext = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });

  const vendorErrors = [];
  const customerErrors = [];
  const adminErrors = [];
  const unexpected5xx = [];
  let allowExpected403 = false;

  try {
    const vPage = await vendorContext.newPage();
    const cPage = await customerContext.newPage();
    const aPage = await adminContext.newPage();

    [
      [vPage, vendorErrors],
      [cPage, customerErrors],
      [aPage, adminErrors],
    ].forEach(([p, arr]) => {
      p.on('pageerror', (err) => arr.push(`pageerror: ${err.message}`));
      p.on('console', (msg) => {
        if (msg.type() === 'error') {
          const txt = msg.text();
          if (allowExpected403 && txt.includes('403 (Forbidden)')) return;
          arr.push(`console.error: ${txt}`);
        }
      });
      p.on('response', (res) => {
        if (res.status() >= 500) unexpected5xx.push(`${res.status()} ${res.url()}`);
      });
    });

    // 11A: Register fresh stall (default qr_self_ordering: false)
    const randPhone = `96${Math.floor(10000000 + Math.random() * 89999999)}`;
    await vPage.goto(`${baseUrl}/login.html`, { waitUntil: 'domcontentloaded' });
    const regResult = await vPage.evaluate(async ({ phone }) => {
      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
        credentials: 'same-origin',
        body: JSON.stringify({
          phone,
          password: 'Gate11Pass@2026',
          businessName: 'Gate11 QR Stall',
          ownerName: 'Gate11 Owner',
          city: 'Hyderabad',
          edition: 'cloud',
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.vendor) {
        localStorage.setItem('frose_session_active', '1');
        localStorage.setItem('frose_current_vendor', JSON.stringify(body.vendor));
      }
      return { ok: res.ok, status: res.status, body };
    }, { phone: randPhone });

    if (!regResult.ok || !regResult.body?.vendor?.publicSlug) {
      failures.push(`[Gate 11A Setup] ${tag}: Failed to register stall (${regResult.status})`);
      return;
    }
    const vendorId = regResult.body.vendor.id;
    const stallSlug = regResult.body.vendor.publicSlug;

    // Verify disabled stall blocks /order/:slug
    allowExpected403 = true;
    await cPage.goto(`${baseUrl}/order/${encodeURIComponent(stallSlug)}`, { waitUntil: 'domcontentloaded' });
    await cPage.waitForSelector('#qr-unavailable-screen:not([hidden])', { timeout: 8000 });
    allowExpected403 = false;
    const menuItemsCountDisabled = await cPage.locator('[data-menu-item]').count();
    if (menuItemsCountDisabled !== 0) {
      failures.push(`[Gate 11A Gate] ${tag}: Disabled stall leaked ${menuItemsCountDisabled} menu items`);
    }

    // Verify billing.html hides QR UI when flag is false
    await vPage.goto(`${baseUrl}/billing.html`, { waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]', { timeout: 8000 });
    const triggerVisibleDisabled = await vPage.locator('#btn-online-orders-trigger').isVisible();
    if (triggerVisibleDisabled) {
      failures.push(`[Gate 11A Billing] ${tag}: Online Orders trigger visible when qr_self_ordering is false`);
    }

    // Super Admin enables all 5 SaaS Feature Flags in admin.html
    await adminContext.addCookies([{ name: 'frose_access_token', value: saToken, domain: '127.0.0.1', path: '/' }]);
    await aPage.goto(`${baseUrl}/login.html`, { waitUntil: 'domcontentloaded' });
    await aPage.evaluate(() => {
      localStorage.setItem('frose_session_active', '1');
      localStorage.setItem('frose_current_vendor', JSON.stringify({ role: 'superadmin', isSuperadmin: true, ownerName: 'HQ Admin' }));
    });
    await aPage.goto(`${baseUrl}/admin.html`, { waitUntil: 'domcontentloaded' });
    await aPage.waitForSelector('#rail-count-vendors', { timeout: 10000 });
    await aPage.locator('.admin-rail-btn[data-nav-view="vendors"]').click();
    await aPage.waitForSelector(`.admin-overflow-trigger`, { timeout: 8000 });

    await aPage.evaluate((vId) => {
      const btn = document.querySelector(`[data-action="edit"][data-id="${vId}"]`);
      if (btn) btn.click();
    }, vendorId);
    await aPage.waitForSelector('#modal-edit-stall.active', { timeout: 6000 });
    await aPage.fill('#edit-upi-id', 'gate11stall@okaxis');
    await aPage.locator('#modal-edit-stall [data-preset="full_qr"]').click();
    await aPage.screenshot({ path: path.join(QR_SAAS_PROOF_DIR, '01-super-admin-feature-flags.png') });
    await aPage.locator('#btn-submit-edit-stall').click();
    await aPage.waitForSelector('#modal-edit-stall.active', { state: 'detached', timeout: 8000 });

    // Reload admin.html and verify flags persisted
    await aPage.reload({ waitUntil: 'domcontentloaded' });
    await aPage.waitForSelector('#rail-count-vendors', { timeout: 8000 });
    await aPage.locator('.admin-rail-btn[data-nav-view="vendors"]').click();
    await aPage.waitForSelector(`[data-action="edit"][data-id="${vendorId}"]`, { state: 'attached', timeout: 8000 });
    await aPage.evaluate((vId) => {
      const btn = document.querySelector(`[data-action="edit"][data-id="${vId}"]`);
      if (btn) btn.click();
    }, vendorId);
    await aPage.waitForSelector('#modal-edit-stall.active', { timeout: 6000 });
    const persistedFlag = await aPage.locator('#edit-flag-qr_self_ordering').isChecked();
    if (!persistedFlag) {
      failures.push(`[Gate 11A Flags] ${tag}: qr_self_ordering did not persist after reload`);
    }

    // Vendor creates Dish + Table T1 in Settings
    await vPage.goto(`${baseUrl}/billing.html`, { waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]', { timeout: 8000 });
    const dishRes = await vPage.evaluate(async () => {
      const r = await fetch('/api/v1/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
        credentials: 'same-origin',
        body: JSON.stringify({ name: 'Gate11 Paneer Roll', pricePaise: 8000, category: 'Rolls', isVeg: true }),
      });
      return r.ok;
    });
    if (!dishRes) failures.push(`[Gate 11A Dish] ${tag}: Failed to create Gate11 Paneer Roll`);

    await vPage.locator('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]').click();
    await vPage.waitForSelector('#sett-master-qr-card', { timeout: 8000 });
    await vPage.fill('#sett-table-code', 'T1');
    await vPage.fill('#sett-table-label', 'Table 1');
    await vPage.locator('#btn-add-single-table').click();
    await vPage.waitForSelector('#sett-tables-list [data-table-id]', { timeout: 8000 });
    await vPage.screenshot({ path: path.join(QR_SAAS_PROOF_DIR, '06-stall-settings-qr-tables.png') });

    // Switch Vendor back to Bill tab, reload to show real menu grid, & record menu grid top Y before QR orders arrive
    await vPage.reload({ waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('#pos-dishes-grid', { timeout: 8000 });
    await vPage.waitForSelector('#btn-online-orders-trigger:not([hidden])', { timeout: 8000 });
    const menuGridTopBefore = await vPage.evaluate(() => {
      const el = document.getElementById('pos-dishes-grid');
      return el ? el.getBoundingClientRect().top : -1;
    });

    // 11B: Customer visits /order/:slug -> Phone Gate -> Live Menu -> Split + Proof Checkout
    await cPage.goto(`${baseUrl}/order/${encodeURIComponent(stallSlug)}`, { waitUntil: 'domcontentloaded' });
    await cPage.waitForSelector('#qr-phone-gate:not([hidden])', { timeout: 8000 });
    await cPage.fill('#qr-entry-phone', '9876543210');
    await cPage.locator('#btn-qr-phone-continue').click();
    await cPage.waitForSelector('[data-menu-item]', { timeout: 8000 });

    await cPage.locator('.qr-qty-btn.add').first().click();
    await cPage.locator('.qr-qty-controls button:last-child').first().click();
    await cPage.locator('#btn-qr-open-checkout').click();
    await cPage.waitForSelector('#qr-checkout-sheet:not([hidden])', { timeout: 5000 });

    await cPage.locator('.qr-pay-mode-btn[data-pay-mode="split"]').click();
    await cPage.fill('#qr-split-cash-rupees', '60');
    await cPage.waitForSelector('#qr-upi-qr-container svg', { timeout: 5000 });

    const validPngBuf = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    await cPage.setInputFiles('#qr-proof-file', {
      name: 'upi-proof.png',
      mimeType: 'image/png',
      buffer: validPngBuf,
    });
    await cPage.waitForFunction(() => (document.getElementById('qr-proof-status')?.textContent || '').includes('attached'), { timeout: 5000 });
    await cPage.screenshot({ path: path.join(QR_SAAS_PROOF_DIR, '02-customer-qr-menu-split-proof.png') });

    await cPage.locator('#btn-qr-submit-order').click();
    await cPage.waitForSelector('#qr-tracker-screen:not([hidden])', { timeout: 8000 });
    await cPage.waitForSelector('#qr-tracker-awaiting:not([hidden])', { timeout: 5000 });
    const awaitingRefCode = (await cPage.locator('#qr-awaiting-ref-code').textContent() || '').trim();
    if (!/^QR-[1-9]\d{2}$/.test(awaitingRefCode)) {
      failures.push(`[Gate 11B RefCode] ${tag}: Expected 3-digit QR-XXX ID, got "${awaitingRefCode}"`);
    }
    const confirmedVisibleEarly = await cPage.locator('#qr-tracker-confirmed').isVisible();
    if (confirmedVisibleEarly) {
      failures.push(`[Gate 11B TokenGate] ${tag}: Confirmed Token # shown before counter approval`);
    }
    await cPage.screenshot({ path: path.join(QR_UX_PATCH_PROOF_DIR, '01-customer-awaiting-qr-ref-id.png') });

    const liveBefore = await vPage.evaluate(async () => {
      const r = await fetch('/api/v1/orders/live', { credentials: 'same-origin' });
      return r.json();
    });
    if ((liveBefore.kitchenQueue || []).length !== 0 || (liveBefore.packagingQueue || []).length !== 0) {
      failures.push(`[Gate 11B Gate] ${tag}: Unapproved QR order leaked into Kitchen/Packaging`);
    }

    // 11C: Dedicated Online Orders Badge + Zero Menu Shift + Slide-Over Drawer Approval
    await vPage.waitForSelector('#online-orders-unread-badge:not([hidden])', { timeout: 10000 });
    const badgeCountText = (await vPage.locator('#online-orders-unread-badge').textContent() || '').trim();
    if (badgeCountText !== '1') {
      failures.push(`[Gate 11C Badge] ${tag}: Expected unread badge "1", got "${badgeCountText}"`);
    }
    const menuGridTopAfter = await vPage.evaluate(() => {
      const el = document.getElementById('pos-dishes-grid');
      return el ? el.getBoundingClientRect().top : -1;
    });
    if (menuGridTopBefore < 0 || Math.abs(menuGridTopAfter - menuGridTopBefore) > 0.5) {
      failures.push(`[Gate 11C ZeroShift] ${tag}: Menu grid shifted from ${menuGridTopBefore} to ${menuGridTopAfter}`);
    }
    await vPage.screenshot({ path: path.join(QR_UX_PATCH_PROOF_DIR, '02-billing-online-orders-badge-zero-shift.png') });

    // Check 360x800 trigger collision-free & hit-test
    await vPage.setViewportSize({ width: 360, height: 800 });
    await vPage.locator('#btn-online-orders-trigger').click({ trial: true });
    await vPage.setViewportSize({ width: vp.width, height: vp.height });

    // Open Online Orders drawer -> verify QR-XXX card -> Escape closes cleanly -> reopen & approve
    await vPage.locator('#btn-online-orders-trigger').click();
    await vPage.waitForSelector('#online-orders-drawer.active', { timeout: 6000 });
    await vPage.waitForSelector(`#online-orders-drawer [data-qr-ref-badge="${awaitingRefCode}"]`, { timeout: 6000 });
    await vPage.screenshot({ path: path.join(QR_UX_PATCH_PROOF_DIR, '03-billing-online-orders-drawer-open.png') });
    await vPage.screenshot({ path: path.join(QR_SAAS_PROOF_DIR, '03-counter-qr-payment-approval.png') });

    await vPage.keyboard.press('Escape');
    await vPage.waitForSelector('#online-orders-drawer.active', { state: 'detached', timeout: 5000 });
    const stillOnBill = await vPage.locator('#tab-panel-bill.active').isVisible();
    if (!stillOnBill) {
      failures.push(`[Gate 11C Escape] ${tag}: Pressing Escape on Online Orders drawer left Bill tab`);
    }

    await vPage.locator('#btn-online-orders-trigger').click();
    await vPage.waitForSelector('#online-orders-drawer.active', { timeout: 6000 });
    await vPage.locator('#online-orders-drawer [data-qr-approve]').first().click();
    await vPage.waitForSelector('#online-orders-unread-badge', { state: 'hidden', timeout: 8000 });
    await vPage.keyboard.press('Escape');
    await vPage.waitForSelector('#online-orders-drawer.active', { state: 'detached', timeout: 5000 });

    await cPage.waitForSelector('#qr-tracker-confirmed:not([hidden])', { timeout: 8000 });
    const assignedTokenText = await cPage.locator('#qr-tracker-token').textContent();
    const assignedReceiptText = await cPage.locator('#qr-tracker-receipt').textContent();
    await cPage.screenshot({ path: path.join(QR_SAAS_PROOF_DIR, '04-customer-live-payment-received.png') });

    if (!assignedTokenText || assignedTokenText.trim() === '#0') {
      failures.push(`[Gate 11C Token] ${tag}: Expected valid Token #, got "${assignedTokenText}"`);
    }

    await vPage.goto(`${baseUrl}/kitchen.html`, { waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('.kds-card', { timeout: 8000 });
    const kdsText = await vPage.locator('body').innerText();
    if (!kdsText.includes(assignedTokenText.trim())) {
      failures.push(`[Gate 11C KDS] ${tag}: Token ${assignedTokenText} missing in Kitchen`);
    }

    // 11D: Packaging Order Ready & WhatsApp
    await vPage.goto(`${baseUrl}/packaging.html`, { waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('[data-wa-ready-order-id]', { timeout: 8000 });
    await vPage.evaluate(() => {
      window.__GATE11_WA_URL__ = null;
      window.open = (u) => {
        window.__GATE11_WA_URL__ = String(u || '');
        return null;
      };
    });
    await vPage.locator('[data-wa-ready-order-id]').first().click();
    await vPage.waitForFunction(() => Boolean(window.__GATE11_WA_URL__), { timeout: 6000 });
    const waUrl = await vPage.evaluate(() => window.__GATE11_WA_URL__);
    await vPage.screenshot({ path: path.join(QR_SAAS_PROOF_DIR, '05-packaging-whatsapp-ready.png') });

    if (!waUrl || !waUrl.startsWith('https://wa.me/919876543210?text=')) {
      failures.push(`[Gate 11D WA URL] ${tag}: Invalid WhatsApp URL: ${waUrl}`);
    } else {
      const decoded = decodeURIComponent(waUrl.split('?text=')[1]);
      if (!decoded.includes(assignedTokenText.trim()) || !decoded.includes('Gate11 Paneer Roll')) {
        failures.push(`[Gate 11D WA Text] ${tag}: Missing token/item in WhatsApp message: ${decoded}`);
      }
      if (assignedReceiptText && !decoded.includes(assignedReceiptText.replace('Receipt: ', '').trim())) {
        failures.push(`[Gate 11D WA Receipt] ${tag}: Missing receipt in WhatsApp message`);
      }
    }

    await cPage.waitForSelector('#qr-step-ready.active', { timeout: 8000 });

    // 11E: Dine-In Table QR Flow (?table=T1)
    await cPage.evaluate(() => localStorage.clear());
    await cPage.goto(`${baseUrl}/order/${encodeURIComponent(stallSlug)}?table=T1`, { waitUntil: 'domcontentloaded' });
    await cPage.waitForSelector('#qr-phone-gate:not([hidden])', { timeout: 8000 });
    await cPage.fill('#qr-entry-phone', '9876543211');
    await cPage.locator('#btn-qr-phone-continue').click();
    await cPage.waitForSelector('#qr-order-context-badge', { timeout: 8000 });
    const ctxBadge = await cPage.locator('#qr-order-context-badge').textContent();
    if (!ctxBadge || !ctxBadge.includes('Table 1')) {
      failures.push(`[Gate 11E Table Badge] ${tag}: Expected "Table 1" badge, got "${ctxBadge}"`);
    }

    await cPage.locator('.qr-qty-btn.add').first().click();
    await cPage.locator('#btn-qr-open-checkout').click();
    await cPage.waitForSelector('#qr-checkout-sheet:not([hidden])', { timeout: 5000 });
    await cPage.locator('#btn-qr-submit-order').click();
    await cPage.waitForSelector('#qr-tracker-awaiting:not([hidden])', { timeout: 8000 });

    await vPage.goto(`${baseUrl}/billing.html`, { waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('#online-orders-unread-badge:not([hidden])', { timeout: 10000 });
    await vPage.locator('#btn-online-orders-trigger').click();
    await vPage.waitForSelector('#online-orders-drawer.active [data-qr-approve]', { timeout: 8000 });
    await vPage.locator('#online-orders-drawer [data-qr-approve]').first().click();
    await cPage.waitForSelector('#qr-tracker-confirmed:not([hidden])', { timeout: 8000 });

    await vPage.goto(`${baseUrl}/kitchen.html`, { waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('.kds-card', { timeout: 8000 });
    const kdsTableText = await vPage.locator('body').innerText();
    if (!kdsTableText.includes('TABLE 1 (QR)')) {
      failures.push(`[Gate 11E KDS Table] ${tag}: Expected "TABLE 1 (QR)" in Kitchen`);
    }

    if (unexpected5xx.length > 0) failures.push(`[Gate 11 5xx] ${tag}: ${unexpected5xx.join(' | ')}`);
    if (vendorErrors.length > 0) failures.push(`[Gate 11 VendorErrors] ${tag}: ${vendorErrors.join(' | ')}`);
    if (customerErrors.length > 0) failures.push(`[Gate 11 CustomerErrors] ${tag}: ${customerErrors.join(' | ')}`);
    if (adminErrors.length > 0) failures.push(`[Gate 11 AdminErrors] ${tag}: ${adminErrors.join(' | ')}`);
  } finally {
    await vendorContext.close();
    await customerContext.close();
    await adminContext.close();
  }
}

async function runRealDbGate12(browser, baseUrl, failures) {
  const tag = 'Gate 12 (390x844)';
  fs.mkdirSync(PAIR_KIOSK_PROOF_DIR, { recursive: true });
  const viewport = { width: 390, height: 844 };

  const vendorContext = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
  const kitchenContext = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
  const packContext = await browser.newContext({ viewport, hasTouch: true, isMobile: true });

  const vPage = await vendorContext.newPage();
  const kPage = await kitchenContext.newPage();
  const pPage = await packContext.newPage();

  const unexpected5xx = [];
  const errors = [];
  let allowExpected401Or403 = false;

  [vPage, kPage, pPage].forEach((p) => {
    p.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    p.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (allowExpected401Or403 && (txt.includes('401') || txt.includes('403'))) return;
        errors.push(`console.error: ${txt}`);
      }
    });
    p.on('response', (res) => {
      if (res.status() >= 500) unexpected5xx.push(`${res.status()} ${res.url()}`);
    });
  });

  try {
    // 1. Register fresh owner stall
    const randPhone = `95${Math.floor(10000000 + Math.random() * 89999999)}`;
    await vPage.goto(`${baseUrl}/login.html`, { waitUntil: 'domcontentloaded' });
    const regResult = await vPage.evaluate(async ({ phone }) => {
      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
        credentials: 'same-origin',
        body: JSON.stringify({
          phone,
          password: 'Gate12Pass@2026',
          businessName: 'Gate12 Kiosk Stall',
          ownerName: 'Gate12 Owner',
          city: 'Hyderabad',
          edition: 'cloud',
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.vendor) {
        localStorage.setItem('frose_session_active', '1');
        localStorage.setItem('frose_current_vendor', JSON.stringify(body.vendor));
      }
      return { ok: res.ok, status: res.status };
    }, { phone: randPhone });

    if (!regResult.ok) {
      failures.push(`[Gate 12 Setup] ${tag}: Failed to register stall (${regResult.status})`);
      return;
    }

    // 2. Owner opens Settings and generates Kitchen Pairing QR
    await vPage.goto(`${baseUrl}/billing.html`, { waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]', { timeout: 8000 });
    await vPage.locator('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]').click();
    await vPage.waitForSelector('#btn-pair-kitchen-qr', { timeout: 8000 });
    await vPage.locator('#btn-pair-kitchen-qr').click();
    await vPage.waitForSelector('#device-pairing-sheet.active #btn-copy-pairing-link[data-pair-url]', { timeout: 8000 });
    const kitchenPairUrl = await vPage.locator('#btn-copy-pairing-link').getAttribute('data-pair-url');
    await vPage.screenshot({ path: path.join(PAIR_KIOSK_PROOF_DIR, '01-settings-pairing-qr.png') });
    await vPage.keyboard.press('Escape');

    if (!kitchenPairUrl || !kitchenPairUrl.includes('?pair=')) {
      failures.push(`[Gate 12A QR] ${tag}: Invalid kitchen pair URL: ${kitchenPairUrl}`);
      return;
    }

    // 3. 12A: Fresh isolated phone visits kitchenPairUrl -> zero login, ?pair= scrubbed, kiosk header
    await kPage.goto(kitchenPairUrl, { waitUntil: 'domcontentloaded' });
    await kPage.waitForSelector('#kds-kiosk-pill', { state: 'visible', timeout: 10000 });
    await kPage.waitForFunction(() => !window.location.search.includes('pair='), { timeout: 6000 });

    if (kPage.url().includes('/login')) {
      failures.push(`[Gate 12A NoLogin] ${tag}: Kitchen pairing bounced to /login`);
    }
    const kBackVisible = await kPage.locator('#btn-kitchen-back').isVisible();
    const kStationsVisible = await kPage.locator('#btn-open-station').isVisible();
    const kDisconnectVisible = await kPage.locator('#btn-kiosk-disconnect').isVisible();
    if (kBackVisible || kStationsVisible || !kDisconnectVisible) {
      failures.push(`[Gate 12A Header] ${tag}: backVisible=${kBackVisible} stationsVisible=${kStationsVisible} disconnectVisible=${kDisconnectVisible}`);
    }
    await kPage.waitForTimeout(800);
    await kPage.screenshot({ path: path.join(PAIR_KIOSK_PROOF_DIR, '02-kitchen-kiosk-mode.png') });

    // 4. 12B: Strict Kiosk UI & API Lockdown
    for (const forbiddenRoute of ['/billing.html', '/index.html', '/packaging.html']) {
      await kPage.goto(`${baseUrl}${forbiddenRoute}`, { waitUntil: 'domcontentloaded' });
      await kPage.waitForFunction(() => window.location.pathname.endsWith('/kitchen.html'), { timeout: 6000 });
    }

    allowExpected401Or403 = true;
    const apiBlockCheck = await kPage.evaluate(async () => {
      const r1 = await fetch('/api/v1/galla/report', { credentials: 'same-origin' });
      const r2 = await fetch('/api/v1/orders/qr-pending', { credentials: 'same-origin' });
      const r3 = await fetch('/api/v1/menu', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-FROSE-CSRF': '1' },
        body: JSON.stringify({ name: 'Hack', pricePaise: 100 }),
      });
      return [r1.status, r2.status, r3.status];
    });
    allowExpected401Or403 = false;
    if (apiBlockCheck.some((s) => s !== 403)) {
      failures.push(`[Gate 12B RBAC] ${tag}: Expected [403,403,403], got ${JSON.stringify(apiBlockCheck)}`);
    }

    // 5. 12C: Packaging Passwordless Pairing & Isolation
    await vPage.locator('#btn-pair-packer-qr').click();
    await vPage.waitForSelector('#device-pairing-sheet.active #btn-copy-pairing-link[data-pair-url]', { timeout: 8000 });
    const packPairUrl = await vPage.locator('#btn-copy-pairing-link').getAttribute('data-pair-url');
    await vPage.keyboard.press('Escape');

    await pPage.goto(packPairUrl, { waitUntil: 'domcontentloaded' });
    await pPage.waitForSelector('#pack-kiosk-pill', { state: 'visible', timeout: 10000 });
    await pPage.waitForFunction(() => !window.location.search.includes('pair='), { timeout: 6000 });
    if (pPage.url().includes('/login')) {
      failures.push(`[Gate 12C NoLogin] ${tag}: Packaging pairing bounced to /login`);
    }
    await pPage.waitForTimeout(800);
    await pPage.screenshot({ path: path.join(PAIR_KIOSK_PROOF_DIR, '03-packaging-kiosk-mode.png') });

    for (const forbiddenRoute of ['/kitchen.html', '/billing.html']) {
      await pPage.goto(`${baseUrl}${forbiddenRoute}`, { waitUntil: 'domcontentloaded' });
      await pPage.waitForFunction(() => window.location.pathname.endsWith('/packaging.html'), { timeout: 6000 });
    }

    // 6. 12D: Instant Owner Revocation
    await vPage.reload({ waitUntil: 'domcontentloaded' });
    await vPage.waitForSelector('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]', { timeout: 8000 });
    await vPage.locator('.saas-bottom-nav .saas-nav-tab[data-tab="settings"]').click();
    await vPage.waitForSelector('button:has-text("Revoke")', { timeout: 8000 });
    // Revoke the Kitchen Display (last or matching row)
    const revokeTarget = vPage.locator('.pos-cart-row', { hasText: 'Kitchen' }).locator('button:has-text("Revoke")').first();
    await revokeTarget.click();
    await vPage.waitForTimeout(400);

    allowExpected401Or403 = true;
    await kPage.waitForSelector('#frose-kiosk-status-overlay', { timeout: 8000 });
    const revokedText = await kPage.locator('#frose-kiosk-status-overlay').innerText();
    if (!revokedText.includes('Access Revoked by Owner')) {
      failures.push(`[Gate 12D Overlay] ${tag}: Expected "Access Revoked by Owner", got "${revokedText}"`);
    }
    await kPage.screenshot({ path: path.join(PAIR_KIOSK_PROOF_DIR, '04-kitchen-revoked-screen.png') });

    const postRevokeStatus = await kPage.evaluate(async () => {
      const r = await fetch('/api/v1/orders/live', { credentials: 'same-origin' });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    });
    allowExpected401Or403 = false;
    if (postRevokeStatus.status !== 401 || postRevokeStatus.body?.code !== 'DEVICE_REVOKED') {
      failures.push(`[Gate 12D API] ${tag}: Expected 401 DEVICE_REVOKED, got ${JSON.stringify(postRevokeStatus)}`);
    }

    if (unexpected5xx.length > 0) failures.push(`[Gate 12 5xx] ${tag}: ${unexpected5xx.join(' | ')}`);
    if (errors.length > 0) failures.push(`[Gate 12 ConsoleErrors] ${tag}: ${errors.join(' | ')}`);
  } finally {
    await vendorContext.close();
    await kitchenContext.close();
    await packContext.close();
  }
}

async function main() {
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  fs.mkdirSync(PROD_PROOF_DIR, { recursive: true });
  const server = await startLocalServerIfNeeded();
  const { chromium } = resolvePlaywright();
  const executablePath = resolveChromiumExecutable();
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const failures = [];

  try {
    for (const vp of MOBILE_VIEWPORTS) {
      await runBillingFlows(browser, server.baseUrl, vp, failures);
      await runCrossPortalFlow(browser, server.baseUrl, vp, failures);
    }
    await runAuthNavLifecycleGate(browser, server.baseUrl, failures);
    await runRealDbGate10(browser, server.baseUrl, failures);
    await runRealDbGate11(browser, server.baseUrl, failures);
    await runRealDbGate12(browser, server.baseUrl, failures);
  } finally {
    await browser.close();
    await server.stop();
  }

  if (failures.length > 0) {
    console.error(`E2E FLOWS FAILED (${failures.length} issues):\n` + failures.join('\n'));
    process.exit(1);
  }
  console.log('ALL GATE 8, GATE 9, GATE 10, GATE 11 & GATE 12 (REAL-DB) E2E BUSINESS FLOWS PASSED WITH 0 FAILURES.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
