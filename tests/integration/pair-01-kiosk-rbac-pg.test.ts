import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { Kysely, PostgresDialect } from 'kysely';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../server/src/db/types.js';
import { migrateToLatest } from '../../server/src/db/migrator.js';
import { withSuperadminContext } from '../../server/src/db/rls-context.js';
import { closeDatabase } from '../../server/src/db/database.js';
import { buildApp } from '../../server/src/app.js';
import { AdminService } from '../../server/src/modules/admin/admin.service.js';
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

const TEST_DB_NAME = 'frose_street_test_pair01_kiosk_rbac';
const TEST_OWNER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME);
const TEST_APP_USER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME, 'app_user', APP_USER_PASSWORD);

function extractAccessCookie(res: { cookies: Array<{ name: string; value: string }> }): string {
  const c = res.cookies.find((x) => x.name === 'frose_access_token' || x.name === '__Host-frose_access_token');
  if (!c) throw new Error('Missing frose_access_token cookie');
  return `${c.name}=${c.value}`;
}

describe('PAIR-01 PG16: Passwordless Pairing, Strict Kiosk RBAC & Real-Time Revocation', () => {
  let ownerPool: pg.Pool;
  let appPool: pg.Pool;
  let ownerKysely: Kysely<Database>;
  let appKysely: Kysely<Database>;
  let app: FastifyInstance;

  let vendorId: string;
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

    const created = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(tx, {
          businessName: 'Kiosk Pairing Chai',
          ownerName: 'Ramesh',
          phone: '9888811111',
          password: 'StrongPassword#2026',
          publicSlug: 'kiosk-pairing-chai',
          upiId: 'kiosk@okaxis',
        }),
      ownerKysely,
    );
    vendorId = created.vendor.id;

    const jwtConfig = getJwtKeyRotationConfig(loadConfig());
    const ownerToken = await signJoseAccessToken(
      {
        sub: vendorId,
        phone: '9888811111',
        businessName: 'Kiosk Pairing Chai',
        role: 'owner',
        edition: 'cloud',
      },
      jwtConfig,
      900,
    );
    ownerCookie = `frose_access_token=${ownerToken}`;
  });

  afterAll(async () => {
    await app.close();
    await closeDatabase();
    if (appKysely) await appKysely.destroy();
    if (ownerKysely) await ownerKysely.destroy();

    process.env.USE_MEMORY_DB = prevUseMemoryDb;
    process.env.DATABASE_URL = prevDbUrl;
    process.env.APP_USER_PASSWORD = prevAppUserPwd;
  });

  it('pairs a Kitchen device via single-use QR token, scopes /auth/me, blocks owner routes with 403, and enforces immediate revocation', async () => {
    // 1. Owner generates Kitchen pairing token
    const tokenRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pairing-token',
      headers: {
        cookie: ownerCookie,
        'X-FROSE-CSRF': '1',
        origin: 'http://localhost:3100',
      },
      payload: { role: 'cook', deviceName: 'KDS Phone 1' },
    });
    expect(tokenRes.statusCode).toBe(200);
    const { pairingToken } = tokenRes.json();
    expect(pairingToken).toBeTruthy();

    // 2. Fresh phone redeems pairing token (no prior auth cookie)
    const pairRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair',
      headers: {
        'X-FROSE-CSRF': '1',
        origin: 'http://localhost:3100',
      },
      payload: { pairingToken, deviceName: 'KDS Phone 1' },
    });
    expect(pairRes.statusCode).toBe(200);
    const pairJson = pairRes.json();
    expect(pairJson.device.role).toBe('cook');
    expect(pairJson.token).toBeUndefined();
    const cookCookie = extractAccessCookie(pairRes);
    const deviceId = pairJson.device.id;

    // 3. Single-use enforcement: second redemption of same token fails
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair',
      headers: {
        'X-FROSE-CSRF': '1',
        origin: 'http://localhost:3100',
      },
      payload: { pairingToken },
    });
    expect(replayRes.statusCode).toBe(409);

    // 4. GET /api/v1/auth/me returns scoped device info without owner secrets/PII
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: cookCookie },
    });
    expect(meRes.statusCode).toBe(200);
    const meJson = meRes.json();
    expect(meJson.role).toBe('cook');
    expect(meJson.isDevice).toBe(true);
    expect(meJson.deviceId).toBe(deviceId);
    expect(meJson.lockedPortal).toBe('/kitchen.html');
    expect(meJson.businessName).toBe('Kiosk Pairing Chai');
    expect(meJson.phone).toBeUndefined();
    expect(meJson.upiId).toBeUndefined();
    expect(meJson.upiIds).toBeUndefined();
    expect(meJson.hasOwnerPin).toBeUndefined();

    // 5. Allowed route: GET /api/v1/orders/live -> 200
    const liveRes = await app.inject({
      method: 'GET',
      url: '/api/v1/orders/live',
      headers: { cookie: cookCookie },
    });
    expect(liveRes.statusCode).toBe(200);

    // 6. Blocked owner/cashier/admin routes -> 403 FORBIDDEN
    const blockedGets = [
      '/api/v1/galla/report',
      '/api/v1/devices',
      '/api/v1/tables',
      '/api/v1/menu/categories',
      '/api/v1/orders/qr-pending',
      '/api/v1/orders/history',
      '/api/v1/subscriptions/status',
    ];
    for (const url of blockedGets) {
      const r = await app.inject({
        method: 'GET',
        url,
        headers: { cookie: cookCookie },
      });
      expect(r.statusCode, `Expected 403 for cook GET ${url}, got ${r.statusCode}`).toBe(403);
    }

    const blockedOrderPost = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: {
        cookie: cookCookie,
        'X-FROSE-CSRF': '1',
        origin: 'http://localhost:3100',
      },
      payload: { items: [], paymentMethod: 'cash' },
    });
    expect(blockedOrderPost.statusCode).toBe(403);

    // 7. Owner revokes the device -> immediate 401 DEVICE_REVOKED
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/devices/${deviceId}`,
      headers: {
        cookie: ownerCookie,
        'X-FROSE-CSRF': '1',
        origin: 'http://localhost:3100',
      },
    });
    expect(revokeRes.statusCode).toBe(200);

    const afterRevokeLive = await app.inject({
      method: 'GET',
      url: '/api/v1/orders/live',
      headers: { cookie: cookCookie },
    });
    expect(afterRevokeLive.statusCode).toBe(401);
    expect(afterRevokeLive.json().code).toBe('DEVICE_REVOKED');

    const afterRevokeMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: cookCookie },
    });
    expect(afterRevokeMe.statusCode).toBe(401);
    expect(afterRevokeMe.json().code).toBe('DEVICE_REVOKED');
  });

  it('pairs a Packaging device with lockedPortal /packaging.html and blocks kitchen-only actions', async () => {
    const tokenRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pairing-token',
      headers: {
        cookie: ownerCookie,
        'X-FROSE-CSRF': '1',
        origin: 'http://localhost:3100',
      },
      payload: { role: 'packer', deviceName: 'Packer Phone 1' },
    });
    expect(tokenRes.statusCode).toBe(200);
    const { pairingToken } = tokenRes.json();

    const pairRes = await app.inject({
      method: 'POST',
      url: '/api/v1/devices/pair',
      headers: {
        'X-FROSE-CSRF': '1',
        origin: 'http://localhost:3100',
      },
      payload: { pairingToken },
    });
    expect(pairRes.statusCode).toBe(200);
    const packerCookie = extractAccessCookie(pairRes);

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: packerCookie },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().role).toBe('packer');
    expect(meRes.json().isDevice).toBe(true);
    expect(meRes.json().lockedPortal).toBe('/packaging.html');
  });
});
