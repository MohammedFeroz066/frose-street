import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import type { Database } from '../../server/src/db/types.js';
import { migrateToLatest } from '../../server/src/db/migrator.js';
import { withTenantContext } from '../../server/src/db/rls-context.js';
import { closeDatabase } from '../../server/src/db/database.js';
import { AuthService } from '../../server/src/modules/auth/auth.service.js';
import { hashPassword } from '../../server/src/utils/crypto.js';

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

const TEST_DB_NAME = 'frose_street_test_prod05';
const TEST_OWNER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME);
const TEST_APP_USER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME, 'app_user', APP_USER_PASSWORD);

describe('PROD-05 PG16: Owner PIN & Quick PIN Set, Change, Leading-Zero String Preservation as app_user', () => {
  let ownerPool: pg.Pool;
  let appPool: pg.Pool;
  let ownerKysely: Kysely<Database>;
  let appKysely: Kysely<Database>;
  let vendorId: string;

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

    ownerPool = new Pool({ connectionString: TEST_OWNER_URL, max: 5, connectionTimeoutMillis: 5000 });
    ownerKysely = new Kysely<Database>({ dialect: new PostgresDialect({ pool: ownerPool }) });
    await migrateToLatest(ownerKysely);

    appPool = new Pool({ connectionString: TEST_APP_USER_URL, max: 5, connectionTimeoutMillis: 5000 });
    appKysely = new Kysely<Database>({ dialect: new PostgresDialect({ pool: appPool }) });

    vendorId = crypto.randomUUID();
    const pwHash = await hashPassword('StrongPass@2026');
    await withTenantContext(
      vendorId,
      async (trx) => {
        await trx
          .insertInto('vendors')
          .values({
            id: vendorId,
            phone: '9100005501',
            business_name: 'PIN Test Stall',
            owner_name: 'Owner',
            business_type: 'street_food',
            edition: 'cloud',
            subscription_status: 'active',
            daily_token_counter: 0,
            token_reset_date: '2026-11-29',
            password_hash: pwHash,
            quick_pin_hash: null,
            owner_pin_hash: null,
            is_superadmin: false,
          })
          .execute();
      },
      appKysely,
    );
  });

  afterAll(async () => {
    try {
      if (appPool) await appPool.end();
      if (ownerPool) await ownerPool.end();
      await closeDatabase();
    } finally {
      process.env.USE_MEMORY_DB = prevUseMemoryDb;
      process.env.DATABASE_URL = prevDbUrl;
      process.env.APP_USER_PASSWORD = prevAppUserPwd;
    }
  });

  it('sets initial leading-zero Owner PIN, changes to 6-digit leading-zero PIN, rejects old PIN, and verifies Quick PIN', async () => {
    // 1. Set initial Owner PIN with leading zero "0482"
    const set1 = await withTenantContext(
      vendorId,
      (trx) => AuthService.setOwnerPin(trx, vendorId, { pin: '0482' }),
      appKysely,
    );
    expect(set1.hasOwnerPin).toBe(true);

    // Verify "0482" succeeds
    const ver1 = await withTenantContext(
      vendorId,
      (trx) => AuthService.verifyOwnerPinSession(trx, vendorId, '0482'),
      appKysely,
    );
    expect(ver1.valid).toBe(true);

    // Stripped leading zero "482" must fail
    await expect(
      withTenantContext(
        vendorId,
        (trx) => AuthService.verifyOwnerPinSession(trx, vendorId, '482'),
        appKysely,
      ),
    ).rejects.toMatchObject({ statusCode: 401 });

    // 2. Change Owner PIN from "0482" to 6-digit leading-zero "009123"
    const set2 = await withTenantContext(
      vendorId,
      (trx) => AuthService.setOwnerPin(trx, vendorId, { pin: '009123', currentPin: '0482' }),
      appKysely,
    );
    expect(set2.hasOwnerPin).toBe(true);

    // Old PIN "0482" must now be rejected
    await expect(
      withTenantContext(
        vendorId,
        (trx) => AuthService.verifyOwnerPinSession(trx, vendorId, '0482'),
        appKysely,
      ),
    ).rejects.toMatchObject({ statusCode: 401 });

    // New PIN "009123" must authenticate immediately
    const ver2 = await withTenantContext(
      vendorId,
      (trx) => AuthService.verifyOwnerPinSession(trx, vendorId, '009123'),
      appKysely,
    );
    expect(ver2.valid).toBe(true);

    // 3. Quick PIN with leading zero "0123"
    const qpSet = await withTenantContext(
      vendorId,
      (trx) => AuthService.setupQuickPin(trx, vendorId, '0123'),
      appKysely,
    );
    expect(qpSet.success).toBe(true);

    const qpVer = await withTenantContext(
      vendorId,
      (trx) => AuthService.verifyQuickPin(trx, vendorId, '0123'),
      appKysely,
    );
    expect(qpVer.id).toBe(vendorId);
  });
});
