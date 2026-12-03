import { describe, it, expect } from 'vitest';
import { generateQrRefCode } from '../../server/src/modules/qr/qr-flags.js';
import { allMigrations } from '../../server/src/db/migrator.js';

describe('QR-UX-01: 3-Digit QR Verification ID (qr_ref_code)', () => {
  it('registers migration 026_qr_ref_code with up() and down()', () => {
    const mig = allMigrations['026_qr_ref_code'];
    expect(mig).toBeDefined();
    expect(typeof mig.up).toBe('function');
    expect(typeof mig.down).toBe('function');
  });

  it('generates QR-XXX codes strictly in QR-100..QR-999 format', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateQrRefCode();
      expect(code).toMatch(/^QR-[1-9]\d{2}$/);
    }
  });
});
