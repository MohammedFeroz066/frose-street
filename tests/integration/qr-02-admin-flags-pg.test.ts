import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { Kysely, PostgresDialect } from 'kysely';
import type { Database } from '../../server/src/db/types.js';
import { migrateToLatest } from '../../server/src/db/migrator.js';
import { withSuperadminContext } from '../../server/src/db/rls-context.js';
import { closeDatabase } from '../../server/src/db/database.js';
import { AdminService } from '../../server/src/modules/admin/admin.service.js';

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

const TEST_DB_NAME = 'frose_street_test_qr_admin_flags';
const TEST_OWNER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME);
const TEST_APP_USER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME, 'app_user', APP_USER_PASSWORD);

describe('QR-02 PG16: Super Admin Stall Creation & Feature Flags Persistence', () => {
  let ownerPool: pg.Pool;
  let appPool: pg.Pool;
  let ownerKysely: Kysely<Database>;
  let appKysely: Kysely<Database>;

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
  });

  afterAll(async () => {
    await closeDatabase();
    if (appKysely) await appKysely.destroy();
    if (ownerKysely) await ownerKysely.destroy();

    process.env.USE_MEMORY_DB = prevUseMemoryDb;
    process.env.DATABASE_URL = prevDbUrl;
    process.env.APP_USER_PASSWORD = prevAppUserPwd;
  });

  it('persists custom publicSlug and featureFlags on createVendor and updateVendor', async () => {
    const actor = { adminId: 'sa-qr-02', ipAddress: '127.0.0.1' };
    const created = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(
          tx,
          {
            businessName: 'Chai Junction QR',
            ownerName: 'Raza',
            phone: '9888811111',
            password: 'StrongPassword#2026',
            publicSlug: 'chai-junction-qr',
            upiId: 'chaijunction@okaxis',
            featureFlags: {
              qr_self_ordering: true,
              qr_dine_in_tables: true,
              qr_require_phone_on_entry: true,
              qr_allow_payment_proof: false,
              packaging_whatsapp_ready: true,
            },
          },
          actor,
        ),
      appKysely,
    );

    expect(created.vendor.public_slug).toBe('chai-junction-qr');
    expect(created.vendor.upi_id).toBe('chaijunction@okaxis');

    const listed = await withSuperadminContext((tx) => AdminService.listVendors(tx), appKysely);
    const found = listed.find((v: any) => v.id === created.vendor.id);
    expect(found).toBeTruthy();
    expect(found!.publicSlug).toBe('chai-junction-qr');
    expect(found!.featureFlags).toEqual({
      qr_self_ordering: true,
      qr_dine_in_tables: true,
      qr_require_phone_on_entry: true,
      qr_allow_payment_proof: false,
      packaging_whatsapp_ready: true,
    });

    // Update flags and slug
    await withSuperadminContext(
      (tx) =>
        AdminService.updateVendor(
          tx,
          created.vendor.id,
          {
            publicSlug: 'chai-junction-live',
            featureFlags: {
              qr_self_ordering: true,
              qr_dine_in_tables: false,
              qr_require_phone_on_entry: true,
              qr_allow_payment_proof: true,
              packaging_whatsapp_ready: false,
            },
          },
          actor,
        ),
      appKysely,
    );

    const detail = await withSuperadminContext(
      (tx) => AdminService.getVendorDetail(tx, created.vendor.id),
      appKysely,
    );
    expect(detail.vendor.publicSlug).toBe('chai-junction-live');
    expect(detail.vendor.featureFlags).toEqual({
      qr_self_ordering: true,
      qr_dine_in_tables: false,
      qr_require_phone_on_entry: true,
      qr_allow_payment_proof: true,
      packaging_whatsapp_ready: false,
    });

    // Second stall with default flags leaves QR disabled
    const standard = await withSuperadminContext(
      (tx) =>
        AdminService.createVendor(
          tx,
          {
            businessName: 'Standard Counter Stall',
            ownerName: 'Ali',
            phone: '9888822222',
            password: 'StrongPassword#2026',
          },
          actor,
        ),
      appKysely,
    );
    const listed2 = await withSuperadminContext((tx) => AdminService.listVendors(tx), appKysely);
    const stdFound = listed2.find((v: any) => v.id === standard.vendor.id);
    expect(stdFound).toBeTruthy();
    expect(stdFound!.publicSlug).toBe('standard-counter-stall');
    expect(stdFound!.featureFlags).toEqual({
      qr_self_ordering: false,
      qr_dine_in_tables: false,
      qr_require_phone_on_entry: false,
      qr_allow_payment_proof: false,
      packaging_whatsapp_ready: false,
    });

    // Duplicate slug rejected
    await expect(
      withSuperadminContext(
        (tx) =>
          AdminService.updateVendor(
            tx,
            standard.vendor.id,
            { publicSlug: 'chai-junction-live' },
            actor,
          ),
        appKysely,
      ),
    ).rejects.toThrow();
  });
});
