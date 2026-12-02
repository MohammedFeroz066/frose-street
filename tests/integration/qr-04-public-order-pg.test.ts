import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { Kysely, PostgresDialect } from 'kysely';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../server/src/db/types.js';
import { migrateToLatest } from '../../server/src/db/migrator.js';
import { withSuperadminContext, withTenantContext } from '../../server/src/db/rls-context.js';
import { closeDatabase } from '../../server/src/db/database.js';
import { buildApp } from '../../server/src/app.js';
import { AdminService } from '../../server/src/modules/admin/admin.service.js';
import { MenuService } from '../../server/src/modules/menu/menu.service.js';
import { TableService } from '../../server/src/modules/tables/table.service.js';
import { signJoseAccessToken, getJwtKeyRotationConfig } from '../../server/src/modules/auth/jwt-jose.js';
import { loadConfig } from '../../server/src/config/env.js';

const { Pool } = pg;

const OWNER_ADMIN_URL =
  process.env.TEST_PG_ADMIN_URL ||
  process.env.DATABASE_MIGRATION_URL ||
  'postgresql://frose_street_user:frose_street_secure_pass@localhost:55433/frose_street';
const APP_USER_PASSWORD = process.env.APP_USER_PASSWORD || 'frose_app_local_pass_2026';

function buildTestDbUrl(baseUrl: string, dbName: string, user?: string, password?: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  if (user) parsed.username = user;
  if (password !== undefined) parsed.password = password;
  return parsed.toString();
}

const TEST_DB_NAME = 'frose_street_test_qr_public_order';
const TEST_OWNER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME);
const TEST_APP_USER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME, 'app_user', APP_USER_PASSWORD);

// Minimal valid 1x1 PNG buffer
const VALID_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const FAKE_SVG_BASE64 =
  'data:image/png;base64,' + Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');

describe('QR-04 PG16: Public QR Ordering, Phone Gate, Split Paise, Magic-Byte Proof & Tracking', () => {
  let ownerPool: pg.Pool;
  let appPool: pg.Pool;
  let ownerKysely: Kysely<Database>;
  let appKysely: Kysely<Database>;
  let app: FastifyInstance;

  let enabledSlug: string;
  let disabledSlug: string;
  let itemId: string;
  let ownerCookie: string;

  const prevUseMemoryDb = process.env.USE_MEMORY_DB;
  const prevDbUrl = process.env.DATABASE_URL;
  const prevAppUserPwd = process.env.APP_USER_PASSWORD;

  beforeAll(async () => {
    process.env.USE_MEMORY_DB = 'false';
    process.env.APP_USER_PASSWORD = APP_USER_PASSWORD;
    process.env.DATABASE_URL = TEST_APP_USER_URL;

    const maintenancePool = new Pool({ connectionString: OWNER_ADMIN_URL, connectionTimeoutMillis: 5000 });
    try {
      await maintenancePool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [TEST_DB_NAME],
      );
      await maintenancePool.query(`DROP DATABASE IF EXISTS ${TEST_DB_NAME}`);
      await maintenancePool.query(`CREATE DATABASE ${TEST_DB_NAME}`);
    } finally {
      await maintenancePool.end();
    }

    ownerPool = new Pool({ connectionString: TEST_OWNER_URL, connectionTimeoutMillis: 5000 });
    ownerKysely = new Kysely<Database>({ dialect: new PostgresDialect({ pool: ownerPool }) });
    await migrateToLatest(ownerKysely);

    appPool = new Pool({ connectionString: TEST_APP_USER_URL, connectionTimeoutMillis: 5000 });
    appKysely = new Kysely<Database>({ dialect: new PostgresDialect({ pool: appPool }) });

    app = await buildApp({ logger: false });
    await app.ready();

    const jwtConfig = getJwtKeyRotationConfig(loadConfig());

    const vEnabled = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(tx, {
          businessName: 'QR Momo Express',
          ownerName: 'Feroz',
          phone: '9888844441',
          password: 'StrongPassword#2026',
          publicSlug: 'qr-momo-express',
          upiId: 'momoexpress@okaxis',
          featureFlags: {
            qr_self_ordering: true,
            qr_dine_in_tables: true,
            qr_require_phone_on_entry: true,
            qr_allow_payment_proof: true,
            packaging_whatsapp_ready: true,
          },
        }),
      appKysely,
    );
    enabledSlug = vEnabled.vendor.public_slug!;

    const vDisabled = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(tx, {
          businessName: 'Counter Only Stall',
          ownerName: 'Ramesh',
          phone: '9888844442',
          password: 'StrongPassword#2026',
          publicSlug: 'counter-only-stall',
          featureFlags: {
            qr_self_ordering: false,
          },
        }),
      appKysely,
    );
    disabledSlug = vDisabled.vendor.public_slug!;

    await withTenantContext(
      vEnabled.vendor.id,
      async (tx) => {
        const dish = await MenuService.createMenuItem(tx, vEnabled.vendor.id, {
          name: 'Steamed Momos',
          category: 'Momos',
          pricePaise: 8000,
        });
        itemId = dish.id;
        await TableService.createTables(tx, vEnabled.vendor.id, { tableCode: 'T1', label: 'Table 1' });
      },
      appKysely,
    );

    const tok = await signJoseAccessToken(
      {
        sub: vEnabled.vendor.id,
        phone: vEnabled.vendor.phone,
        businessName: vEnabled.vendor.business_name,
        role: 'owner',
        edition: 'cloud',
      },
      jwtConfig,
      900,
    );
    ownerCookie = `frose_access_token=${tok}`;
  }, 30000);

  afterAll(async () => {
    if (app) await app.close();
    await closeDatabase();
    if (appKysely) await appKysely.destroy();
    if (ownerKysely) await ownerKysely.destroy();

    process.env.USE_MEMORY_DB = prevUseMemoryDb;
    process.env.DATABASE_URL = prevDbUrl;
    process.env.APP_USER_PASSWORD = prevAppUserPwd;
  });

  it('enforces feature flag gate, phone gate, split paise math, magic-byte proof, and creates AWAITING_PAYMENT_APPROVAL order', async () => {
    // 1. Disabled stall blocks menu leak
    const disabledRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/stalls/${disabledSlug}`,
    });
    expect(disabledRes.statusCode).toBe(403);
    expect(disabledRes.json().items).toBeUndefined();

    // 2. Enabled stall returns live menu & table context
    const masterRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/stalls/${enabledSlug}`,
    });
    expect(masterRes.statusCode).toBe(200);
    expect(masterRes.json().available).toBe(true);
    expect(masterRes.json().orderContext.mode).toBe('QR_PARCEL');
    expect(masterRes.json().items).toHaveLength(1);

    const tableRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/stalls/${enabledSlug}?table=T1`,
    });
    expect(tableRes.statusCode).toBe(200);
    expect(tableRes.json().orderContext.mode).toBe('QR_DINE_IN');
    expect(tableRes.json().orderContext.tableLabel).toBe('Table 1');

    // 3. Phone gate rejects missing phone
    const noPhoneRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      payload: {
        slug: enabledSlug,
        items: [{ menuItemId: itemId, quantity: 1 }],
        paymentMethod: 'cash',
      },
    });
    expect(noPhoneRes.statusCode).toBe(400);

    // 4. Split math mismatch rejected (item is 8000 paise)
    const badSplitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      payload: {
        slug: enabledSlug,
        customerPhone: '9876543210',
        items: [{ menuItemId: itemId, quantity: 1 }],
        paymentMethod: 'split',
        paymentSplitCashPaise: 5000,
        paymentSplitUpiPaise: 2000,
      },
    });
    expect(badSplitRes.statusCode).toBe(400);

    // 5. Fake SVG disguised as PNG rejected
    const badProofRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      payload: {
        slug: enabledSlug,
        customerPhone: '9876543210',
        items: [{ menuItemId: itemId, quantity: 1 }],
        paymentMethod: 'upi',
        paymentProofBase64: FAKE_SVG_BASE64,
      },
    });
    expect(badProofRes.statusCode).toBe(400);

    // 6. Valid Split + PNG Proof succeeds
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      payload: {
        slug: enabledSlug,
        tableCode: 'T1',
        customerPhone: '9876543210',
        items: [{ menuItemId: itemId, quantity: 2 }], // 16000 paise
        paymentMethod: 'split',
        paymentSplitCashPaise: 6000,
        paymentSplitUpiPaise: 10000,
        paymentProofBase64: VALID_PNG_BASE64,
      },
    });
    expect(okRes.statusCode).toBe(201);
    const created = okRes.json();
    expect(created.trackingToken).toBeTruthy();
    expect(created.order.paymentApprovalStatus).toBe('AWAITING_PAYMENT_APPROVAL');
    expect(created.order.tokenNumber).toBeNull();
    expect(created.order.qrRefCode).toMatch(/^QR-[1-9]\d{2}$/);
    expect(created.order.customerPhone).toBe('919876543210');

    // Second concurrent pending QR order gets a distinct qrRefCode
    const okRes2 = await app.inject({
      method: 'POST',
      url: `/api/v1/public/stalls/${enabledSlug}/orders`,
      payload: {
        customerPhone: '9876543211',
        items: [{ menuItemId: itemId, quantity: 1 }],
        paymentMethod: 'cash',
      },
    });
    expect(okRes2.statusCode).toBe(201);
    expect(okRes2.json().order.qrRefCode).toMatch(/^QR-[1-9]\d{2}$/);
    expect(okRes2.json().order.qrRefCode).not.toBe(created.order.qrRefCode);
    expect(okRes2.json().order.tokenNumber).toBeNull();
    expect(created.order.orderSource).toBe('QR_DINE_IN');
    expect(created.order.tableLabel).toBe('Table 1');
    expect(created.order.hasProof).toBe(true);

    // 7. Unapproved QR order is NOT in Kitchen/Packaging live queues
    const liveRes = await app.inject({
      method: 'GET',
      url: '/api/v1/orders/live',
      headers: { cookie: ownerCookie },
    });
    expect(liveRes.statusCode).toBe(200);
    expect(liveRes.json().kitchenQueue).toHaveLength(0);
    expect(liveRes.json().packagingQueue).toHaveLength(0);

    // 8. Public tracking endpoint returns safe snapshot
    const trackRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/orders/${created.trackingToken}`,
    });
    expect(trackRes.statusCode).toBe(200);
    expect(trackRes.json().order.paymentApprovalStatus).toBe('AWAITING_PAYMENT_APPROVAL');
    expect(trackRes.json().order.totalPaise).toBe(16000);
  });
});
