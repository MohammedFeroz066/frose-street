import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { MenuService } from './menu.service.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validateSchema } from '../auth/auth.schemas.js';
import { withTenantContext } from '../../db/rls-context.js';

const MenuListQuerySchema = z.object({
  availableOnly: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
}).strict();

const SeedPresetSchema = z.object({
  presetKey: z.string().min(1).max(80),
}).strict();

const MenuVariantSchema = z.object({
  name: z.string().trim().min(1).max(60),
  pricePaise: z.number().int().positive(),
}).strict();

const SAFE_RASTER_DATA_URI_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_IMAGE_DATA_URI_CHARS = 180_000;

function isValidDishImageUrl(val: string): boolean {
  const trimmed = val.trim();
  if (trimmed === '') return true;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.length <= 2048;
  }
  if (SAFE_RASTER_DATA_URI_RE.test(trimmed)) {
    return trimmed.length <= MAX_IMAGE_DATA_URI_CHARS;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && trimmed.length <= 2048;
  } catch {
    return false;
  }
}

const CreateMenuSchema = z.object({
  name: z.string().min(1).max(120),
  pricePaise: z.number(),
  category: z.string().max(80).optional(),
  emojiIcon: z.string().max(16).optional(),
  colorHex: z.string().max(20).optional(),
  imageUrl: z
    .string()
    .max(MAX_IMAGE_DATA_URI_CHARS)
    .refine(isValidDishImageUrl, {
      message: 'Invalid imageUrl: must be https://, safe /path, or base64 jpeg/png/webp <= 180KB',
    })
    .nullable()
    .optional(),
  isVeg: z.boolean().optional(),
  variants: z.array(MenuVariantSchema).max(12).nullable().optional(),
  displayOrder: z.number().int().optional(),
  isAvailable: z.boolean().optional(),
}).strict();

const UpdateMenuSchema = CreateMenuSchema.partial().strict();
const MenuIdParamSchema = z.object({ id: z.string().min(1).max(100) }).strict();

const CreateCategorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  displayOrder: z.number().int().optional(),
}).strict();

const UpdateCategorySchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  displayOrder: z.number().int().optional(),
}).strict();

const DeleteCategoryQuerySchema = z.object({
  reassignTo: z.string().trim().min(1).max(80).optional(),
}).strict();

export const menuRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  /**
   * GET /api/v1/menu
   * Retrieves active menu items for stall
   */
  app.get('/', { preHandler: [requireAuth, requireRole('owner', 'cashier', 'superadmin')] }, async (request, reply) => {
    const query = validateSchema(MenuListQuerySchema, request.query || {});
    const availableOnly = query.availableOnly === 'true' || query.availableOnly === true;

    const items = await withTenantContext(request.user!.sub, (db) =>
      MenuService.getMenuItems(db, request.user!.sub, { availableOnly }),
    );

    return reply.status(200).send({
      status: 'success',
      count: items.length,
      items,
    });
  });

  /**
   * GET /api/v1/menu/categories
   * Lists all vendor categories with active item counts
   */
  app.get('/categories', { preHandler: [requireAuth, requireRole('owner', 'cashier', 'superadmin')] }, async (request, reply) => {
    const categories = await withTenantContext(request.user!.sub, (db) =>
      MenuService.getCategories(db, request.user!.sub),
    );
    return reply.status(200).send({
      status: 'success',
      count: categories.length,
      categories,
    });
  });

  /**
   * POST /api/v1/menu/categories
   * Creates a new vendor category
   */
  app.post(
    '/categories',
    { preHandler: [requireAuth, requireRole('owner', 'cashier')] },
    async (request, reply) => {
      const body = validateSchema(CreateCategorySchema, request.body);
      const category = await withTenantContext(request.user!.sub, (db) =>
        MenuService.createCategory(db, request.user!.sub, body),
      );
      return reply.status(201).send({
        status: 'success',
        message: `Category "${category.name}" created`,
        category,
      });
    },
  );

  /**
   * PUT /api/v1/menu/categories/:id
   * Renames/updates a category and propagates to linked menu items
   */
  app.put(
    '/categories/:id',
    { preHandler: [requireAuth, requireRole('owner', 'cashier')] },
    async (request, reply) => {
      const params = validateSchema(MenuIdParamSchema, request.params);
      const body = validateSchema(UpdateCategorySchema, request.body || {});
      const result = await withTenantContext(request.user!.sub, (db) =>
        MenuService.updateCategory(db, request.user!.sub, params.id, body),
      );
      return reply.status(200).send({
        status: 'success',
        message: `Category renamed to "${result.category.name}"`,
        ...result,
      });
    },
  );

  /**
   * DELETE /api/v1/menu/categories/:id
   * Deletes a category and safely reassigns any linked menu items
   */
  app.delete(
    '/categories/:id',
    { preHandler: [requireAuth, requireRole('owner', 'cashier')] },
    async (request, reply) => {
      const params = validateSchema(MenuIdParamSchema, request.params);
      const query = validateSchema(DeleteCategoryQuerySchema, request.query || {});
      const result = await withTenantContext(request.user!.sub, (db) =>
        MenuService.deleteCategory(db, request.user!.sub, params.id, { reassignTo: query.reassignTo }),
      );
      return reply.status(200).send(result);
    },
  );

  /**
   * GET /api/v1/menu/presets
   * Returns catalog of pre-packaged street food menus
   */
  app.get('/presets', async (_request, reply) => {
    const presets = MenuService.getPresetCatalog();
    return reply.status(200).send({
      status: 'success',
      presets,
    });
  });

  /**
   * POST /api/v1/menu/presets/seed
   * 1-Tap seeds preset items for stall
   */
  app.post(
    '/presets/seed',
    { preHandler: [requireAuth, requireRole('owner', 'cashier')] },
    async (request, reply) => {
      const body = validateSchema(SeedPresetSchema, request.body);

      const result = await withTenantContext(request.user!.sub, (db) =>
        MenuService.seedPresets(db, request.user!.sub, body.presetKey),
      );

      return reply.status(201).send({
        status: 'success',
        message: `Successfully seeded ${result.itemsCount} items from "${result.presetLabel}"`,
        ...result,
      });
    },
  );

  /**
   * POST /api/v1/menu
   * Adds a new item with strict integer paise price
   */
  app.post(
    '/',
    { preHandler: [requireAuth, requireRole('owner', 'cashier')] },
    async (request, reply) => {
      const body = validateSchema(CreateMenuSchema, request.body);

      const item = await withTenantContext(request.user!.sub, (db) =>
        MenuService.createMenuItem(db, request.user!.sub, body),
      );

      return reply.status(201).send({
        status: 'success',
        message: 'Menu item created successfully',
        item,
      });
    },
  );

  /**
   * PUT /api/v1/menu/:id
   * Updates an existing menu item
   */
  app.put(
    '/:id',
    { preHandler: [requireAuth, requireRole('owner', 'cashier')] },
    async (request, reply) => {
      const params = validateSchema(MenuIdParamSchema, request.params);
      const body = validateSchema(UpdateMenuSchema, request.body || {});

      const item = await withTenantContext(request.user!.sub, (db) =>
        MenuService.updateMenuItem(db, request.user!.sub, params.id, body),
      );

      return reply.status(200).send({
        status: 'success',
        message: 'Menu item updated successfully',
        item,
      });
    },
  );

  /**
   * PATCH /api/v1/menu/:id/toggle-available
   * 1-Tap toggle availability (In-Stock / Out-of-Stock)
   * Accessible by owner, cashier, and cook
   */
  app.patch(
    '/:id/toggle-available',
    { preHandler: [requireAuth, requireRole('owner', 'cashier', 'cook')] },
    async (request, reply) => {
      const params = validateSchema(MenuIdParamSchema, request.params);

      const result = await withTenantContext(request.user!.sub, (db) =>
        MenuService.toggleAvailability(db, request.user!.sub, params.id),
      );

      return reply.status(200).send({
        status: 'success',
        ...result,
      });
    },
  );

  /**
   * DELETE /api/v1/menu/:id
   * Soft-deletes a menu item
   */
  app.delete(
    '/:id',
    { preHandler: [requireAuth, requireRole('owner', 'cashier')] },
    async (request, reply) => {
      const params = validateSchema(MenuIdParamSchema, request.params);

      const result = await withTenantContext(request.user!.sub, (db) =>
        MenuService.deleteMenuItem(db, request.user!.sub, params.id),
      );

      return reply.status(200).send({
        status: 'success',
        message: result.message,
      });
    },
  );
};
