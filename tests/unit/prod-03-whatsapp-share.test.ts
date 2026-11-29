import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('PROD-03: Zero-Friction WhatsApp Receipt Image Sharing Contracts', () => {
  it('renders 1-tap Send Receipt Image (WhatsApp) button in billing.html', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'client/billing.html'), 'utf8');
    expect(html).toContain('id="btn-share-receipt-image"');
    expect(html).toContain('data-click="shareReceiptImageSync"');
    expect(html).toContain('id="btn-send-whatsapp"');
  });

  it('pre-renders receipt PNG File on receipt/sheet open and invokes navigator.share synchronously in shareReceiptImageSync', () => {
    const billingJs = fs.readFileSync(path.resolve(process.cwd(), 'client/js/billing.js'), 'utf8');
    expect(billingJs).toContain('prewarmReceiptImage');
    expect(billingJs).toContain('window.shareReceiptImageSync = function ()');
    // Verify shareReceiptImageSync is NOT an async function (preserves user gesture window)
    expect(billingJs).not.toContain('window.shareReceiptImageSync = async function');
    expect(billingJs).toContain('navigator.share({');
  });
});
