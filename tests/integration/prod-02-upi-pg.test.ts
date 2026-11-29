import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import type { Database } from '../../server/src/db/types.js';
import { migrateToLatest } from '../../server/src/db/migrator.js';
import { withTenantContext } from '../../server/src/db/rls-context.js';
import { closeDatabase } from '../../server/src/db/database.js';
import { AuthService } from '../../server/src/modules/auth/auth.service.js';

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

const TEST_DB_NAME = 'frose_street_test_prod02';
const TEST_OWNER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME);
const TEST_APP_USER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME, 'app_user', APP_USER_PASSWORD);

describe('PROD-02 PG16: UPI ID Add, Update, Select Default, Remove Persistence as app_user', () => {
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
    await withTenantContext(
      vendorId,
      async (trx) => {
        await trx
          .insertInto('vendors')
          .values({
            id: vendorId,
            phone: '9100002201',
            business_name: 'UPI Test Stall',
            owner_name: 'Owner',
            business_type: 'street_food',
            edition: 'cloud',
            subscription_status: 'active',
            daily_token_counter: 0,
            token_reset_date: '2026-11-29',
            password_hash: 'hash',
            quick_pin_hash: null,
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

  it('persists added, updated, selected-default, and removed UPI IDs in PostgreSQL', async () => {
    // 1. Add first UPI ID -> becomes active/default
    const res1 = await withTenantContext(
      vendorId,
      (trx) => AuthService.addVendorUpiId(trx, vendorId, { upiId: 'stall1@okaxis', setDefault: true }),
      appKysely,
    );
    expect(res1.upiId).toBe('stall1@okaxis');
    expect(res1.upiIds).toHaveLength(1);
    expect(res1.upiIds[0].isDefault).toBe(true);

    // 2. Reject invalid UPI format
    await expect(
      withTenantContext(
        vendorId,
        (trx) => AuthService.addVendorUpiId(trx, vendorId, { upiId: 'not-a-valid-upi' }),
        appKysely,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    // 3. Add second UPI ID and make it default
    const res2 = await withTenantContext(
      vendorId,
      (trx) => AuthService.addVendorUpiId(trx, vendorId, { upiId: 'stall2@ybl', setDefault: true }),
      appKysely,
    );
    expect(res2.upiId).toBe('stall2@ybl');
    expect(res2.upiIds).toHaveLength(2);
    expect(res2.upiIds.filter((u: any) => u.isDefault)).toHaveLength(1);

    // 4. Switch default back to first UPI ID
    const firstId = res1.upiIds[0].id;
    const res3 = await withTenantContext(
      vendorId,
      (trx) => AuthService.updateVendorUpiId(trx, vendorId, firstId, { isDefault: true }),
      appKysely,
    );
    expect(res3.upiId).toBe('stall1@okaxis');

    // 5. Verify fresh DB read returns exact persisted state
    const freshVendor = await withTenantContext(
      vendorId,
      (trx) => trx.selectFrom('vendors').selectAll().where('id', '=', vendorId).executeTakeFirst(),
      appKysely,
    );
    expect(freshVendor?.upi_id).toBe('stall1@okaxis');

    // 6. Remove active UPI ID -> promotes remaining UPI ID automatically
    const res4 = await withTenantContext(
      vendorId,
      (trx) => AuthService.removeVendorUpiId(trx, vendorId, firstId),
      appKysely,
    );
    expect(res4.upiIds).toHaveLength(1);
    expect(res4.upiId).toBe('stall2@ybl');
  });
});
