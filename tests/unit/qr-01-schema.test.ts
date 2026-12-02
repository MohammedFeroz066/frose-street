import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { allMigrations } from '../../server/src/db/migrator.js';
import { createMemoryDb, memoryVendorTables } from '../../server/src/db/memory-db.js';
import {
  DEFAULT_VENDOR_FEATURE_FLAGS,
  normalizeFeatureFlags,
  slugifyVendorName,
} from '../../server/src/modules/qr/qr-flags.js';

describe('QR-01: Multi-Tenant SaaS QR Schema, Feature Flags & Tables', () => {
  it('registers migration 025_saas_qr_ordering_and_tables with up() and down()', () => {
    const migPath = path.resolve(
      __dirname,
      '../../server/src/db/migrations/025_saas_qr_ordering_and_tables.ts',
    );
    expect(fs.existsSync(migPath)).toBe(true);
    const mig = allMigrations['025_saas_qr_ordering_and_tables'];
    expect(mig).toBeDefined();
    expect(typeof mig.up).toBe('function');
    expect(typeof mig.down).toBe('function');
  });

  it('normalizes vendor feature flags with safe false defaults', () => {
    expect(DEFAULT_VENDOR_FEATURE_FLAGS).toEqual({
      qr_self_ordering: false,
      qr_dine_in_tables: false,
      qr_require_phone_on_entry: false,
      qr_allow_payment_proof: false,
      packaging_whatsapp_ready: false,
    });

    const partial = normalizeFeatureFlags({ qr_self_ordering: true, unknown_key: true } as any);
    expect(partial).toEqual({
      qr_self_ordering: true,
      qr_dine_in_tables: false,
      qr_require_phone_on_entry: false,
      qr_allow_payment_proof: false,
      packaging_whatsapp_ready: false,
    });
  });

  it('slugifies vendor names cleanly for /order/:slug URLs', () => {
    expect(slugifyVendorName('Feroz Momos & Chai!')).toBe('feroz-momos-chai');
    expect(slugifyVendorName('   ')).toBe('stall');
    expect(slugifyVendorName('A---B___C 123')).toBe('a-b-c-123');
  });

  it('supports vendor_tables in memory-db for unit/memory tests', async () => {
    memoryVendorTables.clear();
    const db = createMemoryDb();
    const inserted = await db
      .insertInto('vendor_tables')
      .values({
        vendor_id: 'v-1',
        table_code: 'T1',
        label: 'Table 1',
        is_active: true,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    expect(inserted.table_code).toBe('T1');
    const rows = await db
      .selectFrom('vendor_tables')
      .selectAll()
      .where('vendor_id', '=', 'v-1')
      .execute();
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe('Table 1');
  });
});
