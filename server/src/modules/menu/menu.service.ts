import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/types.js';
import { AppError } from '../../errors/app-error.js';
import { STREET_MENU_PRESETS } from './menu.presets.js';
import { WebSocketHub } from '../websocket/websocket.hub.js';

export interface MenuVariantInput {
  name: string;
  pricePaise: number;
}

export interface CreateMenuItemInput {
  name: string;
  pricePaise: number;
  category?: string;
  emojiIcon?: string;
  colorHex?: string;
  imageUrl?: string | null;
  isVeg?: boolean;
  variants?: MenuVariantInput[] | null;
  displayOrder?: number;
  isAvailable?: boolean;
}

export interface UpdateMenuItemInput {
  name?: string;
  pricePaise?: number;
  category?: string;
  emojiIcon?: string;
  colorHex?: string;
  imageUrl?: string | null;
  isVeg?: boolean;
  variants?: MenuVariantInput[] | null;
  displayOrder?: number;
  isAvailable?: boolean;
}

export function parseVariantsJson(raw: unknown): MenuVariantInput[] | null {
  if (!raw) return null;
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const cleaned: MenuVariantInput[] = [];
  for (const v of parsed) {
    if (
      v &&
      typeof v === 'object' &&
      typeof (v as any).name === 'string' &&
      (v as any).name.trim().length > 0 &&
      Number.isInteger(Number((v as any).pricePaise)) &&
      Number((v as any).pricePaise) > 0
    ) {
      cleaned.push({
        name: (v as any).name.trim().slice(0, 60),
        pricePaise: Number((v as any).pricePaise),
      });
    }
  }
  return cleaned.length > 0 ? cleaned : null;
}

function normalizeVariantsInput(variants?: MenuVariantInput[] | null): MenuVariantInput[] | null {
  if (variants === undefined || variants === null) return null;
  if (!Array.isArray(variants) || variants.length === 0) return null;
  const normalized: MenuVariantInput[] = [];
  for (const v of variants) {
    const name = typeof v?.name === 'string' ? v.name.trim() : '';
    if (!name) {
      throw AppError.badRequest('Variant name is required', 'INVALID_VARIANT');
    }
    if (typeof v.pricePaise !== 'number' || !Number.isInteger(v.pricePaise) || v.pricePaise <= 0) {
      throw AppError.badRequest('Variant price must be a positive integer in paise', 'INVALID_PRICE_PAISE');
    }
    normalized.push({ name: name.slice(0, 60), pricePaise: v.pricePaise });
  }
  return normalized;
}

function formatMenuItem(item: any) {
  return {
    id: item.id,
    vendorId: item.vendor_id,
    name: item.name,
    pricePaise: Number(item.price_paise),
    priceRupees: Number(item.price_paise) / 100,
    category: item.category || 'General',
    emojiIcon: item.emoji_icon || '🍽️',
    colorHex: item.color_hex || '#f59e0b',
    imageUrl: item.image_url || null,
    isVeg: item.is_veg !== false,
    variants: parseVariantsJson(item.variants_json),
    displayOrder: item.display_order,
    isAvailable: item.is_available,
    isActive: item.is_active,
    createdAt: item.created_at,
  };
}

export class MenuService {
  /**
   * Retrieves menu items for a stall
   */
  static async getMenuItems(db: Kysely<Database>, vendorId: string, options?: { availableOnly?: boolean }) {
    let query = db
      .selectFrom('menu_items')
      .selectAll()
      .where('vendor_id', '=', vendorId)
      .where('is_active', '=', true);

    if (options?.availableOnly) {
      query = query.where('is_available', '=', true);
    }

    const items = await query.orderBy('display_order', 'asc').orderBy('created_at', 'asc').execute();

    return items.map(formatMenuItem);
  }

  /**
   * Creates a new menu item with strict integer paise price validation
   */
  static async createMenuItem(db: Kysely<Database>, vendorId: string, input: CreateMenuItemInput) {
    if (!input.name || input.name.trim().length === 0) {
      throw AppError.badRequest('Item name is required', 'MISSING_ITEM_NAME');
    }

    if (
      typeof input.pricePaise !== 'number' ||
      !Number.isInteger(input.pricePaise) ||
      input.pricePaise <= 0
    ) {
      throw AppError.badRequest(
        'Price must be a positive integer in paise (e.g., ₹50 = 5000 paise). Decimals are forbidden.',
        'INVALID_PRICE_PAISE',
      );
    }

    const normalizedVariants = normalizeVariantsInput(input.variants);
    const categoryName = input.category?.trim() || 'General';
    await MenuService.ensureCategoryExists(db, vendorId, categoryName);

    // Determine display order if not specified
    let displayOrder = input.displayOrder;
    if (displayOrder === undefined) {
      const highest = await db
        .selectFrom('menu_items')
        .select('display_order')
        .where('vendor_id', '=', vendorId)
        .where('is_active', '=', true)
        .orderBy('display_order', 'desc')
        .executeTakeFirst();
      displayOrder = (highest?.display_order ?? 0) + 1;
    }

    const created = await db
      .insertInto('menu_items')
      .values({
        vendor_id: vendorId,
        name: input.name.trim(),
        price_paise: BigInt(input.pricePaise),
        category: categoryName,
        emoji_icon: input.emojiIcon || '🍽️',
        color_hex: input.colorHex || '#f59e0b',
        image_url: input.imageUrl || null,
        is_veg: input.isVeg !== false,
        variants_json: normalizedVariants ? (JSON.stringify(normalizedVariants) as any) : null,
        display_order: displayOrder,
        is_available: input.isAvailable !== false,
        is_active: true,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return formatMenuItem(created);
  }

  /**
   * Updates an existing menu item
   */
  static async updateMenuItem(
    db: Kysely<Database>,
    vendorId: string,
    itemId: string,
    input: UpdateMenuItemInput,
  ) {
    const existing = await db
      .selectFrom('menu_items')
      .selectAll()
      .where('id', '=', itemId)
      .where('vendor_id', '=', vendorId)
      .where('is_active', '=', true)
      .executeTakeFirst();

    if (!existing) {
      throw AppError.notFound('Menu item not found or does not belong to your stall', 'ITEM_NOT_FOUND');
    }

    if (input.pricePaise !== undefined) {
      if (
        typeof input.pricePaise !== 'number' ||
        !Number.isInteger(input.pricePaise) ||
        input.pricePaise <= 0
      ) {
        throw AppError.badRequest(
          'Price must be a positive integer in paise. Floating-point numbers are not allowed.',
          'INVALID_PRICE_PAISE',
        );
      }
    }

    const updatePayload: any = {};
    if (input.name !== undefined) updatePayload.name = input.name.trim();
    if (input.pricePaise !== undefined) updatePayload.price_paise = BigInt(input.pricePaise);
    if (input.category !== undefined) {
      const nextCat = input.category.trim() || 'General';
      await MenuService.ensureCategoryExists(db, vendorId, nextCat);
      updatePayload.category = nextCat;
    }
    if (input.emojiIcon !== undefined) updatePayload.emoji_icon = input.emojiIcon;
    if (input.colorHex !== undefined) updatePayload.color_hex = input.colorHex;
    if (input.imageUrl !== undefined) updatePayload.image_url = input.imageUrl || null;
    if (input.isVeg !== undefined) updatePayload.is_veg = input.isVeg;
    if (input.variants !== undefined) {
      const normalizedVariants = normalizeVariantsInput(input.variants);
    const categoryName = input.category?.trim() || 'General';
    await MenuService.ensureCategoryExists(db, vendorId, categoryName);
      updatePayload.variants_json = normalizedVariants ? JSON.stringify(normalizedVariants) : null;
    }
    if (input.displayOrder !== undefined) updatePayload.display_order = input.displayOrder;
    if (input.isAvailable !== undefined) updatePayload.is_available = input.isAvailable;

    if (Object.keys(updatePayload).length > 0) {
      await db
        .updateTable('menu_items')
        .set(updatePayload)
        .where('id', '=', itemId)
        .where('vendor_id', '=', vendorId)
        .execute();
    }

    const updated = await db
      .selectFrom('menu_items')
      .selectAll()
      .where('id', '=', itemId)
      .where('vendor_id', '=', vendorId)
      .executeTakeFirstOrThrow();

    return formatMenuItem(updated);
  }

  /**
   * 1-Tap Toggle item availability (In-Stock / Out-of-Stock)
   */
  static async toggleAvailability(db: Kysely<Database>, vendorId: string, itemId: string) {
    const existing = await db
      .selectFrom('menu_items')
      .select(['id', 'name', 'is_available'])
      .where('id', '=', itemId)
      .where('vendor_id', '=', vendorId)
      .where('is_active', '=', true)
      .executeTakeFirst();

    if (!existing) {
      throw AppError.notFound('Menu item not found', 'ITEM_NOT_FOUND');
    }

    const newStatus = !existing.is_available;

    await db
      .updateTable('menu_items')
      .set({ is_available: newStatus })
      .where('id', '=', itemId)
      .where('vendor_id', '=', vendorId)
      .execute();

    const result = {
      id: existing.id,
      name: existing.name,
      isAvailable: newStatus,
      statusText: newStatus ? 'In Stock' : 'Out of Stock',
    };

    // Broadcast availability change to cashier counter in real time
    WebSocketHub.broadcast(vendorId, 'menu:availability_changed', result);

    return result;
  }

  /**
   * Soft-deletes a menu item
   */
  static async deleteMenuItem(db: Kysely<Database>, vendorId: string, itemId: string) {
    const existing = await db
      .selectFrom('menu_items')
      .select(['id', 'name'])
      .where('id', '=', itemId)
      .where('vendor_id', '=', vendorId)
      .where('is_active', '=', true)
      .executeTakeFirst();

    if (!existing) {
      throw AppError.notFound('Menu item not found', 'ITEM_NOT_FOUND');
    }

    await db
      .updateTable('menu_items')
      .set({ is_active: false })
      .where('id', '=', itemId)
      .where('vendor_id', '=', vendorId)
      .execute();

    return {
      success: true,
      message: `Item "${existing.name}" removed from menu`,
    };
  }

  /**
   * Seeds quick street preset items for new stalls
   */
  static async seedPresets(db: Kysely<Database>, vendorId: string, presetCategory: string) {
    const preset = STREET_MENU_PRESETS[presetCategory];
    if (!preset) {
      throw AppError.badRequest(
        `Invalid preset category "${presetCategory}". Available: ${Object.keys(STREET_MENU_PRESETS).join(', ')}`,
        'INVALID_PRESET',
      );
    }

    // Get current max display order
    const highest = await db
      .selectFrom('menu_items')
      .select('display_order')
      .where('vendor_id', '=', vendorId)
      .where('is_active', '=', true)
      .orderBy('display_order', 'desc')
      .executeTakeFirst();

    let startOrder = (highest?.display_order ?? 0) + 1;
    const insertedItems: any[] = [];

    for (const item of preset.items) {
      if (item.category) {
        await MenuService.ensureCategoryExists(db, vendorId, item.category);
      }
      const inserted = await db
        .insertInto('menu_items')
        .values({
          vendor_id: vendorId,
          name: item.name,
          price_paise: BigInt(item.pricePaise),
          category: item.category,
          emoji_icon: item.emojiIcon,
          color_hex: item.colorHex,
          is_veg: item.isVeg !== false,
          display_order: startOrder++,
          is_available: true,
          is_active: true,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      insertedItems.push({
        id: inserted.id,
        name: inserted.name,
        pricePaise: Number(inserted.price_paise),
        priceRupees: Number(inserted.price_paise) / 100,
        category: inserted.category,
        emojiIcon: inserted.emoji_icon,
        colorHex: inserted.color_hex,
        isVeg: inserted.is_veg !== false,
        displayOrder: inserted.display_order,
      });
    }

    return {
      presetKey: presetCategory,
      presetLabel: preset.label,
      itemsCount: insertedItems.length,
      items: insertedItems,
    };
  }

  /**
   * Lists available preset categories
   */
  static getPresetCatalog() {
    return Object.entries(STREET_MENU_PRESETS).map(([key, value]) => ({
      key,
      label: value.label,
      totalItems: value.items.length,
      previewItems: value.items.slice(0, 3).map((i) => `${i.emojiIcon} ${i.name} (₹${i.pricePaise / 100})`),
    }));
  }

  /**
   * Ensures a category row exists for a vendor (idempotent, case-insensitive)
   */
  static async ensureCategoryExists(db: Kysely<Database>, vendorId: string, rawName: string) {
    const name = rawName.trim().slice(0, 80);
    if (!name) return null;

    const existing = await db
      .selectFrom('menu_categories')
      .selectAll()
      .where('vendor_id', '=', vendorId)
      .where(sql<boolean>`LOWER(name) = LOWER(${name})`)
      .executeTakeFirst();

    if (existing) return existing;

    const highest = await db
      .selectFrom('menu_categories')
      .select('display_order')
      .where('vendor_id', '=', vendorId)
      .orderBy('display_order', 'desc')
      .executeTakeFirst();

    return db
      .insertInto('menu_categories')
      .values({
        vendor_id: vendorId,
        name,
        display_order: (highest?.display_order ?? -1) + 1,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /**
   * Lists all categories for a vendor with active item counts
   */
  static async getCategories(db: Kysely<Database>, vendorId: string) {
    const cats = await db
      .selectFrom('menu_categories')
      .selectAll()
      .where('vendor_id', '=', vendorId)
      .orderBy('display_order', 'asc')
      .orderBy('created_at', 'asc')
      .execute();

    const items = await db
      .selectFrom('menu_items')
      .select(['category'])
      .where('vendor_id', '=', vendorId)
      .where('is_active', '=', true)
      .execute();

    const countMap = new Map<string, number>();
    for (const row of items) {
      const key = (row.category || 'General').trim().toLowerCase();
      countMap.set(key, (countMap.get(key) || 0) + 1);
    }

    return cats.map((c) => ({
      id: c.id,
      vendorId: c.vendor_id,
      name: c.name,
      displayOrder: c.display_order,
      itemCount: countMap.get(c.name.trim().toLowerCase()) || 0,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
    }));
  }

  /**
   * Creates a new category with case-insensitive duplicate validation per vendor
   */
  static async createCategory(
    db: Kysely<Database>,
    vendorId: string,
    input: { name: string; displayOrder?: number },
  ) {
    const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : '';
    if (!name) {
      throw AppError.badRequest('Category name is required', 'MISSING_CATEGORY_NAME');
    }

    const dup = await db
      .selectFrom('menu_categories')
      .select('id')
      .where('vendor_id', '=', vendorId)
      .where(sql<boolean>`LOWER(name) = LOWER(${name})`)
      .executeTakeFirst();

    if (dup) {
      throw AppError.conflict(`Category "${name}" already exists`, 'DUPLICATE_CATEGORY');
    }

    let displayOrder = input.displayOrder;
    if (displayOrder === undefined) {
      const highest = await db
        .selectFrom('menu_categories')
        .select('display_order')
        .where('vendor_id', '=', vendorId)
        .orderBy('display_order', 'desc')
        .executeTakeFirst();
      displayOrder = (highest?.display_order ?? -1) + 1;
    }

    const created = await db
      .insertInto('menu_categories')
      .values({
        vendor_id: vendorId,
        name,
        display_order: displayOrder,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    const formatted = {
      id: created.id,
      vendorId: created.vendor_id,
      name: created.name,
      displayOrder: created.display_order,
      itemCount: 0,
      createdAt: created.created_at,
      updatedAt: created.updated_at,
    };

    try {
      WebSocketHub.broadcast(vendorId, 'menu:category_created', formatted);
    } catch (_) {}

    return formatted;
  }

  /**
   * Renames/updates a category and propagates the new name to all linked menu items
   */
  static async updateCategory(
    db: Kysely<Database>,
    vendorId: string,
    categoryId: string,
    input: { name?: string; displayOrder?: number },
  ) {
    const existing = await db
      .selectFrom('menu_categories')
      .selectAll()
      .where('id', '=', categoryId)
      .where('vendor_id', '=', vendorId)
      .executeTakeFirst();

    if (!existing) {
      throw AppError.notFound('Category not found or does not belong to your stall', 'CATEGORY_NOT_FOUND');
    }

    const nextName = input.name !== undefined ? input.name.trim().slice(0, 80) : existing.name;
    if (!nextName) {
      throw AppError.badRequest('Category name cannot be empty', 'MISSING_CATEGORY_NAME');
    }

    if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await db
        .selectFrom('menu_categories')
        .select('id')
        .where('vendor_id', '=', vendorId)
        .where('id', '!=', categoryId)
        .where(sql<boolean>`LOWER(name) = LOWER(${nextName})`)
        .executeTakeFirst();

      if (dup) {
        throw AppError.conflict(`Category "${nextName}" already exists`, 'DUPLICATE_CATEGORY');
      }
    }

    const updatedCat = await db
      .updateTable('menu_categories')
      .set({
        name: nextName,
        display_order: input.displayOrder !== undefined ? input.displayOrder : existing.display_order,
        updated_at: new Date(),
      })
      .where('id', '=', categoryId)
      .where('vendor_id', '=', vendorId)
      .returningAll()
      .executeTakeFirstOrThrow();

    let updatedItemsCount = 0;
    if (nextName !== existing.name) {
      const updatedItems = await db
        .updateTable('menu_items')
        .set({ category: nextName })
        .where('vendor_id', '=', vendorId)
        .where(sql<boolean>`LOWER(COALESCE(category, '')) = LOWER(${existing.name})`)
        .returning('id')
        .execute();
      updatedItemsCount = updatedItems.length;
    }

    const countRow = await db
      .selectFrom('menu_items')
      .select('id')
      .where('vendor_id', '=', vendorId)
      .where('is_active', '=', true)
      .where(sql<boolean>`LOWER(COALESCE(category, '')) = LOWER(${nextName})`)
      .execute();

    const formatted = {
      id: updatedCat.id,
      vendorId: updatedCat.vendor_id,
      name: updatedCat.name,
      displayOrder: updatedCat.display_order,
      itemCount: countRow.length,
      createdAt: updatedCat.created_at,
      updatedAt: updatedCat.updated_at,
    };

    try {
      WebSocketHub.broadcast(vendorId, 'menu:category_updated', {
        category: formatted,
        oldName: existing.name,
        newName: nextName,
        updatedItemsCount,
      });
    } catch (_) {}

    return {
      category: formatted,
      oldName: existing.name,
      updatedItemsCount,
    };
  }

  /**
   * Deletes a category and safely reassigns any linked menu items to a target category (default: 'General')
   */
  static async deleteCategory(
    db: Kysely<Database>,
    vendorId: string,
    categoryId: string,
    options?: { reassignTo?: string },
  ) {
    const existing = await db
      .selectFrom('menu_categories')
      .selectAll()
      .where('id', '=', categoryId)
      .where('vendor_id', '=', vendorId)
      .executeTakeFirst();

    if (!existing) {
      throw AppError.notFound('Category not found or does not belong to your stall', 'CATEGORY_NOT_FOUND');
    }

    const linkedItems = await db
      .selectFrom('menu_items')
      .select(['id'])
      .where('vendor_id', '=', vendorId)
      .where('is_active', '=', true)
      .where(sql<boolean>`LOWER(COALESCE(category, '')) = LOWER(${existing.name})`)
      .execute();

    let reassignedTo: string | null = null;
    let reassignedCount = 0;

    if (linkedItems.length > 0) {
      const requestedTarget = options?.reassignTo?.trim().slice(0, 80);
      const targetName =
        requestedTarget && requestedTarget.toLowerCase() !== existing.name.toLowerCase()
          ? requestedTarget
          : existing.name.toLowerCase() === 'general'
            ? 'Uncategorized'
            : 'General';

      await MenuService.ensureCategoryExists(db, vendorId, targetName);

      const updated = await db
        .updateTable('menu_items')
        .set({ category: targetName })
        .where('vendor_id', '=', vendorId)
        .where(sql<boolean>`LOWER(COALESCE(category, '')) = LOWER(${existing.name})`)
        .returning('id')
        .execute();

      reassignedTo = targetName;
      reassignedCount = updated.length;
    }

    await db
      .deleteFrom('menu_categories')
      .where('id', '=', categoryId)
      .where('vendor_id', '=', vendorId)
      .execute();

    const result = {
      success: true,
      deletedCategoryId: categoryId,
      deletedName: existing.name,
      reassignedTo,
      reassignedCount,
    };

    try {
      WebSocketHub.broadcast(vendorId, 'menu:category_deleted', result);
    } catch (_) {}

    return result;
  }
}
