import { Migrator, Migration, MigrationProvider, Kysely } from 'kysely';
import type { Database } from './types.js';

import * as m001 from './migrations/001_create_vendors.js';
import * as m002 from './migrations/002_create_staff.js';
import * as m003 from './migrations/003_create_menu_items.js';
import * as m004 from './migrations/004_create_orders_and_order_items.js';
import * as m005 from './migrations/005_create_daily_summaries.js';
import * as m006 from './migrations/006_create_expenses.js';
import * as m007 from './migrations/007_create_subscriptions.js';
import * as m008 from './migrations/008_add_auth_credentials.js';
import * as m009 from './migrations/009_create_devices.js';
import * as m010 from './migrations/010_update_expenses_table.js';
import * as m011 from './migrations/011_add_is_superadmin_to_vendors.js';
import * as m012 from './migrations/012_create_auth_security_tables.js';
import * as m013 from './migrations/013_align_runtime_schema.js';
import * as m014 from './migrations/014_rls_roles_and_policies.js';
import * as m015 from './migrations/015_add_client_order_id_to_orders.js';
import * as m016 from './migrations/016_add_vendor_compliance_fields.js';
import * as m017 from './migrations/017_add_order_tax_and_receipt_fields.js';
import * as m018 from './migrations/018_phase4_orders_menu_enhancements.js';
import * as m019 from './migrations/019_add_order_type_to_orders.js';
import * as m020 from './migrations/020_admin_audit_and_suspended.js';
import * as m021 from './migrations/021_vendor_upi_and_galla_counted.js';
import * as m022 from './migrations/022_reports_pin_and_item_fulfillment.js';
import * as m023 from './migrations/023_menu_categories.js';
import * as m024 from './migrations/024_vendor_upi_ids.js';
import * as m025 from './migrations/025_saas_qr_ordering_and_tables.js';
import * as m026 from './migrations/026_qr_ref_code.js';

export const allMigrations: Record<string, Migration> = {
  '001_create_vendors': m001,
  '002_create_staff': m002,
  '003_create_menu_items': m003,
  '004_create_orders_and_order_items': m004,
  '005_create_daily_summaries': m005,
  '006_create_expenses': m006,
  '007_create_subscriptions': m007,
  '008_add_auth_credentials': m008,
  '009_create_devices': m009,
  '010_update_expenses_table': m010,
  '011_add_is_superadmin_to_vendors': m011,
  '012_create_auth_security_tables': m012,
  '013_align_runtime_schema': m013,
  '014_rls_roles_and_policies': m014,
  '015_add_client_order_id_to_orders': m015,
  '016_add_vendor_compliance_fields': m016,
  '017_add_order_tax_and_receipt_fields': m017,
  '018_phase4_orders_menu_enhancements': m018,
  '019_add_order_type_to_orders': m019,
  '020_admin_audit_and_suspended': m020,
  '021_vendor_upi_and_galla_counted': m021,
  '022_reports_pin_and_item_fulfillment': m022,
  '023_menu_categories': m023,
  '024_vendor_upi_ids': m024,
  '025_saas_qr_ordering_and_tables': m025,
  '026_qr_ref_code': m026,
};

export class StaticMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return allMigrations;
  }
}

export function createMigrator(db: Kysely<Database>): Migrator {
  return new Migrator({
    db,
    provider: new StaticMigrationProvider(),
  });
}

export async function migrateToLatest(db: Kysely<Database>) {
  const migrator = createMigrator(db);
  const { error, results } = await migrator.migrateToLatest();

  results?.forEach((it) => {
    if (it.status === 'Success') {
      console.log(`✅ Migration "${it.migrationName}" was executed successfully`);
    } else if (it.status === 'Error') {
      console.error(`❌ Failed to execute migration "${it.migrationName}"`);
    }
  });

  if (error) {
    console.error('Migration failed:', error);
    throw error;
  }

  return results;
}

export async function migrateDown(db: Kysely<Database>) {
  const migrator = createMigrator(db);
  const { error, results } = await migrator.migrateDown();

  results?.forEach((it) => {
    if (it.status === 'Success') {
      console.log(`⏪ Reverted migration "${it.migrationName}"`);
    } else if (it.status === 'Error') {
      console.error(`❌ Failed to revert migration "${it.migrationName}"`);
    }
  });

  if (error) {
    console.error('Rollback failed:', error);
    throw error;
  }

  return results;
}
