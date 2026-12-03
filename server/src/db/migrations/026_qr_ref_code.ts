import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS qr_ref_code VARCHAR(16)
  `.execute(db);

  // Allow token_no to be strictly NULL for unapproved QR self-orders until counter confirms payment
  await sql`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'token_no'
      ) THEN
        ALTER TABLE orders ALTER COLUMN token_no DROP NOT NULL;
      END IF;
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'token_number'
      ) THEN
        ALTER TABLE orders ALTER COLUMN token_number DROP NOT NULL;
      END IF;
    END $$;
  `.execute(db);

  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_vendor_pending_qr_ref
    ON orders (vendor_id, qr_ref_code)
    WHERE payment_approval_status = 'AWAITING_PAYMENT_APPROVAL' AND qr_ref_code IS NOT NULL
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP INDEX IF EXISTS uq_orders_vendor_pending_qr_ref`.execute(db);
  await sql`
    ALTER TABLE orders
      DROP COLUMN IF EXISTS qr_ref_code
  `.execute(db);
}
