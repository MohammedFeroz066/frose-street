import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('PROD-05: PIN Change, Leading-Zero Support & Eye Show/Hide Toggles', () => {
  it('defines wrapPasswordInput helper in safe-dom.js with 44x44px Eye toggle', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'client/js/safe-dom.js'), 'utf8');
    expect(src).toContain('wrapPasswordInput');
    expect(src).toContain('btn-toggle-pin-eye');
    expect(src).toContain('min-width: 44px; min-height: 44px');
  });

  it('wraps all PIN & password inputs in settings-component.js, payments-panel.js, and register.html', () => {
    const settingsJs = fs.readFileSync(path.resolve(process.cwd(), 'client/js/settings-component.js'), 'utf8');
    const paymentsJs = fs.readFileSync(path.resolve(process.cwd(), 'client/js/payments-panel.js'), 'utf8');
    const registerHtml = fs.readFileSync(path.resolve(process.cwd(), 'client/register.html'), 'utf8');

    expect(settingsJs).toContain('sett-owner-pin-confirm');
    expect(settingsJs).toContain('sett-owner-pin-error');
    expect(settingsJs).toContain('wrapPwd(ownerPinInput');
    expect(settingsJs).toContain('wrapPwd(ownerPinConfirmInput');
    expect(settingsJs).toContain('wrapPwd(ownerPinAuthInput');
    expect(settingsJs).toContain('wrapPwd(pinInput');
    expect(paymentsJs).toContain('wrapPasswordInput(pinInput');
    expect(registerHtml).toContain('btn-toggle-reg-password');
    expect(registerHtml).toContain('btn-toggle-reg-pin');
  });
});
