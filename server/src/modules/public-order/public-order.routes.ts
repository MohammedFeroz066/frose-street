import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { validateSchema } from '../auth/auth.schemas.js';
import { PublicOrderService } from './public-order.service.js';
import { addPublicOrderSubscriber } from './public-order.sse.js';

const SlugParamSchema = z.object({
  slug: z.string().min(1).max(80),
}).strict();

const TrackingTokenParamSchema = z.object({
  trackingToken: z.string().uuid(),
}).strict();

const CreatePublicOrderSchema = z.object({
  slug: z.string().min(1).max(80),
  tableCode: z.string().max(40).nullable().optional(),
  customerPhone: z.string().max(20).nullable().optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1).max(100),
        quantity: z.number().int().min(1).max(50),
        variantName: z.string().max(80).optional(),
        notes: z.string().max(120).optional(),
      }).strict(),
    )
    .min(1)
    .max(50),
  paymentMethod: z.enum(['cash', 'upi', 'split']),
  paymentSplitCashPaise: z.number().int().nonnegative().optional(),
  paymentSplitUpiPaise: z.number().int().nonnegative().optional(),
  paymentProofBase64: z.string().max(500_000).nullable().optional(),
}).strict();

export const publicOrderRoutes: FastifyPluginAsync = async (app) => {
  app.get('/stalls/:slug', async (request, reply) => {
    const { slug } = validateSchema(SlugParamSchema, request.params);
    const table = typeof (request.query as any)?.table === 'string' ? (request.query as any).table : undefined;
    const data = await PublicOrderService.getPublicStallData(slug, table);
    return reply.status(200).send(data);
  });

  app.post(
    '/orders',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = validateSchema(CreatePublicOrderSchema, request.body);
      const result = await PublicOrderService.createPublicOrder(body);
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/stalls/:slug/orders',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const { slug } = validateSchema(SlugParamSchema, request.params);
      const rawBody = (request.body && typeof request.body === 'object') ? request.body as Record<string, unknown> : {};
      const body = validateSchema(CreatePublicOrderSchema, { ...rawBody, slug });
      const result = await PublicOrderService.createPublicOrder(body);
      return reply.status(201).send(result);
    },
  );

  app.get('/orders/:trackingToken', async (request, reply) => {
    const { trackingToken } = validateSchema(TrackingTokenParamSchema, request.params);
    const result = await PublicOrderService.getPublicOrderByToken(trackingToken);
    return reply.status(200).send(result);
  });

  app.get('/orders/:trackingToken/stream', async (request, reply) => {
    const { trackingToken } = validateSchema(TrackingTokenParamSchema, request.params);
    const snapshot = await PublicOrderService.getPublicOrderByToken(trackingToken);

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    res.write(`event: order_update\ndata: ${JSON.stringify(snapshot)}\n\n`);

    const unsubscribe = addPublicOrderSubscriber(trackingToken, res);
    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // Ignore closed socket
      }
    }, 20000);

    request.raw.on('close', () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });
};
