import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('menu_categories')
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('vendor_id', 'uuid', (col) => col.notNull().references('vendors.id').onDelete('cascade'))
    .addColumn('name', 'varchar(80)', (col) => col.notNull())
    .addColumn('display_order', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`NOW()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`NOW()`))
    .execute();

  await sql`
    CREATE UNIQUE INDEX idx_menu_categories_vendor_name_ci
    ON menu_categories (vendor_id, LOWER(name))
  `.execute(db);

  await db.schema
    .createIndex('idx_menu_categories_display_order')
    .on('menu_categories')
    .columns(['vendor_id', 'display_order'])
    .execute();

  // Backfill existing distinct categories from active menu_items
  await sql`
    INSERT INTO menu_categories (vendor_id, name, display_order)
    SELECT DISTINCT ON (vendor_id, LOWER(TRIM(category)))
      vendor_id,
      TRIM(category),
      0
    FROM menu_items
    WHERE is_active = true
      AND category IS NOT NULL
      AND TRIM(category) <> ''
    ORDER BY vendor_id, LOWER(TRIM(category)), created_at ASC
    ON CONFLICT DO NOTHING
  `.execute(db);

  // Least-privilege grants & strict tenant RLS matching TENANT_UUID_TABLES
  await sql`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_categories TO app_user;
      END IF;
    END $$;
  `.execute(db);

  await sql`ALTER TABLE menu_categories ENABLE ROW LEVEL SECURITY`.execute(db);
  await sql`ALTER TABLE menu_categories FORCE ROW LEVEL SECURITY`.execute(db);
  await sql`DROP POLICY IF EXISTS tenant_isolation_menu_categories ON menu_categories`.execute(db);
  await sql`
    CREATE POLICY tenant_isolation_menu_categories ON menu_categories
      FOR ALL
      TO PUBLIC
      USING (
        current_setting('app.is_superadmin', true) = 'true'
        OR vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
      )
      WITH CHECK (
        current_setting('app.is_superadmin', true) = 'true'
        OR vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
      )
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('menu_categories').ifExists().cascade().execute();
}
