import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE vendors
    ADD COLUMN IF NOT EXISTS upi_ids_json TEXT NOT NULL DEFAULT '[]'
  `.execute(db);

  // Backfill existing vendors that already have a upi_id
  await sql`
    UPDATE vendors
    SET upi_ids_json = json_build_array(
      json_build_object(
        'id', gen_random_uuid()::text,
        'upiId', upi_id,
        'label', NULL,
        'isDefault', true
      )
    )::text
    WHERE upi_id IS NOT NULL
      AND TRIM(upi_id) <> ''
      AND (upi_ids_json IS NULL OR upi_ids_json = '[]')
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE vendors
    DROP COLUMN IF EXISTS upi_ids_json
  `.execute(db);
}
