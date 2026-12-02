import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/types.js';
import { AppError } from '../../errors/app-error.js';
import { normalizeFeatureFlags } from '../qr/qr-flags.js';

export interface CreateTablesInput {
  tableCode?: string;
  label?: string;
  bulkStart?: number;
  bulkEnd?: number;
}

export interface UpdateTableInput {
  label?: string;
  isActive?: boolean;
}

function formatTableRow(row: any) {
  return {
    id: row.id,
    vendorId: row.vendor_id,
    tableCode: row.table_code,
    label: row.label,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class TableService {
  static async listTables(db: Kysely<Database>, vendorId: string) {
    const vendor = await db
      .selectFrom('vendors')
      .selectAll()
      .where('id', '=', vendorId)
      .executeTakeFirst();

    if (!vendor) {
      throw AppError.notFound('Vendor not found', 'VENDOR_NOT_FOUND');
    }

    const rows = await db
      .selectFrom('vendor_tables')
      .selectAll()
      .where('vendor_id', '=', vendorId)
      .orderBy('created_at', 'asc')
      .execute();

    return {
      tables: rows.map(formatTableRow),
      qrOrderingPaused: Boolean((vendor as any).qr_ordering_paused),
      publicSlug: (vendor as any).public_slug || null,
      featureFlags: normalizeFeatureFlags((vendor as any).feature_flags),
    };
  }

  static async createTables(db: Kysely<Database>, vendorId: string, input: CreateTablesInput) {
    const vendor = await db
      .selectFrom('vendors')
      .selectAll()
      .where('id', '=', vendorId)
      .executeTakeFirst();

    if (!vendor) {
      throw AppError.notFound('Vendor not found', 'VENDOR_NOT_FOUND');
    }

    const flags = normalizeFeatureFlags((vendor as any).feature_flags);
    if (!flags.qr_self_ordering || !flags.qr_dine_in_tables) {
      throw AppError.forbidden('Dine-in tables module is not enabled for this stall', 'FEATURE_DISABLED');
    }

    const toCreate: Array<{ tableCode: string; label: string }> = [];

    if (typeof input.bulkStart === 'number' && typeof input.bulkEnd === 'number') {
      const start = Math.max(1, Math.min(200, Math.floor(input.bulkStart)));
      const end = Math.max(start, Math.min(start + 49, Math.floor(input.bulkEnd)));
      for (let i = start; i <= end; i++) {
        toCreate.push({ tableCode: `T${i}`, label: `Table ${i}` });
      }
    } else if (input.tableCode && input.label) {
      const cleanCode = input.tableCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
      const cleanLabel = input.label.trim().slice(0, 80);
      if (!cleanCode || !cleanLabel) {
        throw AppError.badRequest('Valid table code and label are required', 'INVALID_TABLE');
      }
      toCreate.push({ tableCode: cleanCode, label: cleanLabel });
    } else {
      throw AppError.badRequest('Provide tableCode & label, or bulkStart & bulkEnd', 'INVALID_TABLE_INPUT');
    }

    const existing = await db
      .selectFrom('vendor_tables')
      .selectAll()
      .where('vendor_id', '=', vendorId)
      .execute();
    const existingCodes = new Set(existing.map((r) => String(r.table_code).toUpperCase()));

    const created: any[] = [];
    const nowIso = new Date().toISOString();

    for (const item of toCreate) {
      if (existingCodes.has(item.tableCode)) {
        if (toCreate.length === 1) {
          throw AppError.conflict(`Table code ${item.tableCode} already exists`, 'DUPLICATE_TABLE_CODE');
        }
        continue;
      }
      const row = await db
        .insertInto('vendor_tables')
        .values({
          id: randomUUID(),
          vendor_id: vendorId,
          table_code: item.tableCode,
          label: item.label,
          is_active: true,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      existingCodes.add(item.tableCode);
      created.push(formatTableRow(row));
    }

    return created;
  }

  static async updateTable(db: Kysely<Database>, vendorId: string, tableId: string, input: UpdateTableInput) {
    const existing = await db
      .selectFrom('vendor_tables')
      .selectAll()
      .where('id', '=', tableId)
      .where('vendor_id', '=', vendorId)
      .executeTakeFirst();

    if (!existing) {
      throw AppError.notFound('Table not found', 'TABLE_NOT_FOUND');
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof input.label === 'string' && input.label.trim().length > 0) {
      updates.label = input.label.trim().slice(0, 80);
    }
    if (typeof input.isActive === 'boolean') {
      updates.is_active = input.isActive;
    }

    const updated = await db
      .updateTable('vendor_tables')
      .set(updates as any)
      .where('id', '=', tableId)
      .where('vendor_id', '=', vendorId)
      .returningAll()
      .executeTakeFirstOrThrow();

    return formatTableRow(updated);
  }

  static async deleteTable(db: Kysely<Database>, vendorId: string, tableId: string) {
    const existing = await db
      .selectFrom('vendor_tables')
      .select('id')
      .where('id', '=', tableId)
      .where('vendor_id', '=', vendorId)
      .executeTakeFirst();

    if (!existing) {
      throw AppError.notFound('Table not found', 'TABLE_NOT_FOUND');
    }

    await db
      .deleteFrom('vendor_tables')
      .where('id', '=', tableId)
      .where('vendor_id', '=', vendorId)
      .execute();

    return { deleted: true, id: tableId };
  }

  static async setQrOrderingPaused(db: Kysely<Database>, vendorId: string, paused: boolean) {
    const vendor = await db
      .selectFrom('vendors')
      .selectAll()
      .where('id', '=', vendorId)
      .executeTakeFirst();

    if (!vendor) {
      throw AppError.notFound('Vendor not found', 'VENDOR_NOT_FOUND');
    }

    const flags = normalizeFeatureFlags((vendor as any).feature_flags);
    if (!flags.qr_self_ordering) {
      throw AppError.forbidden('QR Self-Ordering is not enabled for this stall', 'FEATURE_DISABLED');
    }

    const updated = await db
      .updateTable('vendors')
      .set({
        qr_ordering_paused: Boolean(paused),
        updated_at: new Date().toISOString(),
      })
      .where('id', '=', vendorId)
      .returningAll()
      .executeTakeFirstOrThrow();

    return {
      qrOrderingPaused: Boolean((updated as any).qr_ordering_paused),
    };
  }
}
