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

const TEST_DB_NAME = 'frose_street_test_qr_tables';
const TEST_OWNER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME);
const TEST_APP_USER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME, 'app_user', APP_USER_PASSWORD);

describe('QR-03 PG16: Vendor Tables CRUD, Bulk Create, RLS Isolation & QR Pause Toggle', () => {
  let ownerPool: pg.Pool;
  let appPool: pg.Pool;
  let ownerKysely: Kysely<Database>;
  let appKysely: Kysely<Database>;
  let app: FastifyInstance;

  let cookieA: string;
  let cookieB: string;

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
    const vA = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(tx, {
          businessName: 'DineIn QR Stall A',
          ownerName: 'Owner A',
          phone: '9888833331',
          password: 'StrongPassword#2026',
          featureFlags: {
            qr_self_ordering: true,
            qr_dine_in_tables: true,
          },
        }),
      appKysely,
    );
    const vB = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(tx, {
          businessName: 'Standard Stall B',
          ownerName: 'Owner B',
          phone: '9888833332',
          password: 'StrongPassword#2026',
          featureFlags: {
            qr_self_ordering: false,
            qr_dine_in_tables: false,
          },
        }),
      appKysely,
    );

    const tokA = await signJoseAccessToken(
      { sub: vA.vendor.id, phone: vA.vendor.phone, businessName: vA.vendor.business_name, role: 'owner', edition: 'cloud' },
      jwtConfig,
      900,
    );
    const tokB = await signJoseAccessToken(
      { sub: vB.vendor.id, phone: vB.vendor.phone, businessName: vB.vendor.business_name, role: 'owner', edition: 'cloud' },
      jwtConfig,
      900,
    );
    cookieA = `frose_access_token=${tokA}`;
    cookieB = `frose_access_token=${tokB}`;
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

  it('enforces feature flags, bulk table CRUD, RLS isolation, and QR pause toggle', async () => {
    // 1. Vendor B (feature disabled) cannot create tables
    const blockedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tables',
      headers: { cookie: cookieB, 'x-frose-csrf': '1' },
      payload: { tableCode: 'T1', label: 'Table 1' },
    });
    expect(blockedRes.statusCode).toBe(403);

    // 2. Vendor A bulk creates Table 1..3
    const bulkRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tables',
      headers: { cookie: cookieA, 'x-frose-csrf': '1' },
      payload: { bulkStart: 1, bulkEnd: 3 },
    });
    expect(bulkRes.statusCode).toBe(201);
    expect(bulkRes.json().tables).toHaveLength(3);

    // 3. Vendor A creates single table T4
    const singleRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tables',
      headers: { cookie: cookieA, 'x-frose-csrf': '1' },
      payload: { tableCode: 'T4', label: 'VIP Corner' },
    });
    expect(singleRes.statusCode).toBe(201);
    const t4Id = singleRes.json().tables[0].id;

    // 4. Vendor B sees 0 tables (RLS isolation) and cannot mutate Vendor A's table
    const listB = await app.inject({
      method: 'GET',
      url: '/api/v1/tables',
      headers: { cookie: cookieB },
    });
    expect(listB.statusCode).toBe(200);
    expect(listB.json().tables).toHaveLength(0);

    const idorUpdate = await app.inject({
      method: 'PUT',
      url: `/api/v1/tables/${t4Id}`,
      headers: { cookie: cookieB, 'x-frose-csrf': '1' },
      payload: { label: 'Hacked' },
    });
    expect(idorUpdate.statusCode).toBe(404);

    // 5. Vendor A renames & toggles T4, then deletes T4
    const updRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/tables/${t4Id}`,
      headers: { cookie: cookieA, 'x-frose-csrf': '1' },
      payload: { label: 'Window Table 4', isActive: false },
    });
    expect(updRes.statusCode).toBe(200);
    expect(updRes.json().table.label).toBe('Window Table 4');
    expect(updRes.json().table.isActive).toBe(false);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/tables/${t4Id}`,
      headers: { cookie: cookieA, 'x-frose-csrf': '1' },
    });
    expect(delRes.statusCode).toBe(200);

    // 6. Pause / Resume QR Ordering
    const pauseRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/tables/qr-pause',
      headers: { cookie: cookieA, 'x-frose-csrf': '1' },
      payload: { paused: true },
    });
    expect(pauseRes.statusCode).toBe(200);
    expect(pauseRes.json().qrOrderingPaused).toBe(true);
  });
});
