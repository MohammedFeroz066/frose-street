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
    'favicon.svg',
    'favicon-32.png',
    'icon-192.png',
    'icon-512.png',
    'icon-maskable-192.png',
    'icon-maskable-512.png',
    'apple-touch-icon.png',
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
      'favicon-32.png': [32, 32],
      'icon-192.png': [192, 192],
      'icon-512.png': [512, 512],
      'icon-maskable-192.png': [192, 192],
      'icon-maskable-512.png': [512, 512],
      'apple-touch-icon.png': [180, 180],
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

    const faviconSvg = fs.readFileSync(path.join(ICONS_DIR, 'favicon.svg'), 'utf8');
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
