import { randomInt } from 'node:crypto';

export type VendorFeatureFlags = {
  qr_self_ordering: boolean;
  qr_dine_in_tables: boolean;
  qr_require_phone_on_entry: boolean;
  qr_allow_payment_proof: boolean;
  packaging_whatsapp_ready: boolean;
};

export const DEFAULT_VENDOR_FEATURE_FLAGS: VendorFeatureFlags = {
  qr_self_ordering: false,
  qr_dine_in_tables: false,
  qr_require_phone_on_entry: false,
  qr_allow_payment_proof: false,
  packaging_whatsapp_ready: false,
};

export function normalizeFeatureFlags(raw: unknown): VendorFeatureFlags {
  let parsed: Record<string, unknown> = {};
  if (typeof raw === 'string') {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') parsed = obj as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === 'object') {
    parsed = raw as Record<string, unknown>;
  }

  return {
    qr_self_ordering: parsed.qr_self_ordering === true,
    qr_dine_in_tables: parsed.qr_dine_in_tables === true,
    qr_require_phone_on_entry: parsed.qr_require_phone_on_entry === true,
    qr_allow_payment_proof: parsed.qr_allow_payment_proof === true,
    packaging_whatsapp_ready: parsed.packaging_whatsapp_ready === true,
  };
}

export function slugifyVendorName(name: string): string {
  const base = String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'stall';
}

export function normalizeIndianPhone(raw: unknown): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (/^91[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  return null;
}

export function toTenDigitIndianPhone(raw: unknown): string | null {
  const norm = normalizeIndianPhone(raw);
  if (!norm) return null;
  return norm.slice(2);
}

export function generateQrRefCode(): string {
  return `QR-${randomInt(100, 1000)}`;
}
