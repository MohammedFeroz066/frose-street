import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { withTenantContext } from '../../db/rls-context.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validateSchema } from '../auth/auth.schemas.js';
import { TableService } from './table.service.js';

const TableIdParamSchema = z.object({
  id: z.string().min(1).max(100),
}).strict();

const CreateTablesSchema = z.object({
  tableCode: z.string().min(1).max(24).optional(),
  label: z.string().min(1).max(80).optional(),
  bulkStart: z.number().int().min(1).max(200).optional(),
  bulkEnd: z.number().int().min(1).max(200).optional(),
}).strict();

const UpdateTableSchema = z.object({
  label: z.string().min(1).max(80).optional(),
  isActive: z.boolean().optional(),
}).strict();

const PauseQrSchema = z.object({
  paused: z.boolean(),
}).strict();

export const tableRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth);
  app.addHook('preHandler', requireRole('owner', 'cashier', 'superadmin'));

  app.get('/', async (request, reply) => {
    const result = await withTenantContext(request.user!.sub, (db) =>
      TableService.listTables(db, request.user!.sub),
    );
    return reply.status(200).send(result);
  });

  app.post('/', { preHandler: [requireRole('owner', 'cashier', 'superadmin')] }, async (request, reply) => {
    const body = validateSchema(CreateTablesSchema, request.body);
    const tables = await withTenantContext(request.user!.sub, (db) =>
      TableService.createTables(db, request.user!.sub, body),
    );
    return reply.status(201).send({ tables });
  });

  app.put('/:id', { preHandler: [requireRole('owner', 'cashier', 'superadmin')] }, async (request, reply) => {
    const { id } = validateSchema(TableIdParamSchema, request.params);
    const body = validateSchema(UpdateTableSchema, request.body);
    const table = await withTenantContext(request.user!.sub, (db) =>
      TableService.updateTable(db, request.user!.sub, id, body),
    );
    return reply.status(200).send({ table });
  });

  app.delete('/:id', { preHandler: [requireRole('owner', 'cashier', 'superadmin')] }, async (request, reply) => {
    const { id } = validateSchema(TableIdParamSchema, request.params);
    const result = await withTenantContext(request.user!.sub, (db) =>
      TableService.deleteTable(db, request.user!.sub, id),
    );
    return reply.status(200).send(result);
  });

  app.patch('/qr-pause', { preHandler: [requireRole('owner', 'cashier', 'superadmin')] }, async (request, reply) => {
    const body = validateSchema(PauseQrSchema, request.body);
    const result = await withTenantContext(request.user!.sub, (db) =>
      TableService.setQrOrderingPaused(db, request.user!.sub, body.paused),
    );
    return reply.status(200).send(result);
  });
};
