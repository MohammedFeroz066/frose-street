import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const CLIENT_DIR = path.join(ROOT, 'client');
const I18N_PATH = path.join(CLIENT_DIR, 'js', 'i18n.js');
const BILLING_PATH = path.join(CLIENT_DIR, 'js', 'billing.js');

function loadI18n(lang = 'en') {
  const storage = new Map<string, string>([['frose_ui_lang', lang]]);
  const mockDoc = {
    documentElement: { lang },
    querySelectorAll: () => [],
  };
  const sandbox: Record<string, unknown> = {
    window: {},
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, String(v)),
    },
    document: mockDoc,
    CustomEvent: class CustomEvent {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    dispatchEvent: () => true,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(I18N_PATH, 'utf8'), sandbox);
  return { FroseI18n: (sandbox as any).FroseI18n };
}

describe('BUG-01: i18n Interpolation Integrity & Anti-Clobbering', () => {
  it('interpolates {count}, {unit}, {total}, and numeric 0 across all locales', () => {
    for (const lang of ['en', 'te', 'hi', 'ta']) {
      const { FroseI18n } = loadI18n(lang);

      const all2 = FroseI18n.t('bill.all_items', { count: 2 });
      expect(all2).toContain('2');
      expect(all2).not.toMatch(/\{[a-zA-Z_]+\}/);

      const all0 = FroseI18n.t('bill.all_items', { count: 0 });
      expect(all0).toContain('0');
      expect(all0).not.toMatch(/\{[a-zA-Z_]+\}/);

      const unitPlural = FroseI18n.t('bill.item_plural');
      const unitSingular = FroseI18n.t('bill.item_singular');
      expect(unitPlural).not.toMatch(/\{[a-zA-Z_]+\}/);
      expect(unitSingular).not.toMatch(/\{[a-zA-Z_]+\}/);

      const cartSummary = FroseI18n.t('bill.cart_summary', {
        count: 8,
        unit: unitPlural,
        total: '₹400',
      });
      expect(cartSummary).toContain('8');
      expect(cartSummary).toContain('₹400');
      expect(cartSummary).not.toMatch(/\{[a-zA-Z_]+\}/);

      const cartSingle = FroseI18n.t('bill.cart_summary', {
        count: 1,
        unit: unitSingular,
        total: '₹50',
      });
      expect(cartSingle).toContain('1');
      expect(cartSingle).toContain('₹50');
      expect(cartSingle).not.toMatch(/\{[a-zA-Z_]+\}/);
    }
  });

  it('never clobbers parameterized dynamic nodes during static applyTranslations() sweeps', () => {
    const { FroseI18n } = loadI18n('en');

    const unparamDynamicNode = {
      dataset: { i18n: 'bill.cart_summary' },
      textContent: '8 items · ₹400',
      getAttribute: (n: string) => (n === 'data-i18n' ? 'bill.cart_summary' : null),
    };

    const paramDynamicNode = {
      dataset: {
        i18n: 'bill.cart_summary',
        i18nParams: JSON.stringify({ count: 8, unit: 'items', total: '₹400' }),
      },
      textContent: 'old text',
      getAttribute: (n: string) => {
        if (n === 'data-i18n') return 'bill.cart_summary';
        if (n === 'data-i18n-params') return JSON.stringify({ count: 8, unit: 'items', total: '₹400' });
        return null;
      },
    };

    const staticNode = {
      dataset: { i18n: 'nav.bill' },
      textContent: 'Old',
      getAttribute: (n: string) => (n === 'data-i18n' ? 'nav.bill' : null),
    };

    const root = {
      querySelectorAll: (sel: string) => {
        if (sel === '[data-i18n]') return [unparamDynamicNode, paramDynamicNode, staticNode];
        return [];
      },
    };

    FroseI18n.applyTranslations(root);

    // Must NOT overwrite unparameterized dynamic node with '{count} {unit} · {total}'
    expect(unparamDynamicNode.textContent).toBe('8 items · ₹400');
    // Must re-interpolate parameterized dynamic node cleanly
    expect(paramDynamicNode.textContent).toBe('8 items · ₹400');
    // Must translate normal static node
    expect(staticNode.textContent).toBe('Bill');
  });

  it('has zero duplicate tr() function declarations in billing.js and forwards vars in every client tr() helper', () => {
    const billingSrc = fs.readFileSync(BILLING_PATH, 'utf8');
    const trDefs = billingSrc.match(/function\s+tr\s*\(/g) || [];
    expect(trDefs.length, 'billing.js must have exactly one tr() declaration (no shadowing)').toBe(1);

    // Verify all client JS files defining tr() pass vars to FroseI18n.t
    const jsFiles = fs.readdirSync(path.join(CLIENT_DIR, 'js')).filter((f) => f.endsWith('.js'));
    for (const file of jsFiles) {
      const src = fs.readFileSync(path.join(CLIENT_DIR, 'js', file), 'utf8');
      const fnMatch = src.match(/function\s+tr\s*\(([^)]*)\)\s*\{[\s\S]*?\n\s*\}/);
      if (fnMatch) {
        expect(fnMatch[0], `${file} tr() must forward vars to FroseI18n.t`).toContain('vars');
      }
    }
  });
});
