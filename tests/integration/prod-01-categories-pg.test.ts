import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import crypto from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import type { Database } from '../../server/src/db/types.js';
import { migrateToLatest } from '../../server/src/db/migrator.js';
import { withTenantContext } from '../../server/src/db/rls-context.js';
import { closeDatabase } from '../../server/src/db/database.js';
import { MenuService } from '../../server/src/modules/menu/menu.service.js';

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

const TEST_DB_NAME = 'frose_street_test_prod01';
const TEST_OWNER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME);
const TEST_APP_USER_URL = buildTestDbUrl(OWNER_ADMIN_URL, TEST_DB_NAME, 'app_user', APP_USER_PASSWORD);

describe('PROD-01 PG16: Category CRUD (Create, Rename, Delete, Reassign) + RLS as app_user', () => {
  let ownerPool: pg.Pool;
  let appPool: pg.Pool;
  let ownerKysely: Kysely<Database>;
  let appKysely: Kysely<Database>;

  let tenantAId: string;
  let tenantBId: string;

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

    tenantAId = crypto.randomUUID();
    tenantBId = crypto.randomUUID();

    for (const [id, phone, name] of [
      [tenantAId, '9100001101', 'Category Test Stall A'],
      [tenantBId, '9100001102', 'Category Test Stall B'],
    ] as const) {
      await withTenantContext(
        id,
        async (trx) => {
          await trx
            .insertInto('vendors')
            .values({
              id,
              phone,
              business_name: name,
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
    }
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

  it('creates categories, rejects case-insensitive duplicates, renames & propagates to menu_items, and deletes with safe dish reassignment', async () => {
    // 1. Create Category "Momos" for Tenant A
    const created = await withTenantContext(
      tenantAId,
      (trx) => MenuService.createCategory(trx, tenantAId, { name: 'Momos' }),
      appKysely,
    );
    expect(created.name).toBe('Momos');
    expect(created.vendorId).toBe(tenantAId);

    // 2. Reject case-insensitive duplicate "momos" for Tenant A
    await expect(
      withTenantContext(
        tenantAId,
        (trx) => MenuService.createCategory(trx, tenantAId, { name: 'momos' }),
        appKysely,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });

    // 3. Tenant B can create "Momos" independently (tenant isolation)
    const tenantBCat = await withTenantContext(
      tenantBId,
      (trx) => MenuService.createCategory(trx, tenantBId, { name: 'Momos' }),
      appKysely,
    );
    expect(tenantBCat.vendorId).toBe(tenantBId);

    // 4. Add a menu item under "Momos" for Tenant A
    const item = await withTenantContext(
      tenantAId,
      (trx) =>
        MenuService.createMenuItem(trx, tenantAId, {
          name: 'Steamed Veg Momos',
          pricePaise: 8000,
          category: 'Momos',
        }),
      appKysely,
    );
    expect(item.category).toBe('Momos');

    // 5. Rename "Momos" -> "Tandoori Momos" and verify item category propagates in PostgreSQL
    const renamed = await withTenantContext(
      tenantAId,
      (trx) => MenuService.updateCategory(trx, tenantAId, created.id, { name: 'Tandoori Momos' }),
      appKysely,
    );
    expect(renamed.category.name).toBe('Tandoori Momos');
    expect(renamed.updatedItemsCount).toBe(1);

    const itemsAfterRename = await withTenantContext(
      tenantAId,
      (trx) => MenuService.getMenuItems(trx, tenantAId),
      appKysely,
    );
    expect(itemsAfterRename[0].category).toBe('Tandoori Momos');

    // 6. Cross-tenant rename/delete attempt must fail with 404
    await expect(
      withTenantContext(
        tenantBId,
        (trx) => MenuService.updateCategory(trx, tenantBId, created.id, { name: 'Hacked' }),
        appKysely,
      ),
    ).rejects.toMatchObject({ statusCode: 404 });

    // 7. Delete "Tandoori Momos" with dish inside -> safely reassigns to "General" without FK error
    const deleted = await withTenantContext(
      tenantAId,
      (trx) => MenuService.deleteCategory(trx, tenantAId, created.id),
      appKysely,
    );
    expect(deleted.reassignedCount).toBe(1);
    expect(deleted.reassignedTo).toBe('General');

    const itemsAfterDelete = await withTenantContext(
      tenantAId,
      (trx) => MenuService.getMenuItems(trx, tenantAId),
      appKysely,
    );
    expect(itemsAfterDelete[0].category).toBe('General');

    const catsAfterDelete = await withTenantContext(
      tenantAId,
      (trx) => MenuService.getCategories(trx, tenantAId),
      appKysely,
    );
    expect(catsAfterDelete.some((c: any) => c.name === 'Tandoori Momos')).toBe(false);
    expect(catsAfterDelete.some((c: any) => c.name === 'General')).toBe(true);
  });
});
