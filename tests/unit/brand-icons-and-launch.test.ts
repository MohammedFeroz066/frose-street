import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const ICONS_DIR = path.join(ROOT, 'client', 'icons');

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  expect(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
  // IHDR chunk starts at byte 8 (4 bytes len, 4 bytes 'IHDR', 4 bytes width, 4 bytes height)
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

describe('BRAND-01: Precision Vector Assets & Adaptive PWA Icons', () => {
  const requiredFiles = [
    'frose-mark.svg',
    'favicon-v2.svg',
    'favicon-32-v2.png',
    'icon-192-v2.png',
    'icon-512-v2.png',
    'icon-maskable-192-v2.png',
    'icon-maskable-512-v2.png',
    'apple-touch-icon-v2.png',
    'logo-lockup-light.svg',
    'logo-lockup-dark.svg',
  ];

  it('creates all required vector and PNG brand icon assets in client/icons/', () => {
    for (const file of requiredFiles) {
      const fullPath = path.join(ICONS_DIR, file);
      expect(fs.existsSync(fullPath), `Missing icon asset: ${file}`).toBe(true);
      expect(fs.statSync(fullPath).size, `Empty icon asset: ${file}`).toBeGreaterThan(100);
    }
  });

  it('generates PNGs with valid PNG headers and exact required dimensions', () => {
    const expectedDims: Record<string, [number, number]> = {
      'favicon-32-v2.png': [32, 32],
      'icon-192-v2.png': [192, 192],
      'icon-512-v2.png': [512, 512],
      'icon-maskable-192-v2.png': [192, 192],
      'icon-maskable-512-v2.png': [512, 512],
      'apple-touch-icon-v2.png': [180, 180],
    };

    for (const [file, [w, h]] of Object.entries(expectedDims)) {
      const dims = readPngDimensions(path.join(ICONS_DIR, file));
      expect(dims, `Wrong dimensions for ${file}`).toEqual({ width: w, height: h });
    }
  });

  it('uses valid SVG markup with brand palette and zero watermark elements', () => {
    const markSvg = fs.readFileSync(path.join(ICONS_DIR, 'frose-mark.svg'), 'utf8');
    expect(markSvg).toContain('<svg');
    expect(markSvg).toContain('#10B981');
    expect(markSvg).toContain('#047857');
    expect(markSvg).toContain('#0F172A');
    expect(markSvg).not.toContain('<text');

    const faviconSvg = fs.readFileSync(path.join(ICONS_DIR, 'favicon-v2.svg'), 'utf8');
    expect(faviconSvg).toContain('<svg');
    expect(faviconSvg).toContain('#F4F7F6');

    const lightLockup = fs.readFileSync(path.join(ICONS_DIR, 'logo-lockup-light.svg'), 'utf8');
    expect(lightLockup).toContain('FROSE');
    expect(lightLockup).toContain('STREET');
    expect(lightLockup).toContain('#0F172A');
    expect(lightLockup).toContain('#059669');

    const darkLockup = fs.readFileSync(path.join(ICONS_DIR, 'logo-lockup-dark.svg'), 'utf8');
    expect(darkLockup).toContain('FROSE');
    expect(darkLockup).toContain('STREET');
    expect(darkLockup).toContain('#F8FAFC');
    expect(darkLockup).toContain('#34D399');
  });
});

describe('BRAND-02: PWA Manifest, HTML Head Links & Service Worker Precache', () => {
  const portalHtmlFiles = [
    'index.html',
    'login.html',
    'register.html',
    'billing.html',
    'menu-setup.html',
    'kitchen.html',
    'packaging.html',
    'admin.html',
  ];

  it('configures client/manifest.json with id="/", brand colors, and separate any/maskable icons', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'client', 'manifest.json'), 'utf8')
    );
    expect(manifest.id).toBe('/');
    expect(manifest.background_color.toUpperCase()).toBe('#F4F7F6');
    expect(manifest.theme_color.toUpperCase()).toBe('#0F172A');

    const icons: Array<{ src: string; sizes: string; purpose: string }> = manifest.icons || [];
    expect(icons.some((i) => i.purpose === 'any maskable')).toBe(false);
    expect(icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: '/icons/icon-192-v2.png', sizes: '192x192', purpose: 'any' }),
        expect.objectContaining({ src: '/icons/icon-512-v2.png', sizes: '512x512', purpose: 'any' }),
        expect.objectContaining({ src: '/icons/icon-maskable-192-v2.png', sizes: '192x192', purpose: 'maskable' }),
        expect.objectContaining({ src: '/icons/icon-maskable-512-v2.png', sizes: '512x512', purpose: 'maskable' }),
      ])
    );

    for (const icon of icons) {
      const diskPath = path.join(ROOT, 'client', icon.src.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Manifest icon missing on disk: ${icon.src}`).toBe(true);
    }
  });

  it('includes favicon-v2.svg, favicon-32-v2.png, and apple-touch-icon-v2.png in all 8 portal HTML heads', () => {
    for (const file of portalHtmlFiles) {
      const html = fs.readFileSync(path.join(ROOT, 'client', file), 'utf8');
      expect(html, `${file} missing favicon-v2.svg`).toContain('href="/icons/favicon-v2.svg"');
      expect(html, `${file} missing favicon-32-v2.png`).toContain('href="/icons/favicon-32-v2.png"');
      expect(html, `${file} missing apple-touch-icon-v2.png`).toContain('href="/icons/apple-touch-icon-v2.png"');
      expect(html, `${file} missing manifest.json`).toContain('href="/manifest.json"');
      expect(html, `${file} missing theme-color`).toContain('name="theme-color"');
    }
  });

  it('precaches all new brand SVGs and PNGs in client/sw.js', () => {
    const sw = fs.readFileSync(path.join(ROOT, 'client', 'sw.js'), 'utf8');
    const expectedAssets = [
      '/icons/frose-mark.svg',
      '/icons/favicon-v2.svg',
      '/icons/favicon-32-v2.png',
      '/icons/icon-192-v2.png',
      '/icons/icon-512-v2.png',
      '/icons/icon-maskable-192-v2.png',
      '/icons/icon-maskable-512-v2.png',
      '/icons/apple-touch-icon-v2.png',
      '/icons/logo-lockup-light.svg',
      '/icons/logo-lockup-dark.svg',
    ];
    for (const asset of expectedAssets) {
      expect(sw, `sw.js missing precache entry for ${asset}`).toContain(asset);
    }
  });
});

describe('BRAND-03: Cold-Launch Splash, Unified Header Lockups & app.js Fix', () => {
  const portalHtmlFiles = [
    'index.html',
    'login.html',
    'register.html',
    'billing.html',
    'menu-setup.html',
    'kitchen.html',
    'packaging.html',
    'admin.html',
  ];

  it('implements CSP-safe inline-SVG cold-launch splash in client/js/launch-splash.js with sessionStorage guard', () => {
    const splashPath = path.join(ROOT, 'client', 'js', 'launch-splash.js');
    expect(fs.existsSync(splashPath)).toBe(true);
    const src = fs.readFileSync(splashPath, 'utf8');
    expect(src).toContain('frose_cold_launch_v1');
    expect(src).toContain('sessionStorage');
    expect(src).toContain('createElementNS');
    expect(src).toContain('http://www.w3.org/2000/svg');
    expect(src).toContain('FROSE');
    expect(src).toContain('STREET');
    expect(src).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML/);
    expect(src).not.toMatch(/<use\b|stroke-dashoffset|clip-path/);
  });

  it('defines staged GPU-only cold-launch splash and reduced-motion styles in client/css/ui-kit.css', () => {
    const css = fs.readFileSync(path.join(ROOT, 'client', 'css', 'ui-kit.css'), 'utf8');
    expect(css).toContain('.frose-launch-splash');
    expect(css).toContain('.frose-launch-emblem');
    expect(css).toContain('.frose-launch-wordmark');
    expect(css).toContain('.frose-launch-shimmer-bar');
    expect(css).toContain('prefers-reduced-motion');
    expect(css).not.toMatch(/stroke-dashoffset|clip-path/);
  });

  it('loads launch-splash.js on all 6 entry pages and precaches it in client/sw.js', () => {
    const sw = fs.readFileSync(path.join(ROOT, 'client', 'sw.js'), 'utf8');
    expect(sw).toContain('/js/launch-splash.js');

    for (const entry of ['index.html', 'login.html', 'billing.html', 'kitchen.html', 'packaging.html', 'admin.html']) {
      const html = fs.readFileSync(path.join(ROOT, 'client', entry), 'utf8');
      expect(html, `${entry} missing launch-splash.js`).toContain('/js/launch-splash.js');
    }
  });

  it('uses direct inline SVG brand emblem lockups across all 8 portal HTML pages (no <use>, clip-path, or stroke-dashoffset)', () => {
    for (const file of portalHtmlFiles) {
      const html = fs.readFileSync(path.join(ROOT, 'client', file), 'utf8');
      expect(html, `${file} missing frose-brand-emblem-tile`).toContain('frose-brand-emblem-tile');
      expect(html, `${file} missing inline SVG emblem viewBox`).toContain('viewBox="0 0 120 120"');
      expect(html, `${file} must not use <use>`).not.toMatch(/<use\b/);
    }
  });

  it('fixes undefined pinModal reference in client/js/app.js', () => {
    const appJs = fs.readFileSync(path.join(ROOT, 'client', 'js', 'app.js'), 'utf8');
    expect(appJs).not.toMatch(/\bpinModal\b/);
  });
});
