import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const clientDir = path.resolve(__dirname, '../../client');

function readClient(relPath: string): string {
  return fs.readFileSync(path.join(clientDir, relPath), 'utf8');
}

describe('AUTH-NAV-01: Post-Login Landing, Logout Cleanup & bfcache Protection', () => {
  it('login-page.js redirects vendor login to /index.html via location.replace and never redirects to /billing', () => {
    const loginJs = readClient('js/login-page.js');
    expect(loginJs).not.toContain('/billing?setup=1');
    expect(loginJs).not.toContain('/billing.html');
    expect(loginJs).toMatch(/window\.location\.replace\(\s*['"]\/index\.html['"]\s*\)/);
    expect(loginJs).toMatch(/window\.location\.replace\(\s*['"]\/admin\.html['"]\s*\)/);
  });

  it('login-page.js checks active session on load and pageshow (bfcache) to prevent credential screen bounce', () => {
    const loginJs = readClient('js/login-page.js');
    expect(loginJs).toContain("addEventListener('pageshow'");
    expect(loginJs).toContain('frose_session_active');
    expect(loginJs).toMatch(/persisted/);
  });

  it('idb-store.js clearSessionStorageKeys wipes frose_nav_stack_v1 and returnTo/next keys', () => {
    const idbJs = readClient('js/idb-store.js');
    expect(idbJs).toContain('frose_nav_stack_v1');
    expect(idbJs).toContain('sessionStorage');
    expect(idbJs).toContain('returnTo');
  });

  it('all portal logout handlers use window.location.replace("/login.html") and wipe nav stack', () => {
    const files = ['js/index-page.js', 'js/dom-events.js', 'js/kitchen.js', 'js/packaging.js'];
    for (const file of files) {
      const src = readClient(file);
      expect(src).not.toMatch(/window\.location\.href\s*=\s*['"]\/login\.html['"]/);
      expect(src).toMatch(/window\.location\.replace\(\s*['"]\/login\.html['"]\s*\)/);
    }
  });
});
