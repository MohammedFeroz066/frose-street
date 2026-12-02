import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/types.js';
import { getDatabase } from '../../db/database.js';
import { withSuperadminContext, withTenantContext } from '../../db/rls-context.js';
import { AppError } from '../../errors/app-error.js';
import { normalizeFeatureFlags, normalizeIndianPhone, generateQrRefCode } from '../qr/qr-flags.js';
import { parseVariantsJson } from '../menu/menu.service.js';
import { calculateOrderTax, type VendorTaxMode } from '../../utils/tax-calculator.js';
import { parseVendorUpiIds } from '../auth/auth.service.js';
import { WebSocketHub } from '../websocket/websocket.hub.js';

export interface CreatePublicOrderInput {
  slug: string;
  tableCode?: string | null;
  customerPhone?: string | null;
  items: Array<{
    menuItemId: string;
    quantity: number;
    variantName?: string;
    notes?: string;
  }>;
  paymentMethod: 'cash' | 'upi' | 'split';
  paymentSplitCashPaise?: number;
  paymentSplitUpiPaise?: number;
  paymentProofBase64?: string | null;
}

const MAX_PROOF_BYTES = 320 * 1024; // 320 KB binary cap

export function getProofsRootDir(): string {
  return path.resolve(process.cwd(), 'server', 'uploads', 'payment-proofs');
}

export function detectImageMagicBytes(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'webp';
  }
  return null;
}

function saveValidatedProofImage(vendorId: string, base64Input: string): string {
  const cleaned = String(base64Input || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!cleaned || cleaned.length > 480_000) {
    throw AppError.badRequest('Payment proof image exceeds 300KB limit', 'PROOF_TOO_LARGE');
  }
  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length === 0 || buf.length > MAX_PROOF_BYTES) {
    throw AppError.badRequest('Payment proof image exceeds 300KB limit', 'PROOF_TOO_LARGE');
  }

  const ext = detectImageMagicBytes(buf);
  if (!ext) {
    throw AppError.badRequest('Only valid PNG, JPEG, or WebP payment screenshots are allowed', 'INVALID_PROOF_FORMAT');
  }

  const safeVendorId = vendorId.replace(/[^a-zA-Z0-9_-]/g, '');
  const proofFile = `${randomUUID()}.${ext}`;
  const vendorDir = path.join(getProofsRootDir(), safeVendorId);
  fs.mkdirSync(vendorDir, { recursive: true });
  fs.writeFileSync(path.join(vendorDir, proofFile), buf);
  return `${safeVendorId}/${proofFile}`;
}

async function lookupVendorBySlug(db: Kysely<Database>, slug: string) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug) return null;
  return withSuperadminContext(
    (tx) =>
      tx
        .selectFrom('vendors')
        .selectAll()
        .where('public_slug', '=', cleanSlug)
        .executeTakeFirst(),
    db,
  );
}

export function formatPublicOrderSnapshot(order: any, items: any[], stallName: string) {
  return {
    id: order.id,
    trackingToken: order.public_tracking_token,
    stallName,
    orderSource: order.order_source || 'QR_PARCEL',
    tableLabel: order.table_label || null,
    customerPhone: order.customer_phone || null,
    paymentMethod: order.payment_method,
    paymentApprovalStatus: order.payment_approval_status || 'APPROVED',
    paymentStatus: order.payment_status,
    status: order.order_status || order.status,
    tokenNumber: order.token_no != null ? Number(order.token_no) : (order.token_number != null ? Number(order.token_number) : null),
    qrRefCode: order.qr_ref_code || null,
    receiptNumber: order.receipt_number || null,
    totalPaise: Number(order.total_paise || 0),
    paymentSplitCashPaise: Number(order.payment_split_cash_paise ?? order.cash_paise ?? 0),
    paymentSplitUpiPaise: Number(order.payment_split_upi_paise ?? order.upi_paise ?? 0),
    hasProof: Boolean(order.payment_proof_path),
    placedAt: order.created_at || order.placed_at || null,
    paymentApprovedAt: order.payment_approved_at || null,
    readyAt: order.ready_at || null,
    items: items.map((i) => ({
      itemName: i.item_name,
      quantity: Number(i.quantity || 1),
      unitPricePaise: Number(i.unit_price_paise || 0),
      lineTotalPaise: Number(i.line_total_paise || 0),
      notes: i.notes || null,
    })),
  };
}

export class PublicOrderService {
  static async getPublicStallData(slug: string, tableParam?: string) {
    const db = getDatabase();
    const vendor = await lookupVendorBySlug(db, slug);

    if (!vendor) {
      throw AppError.notFound('Stall not found', 'STALL_NOT_FOUND');
    }

    const flags = normalizeFeatureFlags((vendor as any).feature_flags);
    if (!flags.qr_self_ordering) {
      throw AppError.forbidden('QR self-ordering is not enabled for this stall', 'QR_DISABLED');
    }
    if (vendor.subscription_status === 'suspended' || vendor.subscription_status === 'expired') {
      throw AppError.forbidden('This stall is currently unavailable', 'STALL_UNAVAILABLE');
    }

    if ((vendor as any).qr_ordering_paused) {
      return {
        available: false,
        paused: true,
        stall: {
          businessName: vendor.business_name,
          publicSlug: (vendor as any).public_slug,
        },
      };
    }

    return withTenantContext(
      vendor.id,
      async (tx) => {
        let orderContext: { mode: 'QR_PARCEL' | 'QR_DINE_IN'; tableCode: string | null; tableLabel: string | null } = {
          mode: 'QR_PARCEL',
          tableCode: null,
          tableLabel: null,
        };

        const trimmedTable = String(tableParam || '').trim();
        if (flags.qr_dine_in_tables && trimmedTable) {
          const tables = await tx
            .selectFrom('vendor_tables')
            .selectAll()
            .where('vendor_id', '=', vendor.id)
            .where('is_active', '=', true)
            .execute();
          const lower = trimmedTable.toLowerCase();
          const matched = tables.find(
            (t) => t.table_code.toLowerCase() === lower || t.label.toLowerCase() === lower,
          );
          if (matched) {
            orderContext = {
              mode: 'QR_DINE_IN',
              tableCode: matched.table_code,
              tableLabel: matched.label,
            };
          }
        }

        const categories = await tx
          .selectFrom('menu_categories')
          .selectAll()
          .where('vendor_id', '=', vendor.id)
          .orderBy('display_order', 'asc')
          .execute();

        const items = await tx
          .selectFrom('menu_items')
          .selectAll()
          .where('vendor_id', '=', vendor.id)
          .where('is_active', '=', true)
          .orderBy('display_order', 'asc')
          .execute();

        const upiList = parseVendorUpiIds(vendor.upi_ids_json, vendor.upi_id ?? null);
        const defaultUpi = (upiList.find((u) => u.isDefault) || upiList[0])?.upiId || vendor.upi_id || null;

        return {
          available: true,
          paused: false,
          stall: {
            id: vendor.id,
            businessName: vendor.business_name,
            publicSlug: (vendor as any).public_slug,
            city: vendor.city || 'Hyderabad',
            upiId: defaultUpi,
            payeeName: vendor.payee_name || vendor.business_name,
            featureFlags: flags,
          },
          orderContext,
          categories: categories.map((c) => ({ id: c.id, name: c.name })),
          items: items.map((m) => ({
            id: m.id,
            name: m.name,
            pricePaise: Number(m.price_paise || 0),
            category: m.category || 'Menu',
            imageUrl: m.image_url || null,
            emojiIcon: m.emoji_icon || null,
            isVeg: m.is_veg !== false,
            isAvailable: Boolean(m.is_available),
            variants: parseVariantsJson(m.variants_json),
          })),
        };
      },
      db,
    );
  }

  static async createPublicOrder(input: CreatePublicOrderInput) {
    const db = getDatabase();
    const vendor = await lookupVendorBySlug(db, input.slug);

    if (!vendor) {
      throw AppError.notFound('Stall not found', 'STALL_NOT_FOUND');
    }
    const flags = normalizeFeatureFlags((vendor as any).feature_flags);
    if (!flags.qr_self_ordering) {
      throw AppError.forbidden('QR self-ordering is not enabled for this stall', 'QR_DISABLED');
    }
    if ((vendor as any).qr_ordering_paused) {
      throw AppError.badRequest('QR ordering is temporarily paused during rush hour', 'QR_PAUSED');
    }

    let normalizedPhone: string | null = null;
    if (input.customerPhone && input.customerPhone.trim().length > 0) {
      normalizedPhone = normalizeIndianPhone(input.customerPhone);
      if (!normalizedPhone) {
        throw AppError.badRequest('Enter a valid 10-digit Indian mobile number', 'INVALID_PHONE');
      }
    } else if (flags.qr_require_phone_on_entry) {
      throw AppError.badRequest('Mobile number is required to place an order', 'PHONE_REQUIRED');
    }

    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw AppError.badRequest('Cart is empty', 'EMPTY_ORDER');
    }

    return withTenantContext(
      vendor.id,
      async (tx) => {
        // Resolve table if Dine-in enabled
        let orderSource: 'QR_PARCEL' | 'QR_DINE_IN' = 'QR_PARCEL';
        let tableLabel: string | null = null;
        if (flags.qr_dine_in_tables && input.tableCode && input.tableCode.trim()) {
          const tables = await tx
            .selectFrom('vendor_tables')
            .selectAll()
            .where('vendor_id', '=', vendor.id)
            .where('is_active', '=', true)
            .execute();
          const lower = input.tableCode.trim().toLowerCase();
          const matched = tables.find(
            (t) => t.table_code.toLowerCase() === lower || t.label.toLowerCase() === lower,
          );
          if (matched) {
            orderSource = 'QR_DINE_IN';
            tableLabel = matched.label;
          }
        }

        // Load menu items and compute authoritative server-side prices
        const menuRows = await tx
          .selectFrom('menu_items')
          .selectAll()
          .where('vendor_id', '=', vendor.id)
          .where('is_active', '=', true)
          .execute();
        const menuMap = new Map(menuRows.map((m) => [m.id, m]));

        let subtotalPaise = 0;
        const resolvedItems: Array<{
          menuItemId: string;
          itemName: string;
          quantity: number;
          unitPricePaise: number;
          lineTotalPaise: number;
          notes: string | null;
        }> = [];

        for (const reqItem of input.items) {
          const dbItem = menuMap.get(reqItem.menuItemId);
          if (!dbItem || !dbItem.is_available) {
            throw AppError.badRequest('One or more items in your cart are unavailable', 'ITEM_UNAVAILABLE');
          }
          const qty = Math.max(1, Math.min(50, Math.floor(Number(reqItem.quantity) || 0)));
          let unitPricePaise = Number(dbItem.price_paise || 0);
          let itemName = dbItem.name;

          if (reqItem.variantName) {
            const variants = parseVariantsJson(dbItem.variants_json) || [];
            const matchedVar = variants.find((v) => v.name === reqItem.variantName);
            if (matchedVar) {
              unitPricePaise = Number(matchedVar.pricePaise || 0);
              itemName = `${dbItem.name} (${matchedVar.name})`;
            }
          }

          const lineTotalPaise = unitPricePaise * qty;
          subtotalPaise += lineTotalPaise;
          resolvedItems.push({
            menuItemId: dbItem.id,
            itemName,
            quantity: qty,
            unitPricePaise,
            lineTotalPaise,
            notes: reqItem.notes ? String(reqItem.notes).trim().slice(0, 120) : null,
          });
        }

        const taxMode = ((vendor as any).tax_mode || 'unregistered') as VendorTaxMode;
        const gstRateBps = Number((vendor as any).gst_rate_bps ?? 0);
        const tax = calculateOrderTax({ subtotalPaise, taxMode, gstRateBps });
        const totalPaise = tax.totalPaise;

        // Strict integer-paise payment validation
        let cashPaise = 0;
        let upiPaise = 0;
        if (input.paymentMethod === 'cash') {
          cashPaise = totalPaise;
        } else if (input.paymentMethod === 'upi') {
          upiPaise = totalPaise;
        } else if (input.paymentMethod === 'split') {
          const reqCash = Number(input.paymentSplitCashPaise ?? -1);
          const reqUpi = Number(input.paymentSplitUpiPaise ?? -1);
          if (
            !Number.isSafeInteger(reqCash) ||
            !Number.isSafeInteger(reqUpi) ||
            reqCash <= 0 ||
            reqUpi <= 0 ||
            reqCash + reqUpi !== totalPaise
          ) {
            throw AppError.badRequest(
              'Split cash and UPI amounts must both be positive and sum exactly to the order total',
              'INVALID_SPLIT_AMOUNT',
            );
          }
          cashPaise = reqCash;
          upiPaise = reqUpi;
        }

        // Validate & store proof image if provided & allowed
        let proofPath: string | null = null;
        if (input.paymentProofBase64 && input.paymentProofBase64.trim().length > 0) {
          if (!flags.qr_allow_payment_proof) {
            throw AppError.forbidden('Payment proof upload is disabled for this stall', 'PROOF_DISABLED');
          }
          proofPath = saveValidatedProofImage(vendor.id, input.paymentProofBase64);
        }

        const orderId = randomUUID();
        const trackingToken = randomUUID();
        const nowIso = new Date().toISOString();

        // Pick a unique 3-digit verification code (QR-100..QR-999) among active pending QR orders
        const activePendingRefs = await tx
          .selectFrom('orders')
          .select('qr_ref_code')
          .where('vendor_id', '=', vendor.id)
          .where('payment_approval_status', '=', 'AWAITING_PAYMENT_APPROVAL')
          .execute();
        const usedRefs = new Set(activePendingRefs.map((r: any) => r.qr_ref_code).filter(Boolean));
        let qrRefCode = generateQrRefCode();
        for (let attempt = 0; attempt < 25 && usedRefs.has(qrRefCode); attempt++) {
          qrRefCode = generateQrRefCode();
        }

        const insertedOrder = await tx
          .insertInto('orders')
          .values({
            id: orderId,
            vendor_id: vendor.id,
            token_no: null, // Strictly NULL until Counter confirms payment
            qr_ref_code: qrRefCode,
            order_status: 'pending',
            payment_method: input.paymentMethod,
            payment_status: 'pending',
            total_paise: BigInt(totalPaise),
            cash_paise: cashPaise,
            upi_paise: upiPaise,
            subtotal_paise: tax.subtotalPaise,
            cgst_paise: tax.cgstPaise,
            sgst_paise: tax.sgstPaise,
            tax_mode_snapshot: tax.taxMode,
            order_type: orderSource === 'QR_DINE_IN' ? 'dinein' : 'parcel',
            source: 'qr_customer',
            customer_phone: normalizedPhone,
            created_at: nowIso,
            updated_at: nowIso,
            order_source: orderSource,
            table_label: tableLabel,
            public_tracking_token: trackingToken,
            payment_approval_status: 'AWAITING_PAYMENT_APPROVAL',
            payment_split_cash_paise: BigInt(cashPaise),
            payment_split_upi_paise: BigInt(upiPaise),
            payment_proof_path: proofPath,
          } as any)
          .returningAll()
          .executeTakeFirstOrThrow();

        const insertedItems: any[] = [];
        for (const item of resolvedItems) {
          const row = await tx
            .insertInto('order_items')
            .values({
              id: randomUUID(),
              order_id: orderId,
              menu_item_id: item.menuItemId,
              item_name: item.itemName,
              quantity: item.quantity,
              unit_price_paise: BigInt(item.unitPricePaise),
              line_total_paise: BigInt(item.lineTotalPaise),
              notes: item.notes,
              kitchen_ready: false,
              packaging_ready: false,
            } as any)
            .returningAll()
            .executeTakeFirstOrThrow();
          insertedItems.push(row);
        }

        const snapshot = formatPublicOrderSnapshot(insertedOrder, insertedItems, vendor.business_name);

        // Notify vendor's Counter POS in real-time via WebSocket
        WebSocketHub.broadcast(vendor.id, 'qr:order_pending', {
          vendorId: vendor.id,
          order: snapshot,
        });

        return {
          trackingToken,
          order: snapshot,
        };
      },
      db,
    );
  }

  static async getPublicOrderByToken(trackingToken: string) {
    const db = getDatabase();
    const order = await withSuperadminContext(
      (tx) =>
        tx
          .selectFrom('orders')
          .selectAll()
          .where('public_tracking_token', '=', trackingToken)
          .executeTakeFirst(),
      db,
    );

    if (!order) {
      throw AppError.notFound('Order not found', 'ORDER_NOT_FOUND');
    }

    return withTenantContext(
      order.vendor_id,
      async (tx) => {
        const vendor = await tx
          .selectFrom('vendors')
          .select('business_name')
          .where('id', '=', order.vendor_id)
          .executeTakeFirst();
        const items = await tx
          .selectFrom('order_items')
          .selectAll()
          .where('order_id', '=', order.id)
          .execute();
        return {
          order: formatPublicOrderSnapshot(order, items, vendor?.business_name || 'FROSE Stall'),
        };
      },
      db,
    );
  }
}
