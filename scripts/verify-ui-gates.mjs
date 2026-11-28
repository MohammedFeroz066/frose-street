#!/usr/bin/env node
/**
 * FROSE Street — Permanent Playwright Anti-Overlap, Hit-Test & Brand UX Gate
 * Runs across all 8 portals x 3 viewports (360x800, 390x844, 1280x800) x 3 themes (light, dark, sunlight).
 *
 * Enforces 6 hard gates:
 *  1. Zero 2D Element Collision (> 1px intersection in headers/navs/toolbars/docks = FAIL)
 *  2. True Hit-Test & Clickability (elementsFromPoint + Playwright .click({ trial: true }) + >=44x44px mobile targets)
 *  3. Root vs. Child Back-Button Architecture (0 on index/login/admin; >=1 visible+clickable on billing/kitchen/packaging/menu-setup/register)
 *  4. Brand Palette Regression Guard (zero legacy maroon/burgundy hexes in source or computed chrome)
 *  5. Real Asset & Manifest Cache-Busting Gate (manifest.json icons exist, valid PNG dimensions, versioned filenames)
 *  6. Zero Console/Page/CSP Errors & Zero Horizontal Overflow
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const CLIENT_DIR = path.join(ROOT, 'client');
const SCREENSHOT_DIR = path.join(ROOT, '_ui_gate_screenshots');

const ROOT_PORTALS = ['/index.html', '/login.html', '/admin.html'];
const CHILD_PORTALS = ['/billing.html', '/kitchen.html', '/packaging.html', '/menu-setup.html', '/register.html'];
const ALL_PORTALS = [...ROOT_PORTALS, ...CHILD_PORTALS];

const VIEWPORTS = [
  { name: '360x800', width: 360, height: 800, mobile: true },
  { name: '390x844', width: 390, height: 844, mobile: true },
  { name: '1280x800', width: 1280, height: 800, mobile: false },
];

const THEMES = ['light', 'dark', 'sunlight'];
const SCREENSHOT_PORTALS = new Set(['/index.html', '/kitchen.html', '/packaging.html', '/billing.html']);
const LEGACY_MAROON_RE = /#(?:5B0612|700A18|2A0A10|FFF5F6)\b/i;

function resolvePlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require('playwright');
  } catch {
    const npxRoot = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
    if (fs.existsSync(npxRoot)) {
      for (const dir of fs.readdirSync(npxRoot)) {
        const candidate = path.join(npxRoot, dir, 'node_modules', 'playwright');
        if (fs.existsSync(candidate)) {
          return require(candidate);
        }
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

function runStaticAssetAndPaletteGates() {
  const failures = [];

  // Gate 4: Brand Palette Regression Guard (static source scan)
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(html|css|js)$/i.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        const match = content.match(LEGACY_MAROON_RE);
        if (match) {
          failures.push(`[Gate 4 Static] Legacy maroon token ${match[0]} found in ${path.relative(ROOT, full)}`);
        }
      }
    }
  };
  walk(CLIENT_DIR);

  // Gate 5: Real Asset & Manifest Cache-Busting Gate
  const manifestPath = path.join(CLIENT_DIR, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  if (icons.length < 4) {
    failures.push(`[Gate 5] manifest.json must declare at least 4 icons (found ${icons.length})`);
  }

  for (const icon of icons) {
    if (!/-v\d+\.png$/i.test(icon.src)) {
      failures.push(`[Gate 5] manifest.json icon src must be versioned (e.g. -v2.png): ${icon.src}`);
    }
    const diskPath = path.join(CLIENT_DIR, String(icon.src).replace(/^\//, ''));
    if (!fs.existsSync(diskPath)) {
      failures.push(`[Gate 5] manifest.json icon missing on disk: ${icon.src}`);
      continue;
    }
    const buf = fs.readFileSync(diskPath);
    const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (!isPng) {
      failures.push(`[Gate 5] Invalid PNG header for ${icon.src}`);
      continue;
    }
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (`${w}x${h}` !== icon.sizes) {
      failures.push(`[Gate 5] PNG dimension mismatch for ${icon.src}: expected ${icon.sizes}, got ${w}x${h}`);
    }
  }

  return failures;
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

  const port = 3456;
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
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    },
  };
}

async function main() {
  const staticFailures = runStaticAssetAndPaletteGates();
  if (staticFailures.length > 0) {
    console.error(staticFailures.join('\n'));
    process.exit(1);
  }

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const server = await startLocalServerIfNeeded();
  const { chromium } = resolvePlaywright();
  const executablePath = resolveChromiumExecutable();
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  const failures = [];
  let checksRun = 0;

  try {
    for (const vp of VIEWPORTS) {
      for (const theme of THEMES) {
        // Save screenshots on default light theme mobile viewports, and test all 3 themes
        for (const portal of ALL_PORTALS) {
          const context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height },
            deviceScaleFactor: 1,
          });
          const page = await context.newPage();

          const consoleErrors = [];
          const pageErrors = [];
          const cspViolations = [];

          page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
          });
          page.on('pageerror', (err) => pageErrors.push(String(err)));

          await page.route('**/api/**', async (route) => {
            const url = route.request().url();
            if (url.includes('/api/auth/me')) {
              return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  status: 'ok',
                  data: {
                    vendor: {
                      id: 1,
                      stallName: 'Test Stall',
                      role: portal === '/admin.html' ? 'superadmin' : 'vendor',
                      isSuperadmin: portal === '/admin.html',
                    },
                  },
                }),
              });
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ status: 'ok', data: { items: [], orders: [], categories: [], vendors: [] } }),
            });
          });

          await page.addInitScript(
            ({ t, isAdmin }) => {
              try {
                localStorage.setItem('frose_theme', t);
                localStorage.setItem('frose_session_active', '1');
                localStorage.setItem(
                  'frose_current_vendor',
                  JSON.stringify({
                    id: 1,
                    stallName: 'Test Stall',
                    role: isAdmin ? 'superadmin' : 'vendor',
                    isSuperadmin: isAdmin,
                  })
                );
                sessionStorage.setItem('frose_cold_launch_v1', '1');
              } catch {}
              document.addEventListener('securitypolicyviolation', (e) => {
                window.__froseCspErrors = window.__froseCspErrors || [];
                window.__froseCspErrors.push(`${e.violatedDirective}:${e.blockedURI}`);
              });
            },
            { t: theme, isAdmin: portal === '/admin.html' }
          );

          await page.goto(`${server.baseUrl}${portal}`, { waitUntil: 'domcontentloaded' });
          await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
          await page.waitForTimeout(250);

          const label = `${portal} [${vp.name} | ${theme}]`;
          checksRun += 1;

          // Gate 6: Console / Page / CSP / Horizontal Overflow
          const cspList = await page.evaluate(() => window.__froseCspErrors || []);
          cspViolations.push(...cspList);
          if (consoleErrors.length > 0) failures.push(`[Gate 6 Console] ${label}: ${consoleErrors.join(' | ')}`);
          if (pageErrors.length > 0) failures.push(`[Gate 6 PageError] ${label}: ${pageErrors.join(' | ')}`);
          if (cspViolations.length > 0) failures.push(`[Gate 6 CSP] ${label}: ${cspViolations.join(' | ')}`);

          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          if (overflow.scrollWidth > overflow.clientWidth + 1) {
            failures.push(`[Gate 6 Overflow] ${label}: scrollWidth=${overflow.scrollWidth} > clientWidth=${overflow.clientWidth}`);
          }

          // Gate 3: Root vs. Child Back-Button Architecture
          const backCount = await page.locator('[data-nav-back]').count();
          if (ROOT_PORTALS.includes(portal)) {
            if (backCount > 0) {
              failures.push(`[Gate 3 Root Back] ${label}: Root portal must have 0 [data-nav-back], found ${backCount}`);
            }
          } else {
            if (backCount < 1) {
              failures.push(`[Gate 3 Child Back] ${label}: Child portal missing [data-nav-back]`);
            } else {
              const backBtn = page.locator('[data-nav-back]').first();
              const visible = await backBtn.isVisible();
              if (!visible) {
                failures.push(`[Gate 3 Child Back] ${label}: [data-nav-back] is not visible`);
              } else {
                try {
                  await backBtn.click({ trial: true, timeout: 2000 });
                } catch (err) {
                  failures.push(`[Gate 2/3 Back Click] ${label}: [data-nav-back] not clickable: ${err.message}`);
                }
              }
            }
          }

          // Gate 1 & Gate 2 & Gate 4 (DOM): Collision, Hit-Test, Touch Target >=44px, Computed Maroon Check
          const domReport = await page.evaluate((isMobile) => {
            const isVisible = (el) => {
              const style = window.getComputedStyle(el);
              if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return false;
              const rect = el.getBoundingClientRect();
              return rect.width > 1 && rect.height > 1;
            };

            const containers = Array.from(
              document.querySelectorAll('header, .nav-tabs-bar, .bottom-dock-nav, .saas-bottom-nav')
            ).filter(isVisible);

            const collisions = [];
            const hitFailures = [];
            const touchFailures = [];
            const maroonFailures = [];
            const interactiveCoords = [];

            for (const container of containers) {
              const items = Array.from(
                container.querySelectorAll('button, a, [role="tab"], .kds-stat-pill, .pos-sync-pill, .header-user-badge')
              ).filter((el) => {
                if (!isVisible(el)) return false;
                // Exclude nested child if parent interactive element is already in list
                return !el.parentElement?.closest('button, a, [role="tab"]');
              });

              for (let i = 0; i < items.length; i += 1) {
                const a = items[i];
                const ra = a.getBoundingClientRect();

                // Pairwise 2D collision check (>1px overlap in both axes)
                for (let j = i + 1; j < items.length; j += 1) {
                  const b = items[j];
                  if (a.contains(b) || b.contains(a)) continue;
                  const rb = b.getBoundingClientRect();
                  const overlapX = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
                  const overlapY = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
                  if (overlapX > 1 && overlapY > 1) {
                    collisions.push(
                      `${a.tagName}#${a.id || a.className} overlaps ${b.tagName}#${b.id || b.className} by ${overlapX.toFixed(1)}x${overlapY.toFixed(1)}px`
                    );
                  }
                }

                // Hit-test & touch target check for interactive controls
                if (a.matches('button, a, [role="tab"], [data-nav-back]')) {
                  const cx = ra.left + ra.width / 2;
                  const cy = ra.top + ra.height / 2;
                  const stack = document.elementsFromPoint(cx, cy);
                  const topEl = stack[0];
                  if (!topEl || (topEl !== a && !a.contains(topEl))) {
                    hitFailures.push(
                      `${a.tagName}#${a.id || a.className} blocked at (${cx.toFixed(0)},${cy.toFixed(0)}) by ${topEl ? `${topEl.tagName}#${topEl.id || topEl.className}` : 'null'}`
                    );
                  }
                  interactiveCoords.push({ id: a.id || a.className, tag: a.tagName });

                  if (
                    isMobile &&
                    a.matches('[data-nav-back], .btn-icon-header, .saas-icon-btn, .btn-nav-pin, .btn-dock-add-order, .admin-header-btn')
                  ) {
                    if (ra.width < 43.5 || ra.height < 43.5) {
                      touchFailures.push(
                        `${a.tagName}#${a.id || a.className} touch target ${ra.width.toFixed(1)}x${ra.height.toFixed(1)} < 44x44`
                      );
                    }
                  }
                }
              }
            }

            // Gate 4 Computed Maroon Check
            for (const el of Array.from(document.querySelectorAll('header, .btn-hero-reports, .btn-dock-add-order, .nav-tab-pill.active'))) {
              if (!isVisible(el)) continue;
              const cs = window.getComputedStyle(el);
              if (/rgb\((91,\s*6,\s*18|112,\s*10,\s*24|42,\s*10,\s*16)\)/.test(cs.backgroundColor)) {
                maroonFailures.push(`${el.tagName}.${el.className} has legacy maroon backgroundColor ${cs.backgroundColor}`);
              }
            }

            return { collisions, hitFailures, touchFailures, maroonFailures, interactiveCount: interactiveCoords.length };
          }, vp.mobile);

          for (const c of domReport.collisions) failures.push(`[Gate 1 Collision] ${label}: ${c}`);
          for (const h of domReport.hitFailures) failures.push(`[Gate 2 HitTest] ${label}: ${h}`);
          for (const t of domReport.touchFailures) failures.push(`[Gate 2 TouchTarget] ${label}: ${t}`);
          for (const m of domReport.maroonFailures) failures.push(`[Gate 4 ComputedMaroon] ${label}: ${m}`);

          // Gate 7: Global Visible-Text Corruption Scanner
          const textCorruption = await page.evaluate(() => {
            const text = document.body ? document.body.innerText || '' : '';
            const patterns = [
              { name: 'raw-braces', re: /\{[a-zA-Z_][a-zA-Z0-9_.-]*\}/g },
              { name: 'double-braces', re: /\{\{.*?\}\}/g },
              { name: 'template-expr', re: /\$\{.*?\}/g },
              { name: 'undefined-word', re: /\bundefined\b/g },
              { name: 'nan-word', re: /\bNaN\b/g },
              { name: 'object-coercion', re: /\[object Object\]/g },
            ];
            const hits = [];
            for (const p of patterns) {
              const m = text.match(p.re);
              if (m && m.length > 0) {
                hits.push(`${p.name}: ${m.slice(0, 3).join(', ')}`);
              }
            }
            return hits;
          });
          for (const tc of textCorruption) {
            failures.push(`[Gate 7 TextCorruption] ${label}: ${tc}`);
          }

          // Save visual proof screenshots on mobile light theme for key portals
          if (vp.mobile && theme === 'light' && SCREENSHOT_PORTALS.has(portal)) {
            const slug = portal.replace(/^\//, '').replace('.html', '');
            await page.screenshot({
              path: path.join(SCREENSHOT_DIR, `${slug}-${vp.name}-${theme}.png`),
              fullPage: false,
            });
          }

          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    await server.stop();
  }

  console.log(`UI Gates checked ${checksRun} portal/viewport/theme combinations.`);
  if (failures.length > 0) {
    console.error(`FAILED (${failures.length} issues):\n` + failures.join('\n'));
    process.exit(1);
  }
  console.log('ALL 7 UI/UX & TEXT-CORRUPTION GATES PASSED WITH 0 FAILURES.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
