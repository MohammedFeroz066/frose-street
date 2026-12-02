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

const TEST_DB_NAME = 'frose_street_test_qr_approval_wa';
const TEST_OWNER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME);
const TEST_APP_USER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME, 'app_user', APP_USER_PASSWORD);

const VALID_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('QR-05 PG16: Counter Payment Approval, Proof Auth, KDS/Packaging Routing & WhatsApp Ready', () => {
  let ownerPool: pg.Pool;
  let appPool: pg.Pool;
  let ownerKysely: Kysely<Database>;
  let appKysely: Kysely<Database>;
  let app: FastifyInstance;

  let stallSlug: string;
  let itemId: string;
  let ownerCookie: string;
  let otherCookie: string;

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

    const v1 = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(tx, {
          businessName: 'Approval Biryani House',
          ownerName: 'Feroz',
          phone: '9888855551',
          password: 'StrongPassword#2026',
          publicSlug: 'approval-biryani-house',
          upiId: 'approval@okaxis',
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
    stallSlug = v1.vendor.public_slug!;

    const v2 = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(tx, {
          businessName: 'Other Stall',
          ownerName: 'Other',
          phone: '9888855552',
          password: 'StrongPassword#2026',
        }),
      appKysely,
    );

    await withTenantContext(
      v1.vendor.id,
      async (tx) => {
        const dish = await MenuService.createMenuItem(tx, v1.vendor.id, {
          name: 'Chicken Biryani',
          category: 'Biryani',
          pricePaise: 15000,
        });
        itemId = dish.id;
      },
      appKysely,
    );

    const tok1 = await signJoseAccessToken(
      { sub: v1.vendor.id, phone: v1.vendor.phone, businessName: v1.vendor.business_name, role: 'owner', edition: 'cloud' },
      jwtConfig,
      900,
    );
    const tok2 = await signJoseAccessToken(
      { sub: v2.vendor.id, phone: v2.vendor.phone, businessName: v2.vendor.business_name, role: 'owner', edition: 'cloud' },
      jwtConfig,
      900,
    );
    ownerCookie = `frose_access_token=${tok1}`;
    otherCookie = `frose_access_token=${tok2}`;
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

  it('approves QR order atomically, serves proof safely, routes to KDS/Packaging, and builds WhatsApp Ready URL', async () => {
    // 1. Customer submits Split + Proof order
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      payload: {
        slug: stallSlug,
        customerPhone: '9876501234',
        items: [{ menuItemId: itemId, quantity: 2 }], // 30000 paise
        paymentMethod: 'split',
        paymentSplitCashPaise: 10000,
        paymentSplitUpiPaise: 20000,
        paymentProofBase64: VALID_PNG_BASE64,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { trackingToken, order: pendingOrder } = createRes.json();

    // 2. Pending queue shows the order for owning vendor, 0 for other vendor
    const pendingRes = await app.inject({
      method: 'GET',
      url: '/api/v1/orders/qr-pending',
      headers: { cookie: ownerCookie },
    });
    expect(pendingRes.statusCode).toBe(200);
    expect(pendingRes.json().orders).toHaveLength(1);
    expect(pendingRes.json().orders[0].id).toBe(pendingOrder.id);

    const otherPending = await app.inject({
      method: 'GET',
      url: '/api/v1/orders/qr-pending',
      headers: { cookie: otherCookie },
    });
    expect(otherPending.statusCode).toBe(200);
    expect(otherPending.json().orders).toHaveLength(0);

    // 3. Proof image endpoint enforces tenant ownership
    const proofOk = await app.inject({
      method: 'GET',
      url: `/api/v1/orders/${pendingOrder.id}/payment-proof`,
      headers: { cookie: ownerCookie },
    });
    expect(proofOk.statusCode).toBe(200);
    expect(proofOk.headers['content-type']).toContain('image/png');

    const proofIdor = await app.inject({
      method: 'GET',
      url: `/api/v1/orders/${pendingOrder.id}/payment-proof`,
      headers: { cookie: otherCookie },
    });
    expect(proofIdor.statusCode).toBe(404);

    // 4. Counter clicks Payment Received
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${pendingOrder.id}/approve-payment`,
      headers: { cookie: ownerCookie, 'x-frose-csrf': '1' },
    });
    expect(approveRes.statusCode).toBe(200);
    const approved = approveRes.json().order;
    expect(approved.paymentApprovalStatus).toBe('APPROVED');
    expect(approved.tokenNo).toBeGreaterThan(0);
    expect(approved.receiptNumber).toBeTruthy();

    // 5. Customer tracking now shows APPROVED + exact Token & Receipt
    const trackRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/orders/${trackingToken}`,
    });
    expect(trackRes.statusCode).toBe(200);
    expect(trackRes.json().order.paymentApprovalStatus).toBe('APPROVED');
    expect(trackRes.json().order.tokenNumber).toBe(approved.tokenNo);
    expect(trackRes.json().order.receiptNumber).toBe(approved.receiptNumber);

    // 6. Order now appears in Kitchen queue
    const liveRes = await app.inject({
      method: 'GET',
      url: '/api/v1/orders/live',
      headers: { cookie: ownerCookie },
    });
    expect(liveRes.statusCode).toBe(200);
    expect(liveRes.json().kitchenQueue).toHaveLength(1);
    expect(liveRes.json().kitchenQueue[0].tokenNo).toBe(approved.tokenNo);

    // 7. Packaging triggers Order Ready & WhatsApp
    const waRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${pendingOrder.id}/whatsapp-ready`,
      headers: { cookie: ownerCookie, 'x-frose-csrf': '1' },
    });
    expect(waRes.statusCode).toBe(200);
    const waJson = waRes.json();
    expect(waJson.whatsappUrl).toContain('https://wa.me/919876501234?text=');
    const decodedText = decodeURIComponent(waJson.whatsappUrl.split('?text=')[1]);
    expect(decodedText).toContain(`#${approved.tokenNo}`);
    expect(decodedText).toContain(approved.receiptNumber);
    expect(decodedText).toContain('Chicken Biryani');
    expect(waJson.order.whatsappNotifiedAt).toBeTruthy();
  });
});
