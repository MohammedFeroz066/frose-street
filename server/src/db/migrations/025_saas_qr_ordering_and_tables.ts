import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  // 1. Vendors: public_slug, feature_flags, qr_ordering_paused
  await sql`
    ALTER TABLE vendors
      ADD COLUMN IF NOT EXISTS public_slug TEXT,
      ADD COLUMN IF NOT EXISTS feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS qr_ordering_paused BOOLEAN NOT NULL DEFAULT false
  `.execute(db);

  // Backfill unique public_slug for all existing vendors
  await sql`
    DO $$
    DECLARE
      v RECORD;
      base_slug TEXT;
      candidate TEXT;
      suffix INT;
    BEGIN
      FOR v IN
        SELECT id, business_name
        FROM vendors
        WHERE public_slug IS NULL OR TRIM(public_slug) = ''
        ORDER BY created_at ASC, id ASC
      LOOP
        base_slug := LOWER(REGEXP_REPLACE(TRIM(COALESCE(v.business_name, 'stall')), '[^a-zA-Z0-9]+', '-', 'g'));
        base_slug := TRIM(BOTH '-' FROM base_slug);
        IF base_slug IS NULL OR base_slug = '' THEN
          base_slug := 'stall';
        END IF;
        base_slug := LEFT(base_slug, 48);

        candidate := base_slug;
        suffix := 2;
        WHILE EXISTS (SELECT 1 FROM vendors WHERE public_slug = candidate AND id <> v.id) LOOP
          candidate := LEFT(base_slug, 42) || '-' || suffix::text;
          suffix := suffix + 1;
        END LOOP;

        UPDATE vendors SET public_slug = candidate WHERE id = v.id;
      END LOOP;
    END $$;
  `.execute(db);

  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_vendors_public_slug'
          AND conrelid = 'vendors'::regclass
      ) THEN
        ALTER TABLE vendors ADD CONSTRAINT uq_vendors_public_slug UNIQUE (public_slug);
      END IF;
    END $$;
  `.execute(db);

  // 2. Vendor Tables (Dine-in QR tables)
  await db.schema
    .createTable('vendor_tables')
    .ifNotExists()
    .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
    .addColumn('vendor_id', 'uuid', (col) => col.notNull().references('vendors.id').onDelete('cascade'))
    .addColumn('table_code', 'varchar(32)', (col) => col.notNull())
    .addColumn('label', 'varchar(80)', (col) => col.notNull())
    .addColumn('is_active', 'boolean', (col) => col.notNull().defaultTo(true))
    .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`NOW()`))
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`NOW()`))
    .execute();

  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_vendor_tables_vendor_code'
          AND conrelid = 'vendor_tables'::regclass
      ) THEN
        ALTER TABLE vendor_tables
          ADD CONSTRAINT uq_vendor_tables_vendor_code UNIQUE (vendor_id, table_code);
      END IF;
    END $$;
  `.execute(db);

  await sql`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE vendor_tables TO app_user;
      END IF;
    END $$;
  `.execute(db);

  await sql`ALTER TABLE vendor_tables ENABLE ROW LEVEL SECURITY`.execute(db);
  await sql`ALTER TABLE vendor_tables FORCE ROW LEVEL SECURITY`.execute(db);
  await sql`DROP POLICY IF EXISTS tenant_isolation_vendor_tables ON vendor_tables`.execute(db);
  await sql`
    CREATE POLICY tenant_isolation_vendor_tables ON vendor_tables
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

  // 3. Orders: QR Self-Ordering, Split Payment, Payment Approval, Proof & WhatsApp
  await sql`
    ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS order_source VARCHAR(24) NOT NULL DEFAULT 'COUNTER',
      ADD COLUMN IF NOT EXISTS table_label VARCHAR(80),
      ADD COLUMN IF NOT EXISTS public_tracking_token UUID,
      ADD COLUMN IF NOT EXISTS payment_approval_status VARCHAR(32) NOT NULL DEFAULT 'APPROVED',
      ADD COLUMN IF NOT EXISTS payment_split_cash_paise BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS payment_split_upi_paise BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS payment_proof_path TEXT,
      ADD COLUMN IF NOT EXISTS payment_approved_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS whatsapp_notified_at TIMESTAMPTZ
  `.execute(db);

  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_orders_public_tracking_token'
          AND conrelid = 'orders'::regclass
      ) THEN
        ALTER TABLE orders
          ADD CONSTRAINT uq_orders_public_tracking_token UNIQUE (public_tracking_token);
      END IF;
    END $$;
  `.execute(db);

  await sql`
    CREATE INDEX IF NOT EXISTS idx_orders_vendor_approval
    ON orders (vendor_id, payment_approval_status)
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP INDEX IF EXISTS idx_orders_vendor_approval`.execute(db);
  await sql`
    ALTER TABLE orders
      DROP CONSTRAINT IF EXISTS uq_orders_public_tracking_token,
      DROP COLUMN IF EXISTS whatsapp_notified_at,
      DROP COLUMN IF EXISTS payment_approved_at,
      DROP COLUMN IF EXISTS payment_proof_path,
      DROP COLUMN IF EXISTS payment_split_upi_paise,
      DROP COLUMN IF EXISTS payment_split_cash_paise,
      DROP COLUMN IF EXISTS payment_approval_status,
      DROP COLUMN IF EXISTS public_tracking_token,
      DROP COLUMN IF EXISTS table_label,
      DROP COLUMN IF EXISTS order_source
  `.execute(db);

  await db.schema.dropTable('vendor_tables').ifExists().cascade().execute();

  await sql`
    ALTER TABLE vendors
      DROP CONSTRAINT IF EXISTS uq_vendors_public_slug,
      DROP COLUMN IF EXISTS qr_ordering_paused,
      DROP COLUMN IF EXISTS feature_flags,
      DROP COLUMN IF EXISTS public_slug
  `.execute(db);
}
