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

async function waitForServer(baseUrl, timeoutMs = 15000) {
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

async function main() {
  fs.mkdirSync(PROOF_DIR, { recursive: true });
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
  } finally {
    await browser.close();
    await server.stop();
  }

  if (failures.length > 0) {
    console.error(`E2E FLOWS FAILED (${failures.length} issues):\n` + failures.join('\n'));
    process.exit(1);
  }
  console.log('ALL GATE 8 & GATE 9 E2E BUSINESS FLOWS PASSED WITH 0 FAILURES.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
