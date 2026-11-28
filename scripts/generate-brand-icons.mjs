#!/usr/bin/env node
/**
 * Deterministic FROSE Street Brand Vector & Adaptive PWA Icon Generator
 * Generates all SVG masters and exact-dimension PNGs in client/icons/
 * without adding runtime server dependencies.
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const ROOT = process.cwd();
const ICONS_DIR = path.join(ROOT, 'client', 'icons');
fs.mkdirSync(ICONS_DIR, { recursive: true });

function buildEmblemInner({ strokeColor, awningDark }) {
  return `
    <!-- Stall Left Post, Counter Overhang & Emerald Accent Panel -->
    <rect x="27" y="73" width="23" height="29" fill="#10B981" />
    <path d="M27,42 L27,102 L50,102 M18,73 L57,73" fill="none" stroke="${strokeColor}" stroke-width="4.5" stroke-linecap="square" stroke-linejoin="miter" />

    <!-- Architectural Geometric F -->
    <path d="M91,42 L91,54 L57,54 L57,102 L67,102 L67,79 L87,79 L87,67 L67,67 L67,54" fill="none" stroke="${strokeColor}" stroke-width="4.5" stroke-linecap="square" stroke-linejoin="miter" />

    <!-- 5-Stripe Scalloped Awning Canopy -->
    <path d="M25,16 L39,16 L33,36 A9,8.5 0 0 1 15,36 Z" fill="#10B981" />
    <path d="M39,16 L53,16 L51,36 A9,8.5 0 0 1 33,36 Z" fill="${awningDark}" />
    <path d="M53,16 L67,16 L69,36 A9,8.5 0 0 1 51,36 Z" fill="#10B981" />
    <path d="M67,16 L81,16 L87,36 A9,8.5 0 0 1 69,36 Z" fill="${awningDark}" />
    <path d="M81,16 L95,16 L105,36 A9,8.5 0 0 1 87,36 Z" fill="#10B981" />
    <path d="M25,16 L95,16 L105,36 A9,8.5 0 0 1 87,36 A9,8.5 0 0 1 69,36 A9,8.5 0 0 1 51,36 A9,8.5 0 0 1 33,36 A9,8.5 0 0 1 15,36 Z" fill="none" stroke="${strokeColor}" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round" />
  `.trim();
}

const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="FROSE Street Emblem">
  ${buildEmblemInner({ strokeColor: '#0F172A', awningDark: '#047857' })}
</svg>
`;

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="FROSE Street">
  <rect x="0" y="0" width="120" height="120" rx="26" ry="26" fill="#F4F7F6" />
  <g transform="translate(8.4, 8.4) scale(0.86)">
    ${buildEmblemInner({ strokeColor: '#0F172A', awningDark: '#047857' })}
  </g>
</svg>
`;

function buildLockupSvg({ strokeColor, awningDark, froseColor, streetColor }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 190" width="240" height="190" role="img" aria-label="FROSE Street">
  <g transform="translate(54, 6) scale(1.1)">
    ${buildEmblemInner({ strokeColor, awningDark })}
  </g>
  <text x="120" y="154" text-anchor="middle" font-family="'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, sans-serif" font-weight="900" font-size="34" letter-spacing="4" fill="${froseColor}">FROSE</text>
  <text x="120" y="179" text-anchor="middle" font-family="'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, sans-serif" font-weight="800" font-size="17" letter-spacing="6.5" fill="${streetColor}">STREET</text>
</svg>
`;
}

const logoLockupLightSvg = buildLockupSvg({
  strokeColor: '#0F172A',
  awningDark: '#047857',
  froseColor: '#0F172A',
  streetColor: '#059669',
});

const logoLockupDarkSvg = buildLockupSvg({
  strokeColor: '#F8FAFC',
  awningDark: '#059669',
  froseColor: '#F8FAFC',
  streetColor: '#34D399',
});

fs.writeFileSync(path.join(ICONS_DIR, 'frose-mark.svg'), markSvg, 'utf8');
fs.writeFileSync(path.join(ICONS_DIR, 'favicon-v2.svg'), faviconSvg, 'utf8');
fs.writeFileSync(path.join(ICONS_DIR, 'logo-lockup-light.svg'), logoLockupLightSvg, 'utf8');
fs.writeFileSync(path.join(ICONS_DIR, 'logo-lockup-dark.svg'), logoLockupDarkSvg, 'utf8');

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

function buildSquarePngSvg({ size, scaleRatio, roundedTile = false }) {
  const pad = (size * (1 - scaleRatio)) / 2;
  const scale = (size * scaleRatio) / 120;
  const bg = roundedTile
    ? `<rect x="0" y="0" width="${size}" height="${size}" rx="${Math.round(size * 0.22)}" ry="${Math.round(size * 0.22)}" fill="#F4F7F6" />`
    : `<rect x="0" y="0" width="${size}" height="${size}" fill="#F4F7F6" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
    ${bg}
    <g transform="translate(${pad.toFixed(2)}, ${pad.toFixed(2)}) scale(${scale.toFixed(6)})">
      ${buildEmblemInner({ strokeColor: '#0F172A', awningDark: '#047857' })}
    </g>
  </svg>`;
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

async function main() {
  const { chromium } = resolvePlaywright();
  const executablePath = resolveChromiumExecutable();
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  try {
    const targets = [
      { file: 'favicon-32-v2.png', size: 32, scaleRatio: 0.86, roundedTile: true, omitBackground: true },
      { file: 'icon-192-v2.png', size: 192, scaleRatio: 0.82, roundedTile: false, omitBackground: false },
      { file: 'icon-512-v2.png', size: 512, scaleRatio: 0.82, roundedTile: false, omitBackground: false },
      { file: 'icon-maskable-192-v2.png', size: 192, scaleRatio: 0.60, roundedTile: false, omitBackground: false },
      { file: 'icon-maskable-512-v2.png', size: 512, scaleRatio: 0.60, roundedTile: false, omitBackground: false },
      { file: 'apple-touch-icon-v2.png', size: 180, scaleRatio: 0.82, roundedTile: false, omitBackground: false },
    ];

    for (const target of targets) {
      const page = await browser.newPage({
        viewport: { width: target.size, height: target.size },
        deviceScaleFactor: 1,
      });
      const svg = buildSquarePngSvg(target);
      await page.setContent(
        `<!DOCTYPE html><html><body style="margin:0;padding:0;overflow:hidden;background:transparent;">${svg}</body></html>`,
        { waitUntil: 'load' }
      );
      await page.screenshot({
        path: path.join(ICONS_DIR, target.file),
        omitBackground: target.omitBackground,
        clip: { x: 0, y: 0, width: target.size, height: target.size },
      });
      await page.close();
      console.log(`Generated ${target.file} (${target.size}x${target.size})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
