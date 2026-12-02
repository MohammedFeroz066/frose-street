import fastify, { FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyWebsocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import fs from 'node:fs';
import { loadConfig, isOriginAllowed, EnvironmentConfig } from './config/env.js';
import { getBuildInfo } from './config/build-info.js';
import { getDatabase, verifyRuntimeDatabaseRole } from './db/database.js';
import { sql } from 'kysely';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createCsrfProtection } from './middleware/csrf.js';
import { AppError } from './errors/app-error.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { deviceRoutes } from './modules/devices/device.routes.js';
import { menuRoutes } from './modules/menu/menu.routes.js';
import { orderRoutes } from './modules/orders/order.routes.js';
import { websocketRoutes, handleWsConnection, httpWsFallback, verifyWsUpgrade } from './modules/websocket/websocket.routes.js';
import { gallaRoutes } from './modules/galla/galla.routes.js';
import { paymentRoutes } from './modules/payments/payment.routes.js';
import { subscriptionRoutes } from './modules/subscriptions/subscription.routes.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { tableRoutes } from './modules/tables/table.routes.js';
import { publicOrderRoutes } from './modules/public-order/public-order.routes.js';
import type { HealthCheckResponse } from '../../shared/types/index.js';

export interface BuildAppOptions {
  config?: EnvironmentConfig;
  logger?: boolean;
  rateLimitMax?: number;
}

declare module 'fastify' {
  interface FastifyInstance {
    froseConfig?: EnvironmentConfig;
  }
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = options.config || loadConfig();

  if (process.env.USE_MEMORY_DB !== 'true' && config.NODE_ENV !== 'test') {
    await verifyRuntimeDatabaseRole(undefined, config.NODE_ENV);
  }

  const app = fastify({
    logger: options.logger ?? false,
    trustProxy: ['127.0.0.1', '::1', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'],
  });

  app.decorate('froseConfig', config);

  // Request Duration Timing (X-Response-Time Header)
  app.addHook('onRequest', async (req, _reply) => {
    (req as any).startTime = process.hrtime();
  });

  app.addHook('onSend', async (req, reply, payload) => {
    if ((req as any).startTime) {
      const diff = process.hrtime((req as any).startTime);
      const timeMs = (diff[0] * 1e3 + diff[1] * 1e-6).toFixed(2);
      reply.header('X-Response-Time', `${timeMs}ms`);
    }
    return payload;
  });

  // CORS Configuration (Strict exact-origin allowlist)
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (isOriginAllowed(origin, config)) {
        return cb(null, true);
      }
      return cb(null, false);
    },
    credentials: true,
  });

  // Cookie Plugin
  await app.register(cookie, {
    secret: config.JWT_SECRET,
  });

  // Security Headers & Enforced Strict CSP (@fastify/helmet)
  await app.register(helmet, {
    contentSecurityPolicy: {
      reportOnly: false,
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        ...(config.NODE_ENV === 'production' ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: config.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    crossOriginEmbedderPolicy: false,
  });

  // Rate Limiting Plugin (100 requests per minute on API routes; static assets excluded)
  const STATIC_ASSET_REGEX = /\.(?:html|js|mjs|css|webp|png|jpe?g|svg|gif|ico|woff2?|ttf|eot|json|webmanifest)$/i;
  const HTML_PORTAL_PATHS = new Set(['/', '/billing', '/packaging', '/kitchen', '/register', '/menu-setup', '/admin', '/login']);
  await app.register(rateLimit, {
    max: options.rateLimitMax ?? (config.NODE_ENV === 'test' ? 1000 : 100),
    timeWindow: '1 minute',
    allowList: (req) => {
      const urlPath = (req.url || '/').split('?')[0] || '/';
      if (urlPath.startsWith('/api/')) return false;
      if (STATIC_ASSET_REGEX.test(urlPath) || urlPath === '/favicon.ico') return true;
      const accept = String(req.headers.accept || '');
      return (HTML_PORTAL_PATHS.has(urlPath) || urlPath.startsWith('/order/')) && accept.includes('text/html');
    },
  });

  // WebSockets Plugin
  await app.register(fastifyWebsocket, {
    options: {
      maxPayload: 1048576, // 1MB max payload
    },
  });

  // Global Error Handlers (RFC 7807)
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  // Anti-CSRF Origin and Custom Header Verification Hook
  app.addHook('preHandler', createCsrfProtection(config));

  // Serve PWA Client Static Files
  const clientDir = path.resolve(config.CLIENT_DIR || path.resolve(process.cwd(), 'client'));
  getBuildInfo({ clientDir });

  // PWA-UPD-01: Public lightweight build version endpoint (rate-limit friendly, never cached)
  app.get(
    '/api/v1/version',
    {
      config: {
        rateLimit: {
          max: 300,
          timeWindow: '1 minute',
        },
      },
    },
    async (_request, reply) => {
      const info = getBuildInfo({ clientDir });
      return reply
        .header('Cache-Control', 'no-store')
        .header('CDN-Cache-Control', 'no-store')
        .status(200)
        .send(info);
    },
  );

  // PWA-UPD-01: Dynamic Service Worker route (registered BEFORE @fastify/static)
  app.get('/sw.js', async (_request, reply) => {
    const swPath = path.join(clientDir, 'sw.js');
    if (!fs.existsSync(swPath)) {
      return reply.status(404).send({ error: 'Service worker not found' });
    }
    const info = getBuildInfo({ clientDir });
    const raw = fs.readFileSync(swPath, 'utf8');
    const rendered = raw.replace(/__FROSE_BUILD_ID__/g, info.buildId);
    return reply
      .header('Content-Type', 'application/javascript; charset=utf-8')
      .header('Cache-Control', 'no-cache, no-store, must-revalidate')
      .header('CDN-Cache-Control', 'no-store')
      .header('Cloudflare-CDN-Cache-Control', 'no-store')
      .header('Service-Worker-Allowed', '/')
      .status(200)
      .send(rendered);
  });

  const renderStampedHtml = (rawHtml: string, buildId: string): string => {
    return rawHtml
      .replace(/(<script[^>]+src=["'])(\/js\/[^"'?]+)(?:\?[^"']*)?(["'])/gi, `$1$2?v=${buildId}$3`)
      .replace(/(<link[^>]+href=["'])(\/css\/[^"'?]+)(?:\?[^"']*)?(["'])/gi, `$1$2?v=${buildId}$3`)
      .replace(/(<link[^>]+href=["'])(\/manifest\.json)(?:\?[^"']*)?(["'])/gi, `$1$2?v=${buildId}$3`);
  };

  const sendPortalHtml = (reply: any, fileName: string): boolean => {
    const targetPath = path.join(clientDir, fileName);
    if (!fs.existsSync(targetPath)) return false;
    const info = getBuildInfo({ clientDir });
    const stamped = renderStampedHtml(fs.readFileSync(targetPath, 'utf8'), info.buildId);
    reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-cache, no-store, must-revalidate')
      .header('CDN-Cache-Control', 'no-store')
      .header('Cloudflare-CDN-Cache-Control', 'no-store')
      .send(stamped);
    return true;
  };

  // Atomic HTML -> JS/CSS/Manifest version stamping (registered BEFORE @fastify/static)
  const htmlFileRoutes: Array<{ route: string; file: string }> = [
    { route: '/', file: 'index.html' },
    { route: '/index.html', file: 'index.html' },
    { route: '/login.html', file: 'login.html' },
    { route: '/register.html', file: 'register.html' },
    { route: '/billing.html', file: 'billing.html' },
    { route: '/kitchen.html', file: 'kitchen.html' },
    { route: '/packaging.html', file: 'packaging.html' },
    { route: '/menu-setup.html', file: 'menu-setup.html' },
    { route: '/admin.html', file: 'admin.html' },
  ];
  for (const entry of htmlFileRoutes) {
    app.get(entry.route, async (_req, reply) => {
      if (sendPortalHtml(reply, entry.file)) return reply;
      return reply.status(404).send({ error: 'Page not found' });
    });
  }

  try {
    await app.register(fastifyStatic, {
      root: clientDir,
      prefix: '/',
      decorateReply: false,
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/').toLowerCase();
        if (normalized.endsWith('.html')) {
          res.header('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.header('CDN-Cache-Control', 'no-store');
          res.header('Cloudflare-CDN-Cache-Control', 'no-store');
        } else if (
          normalized.endsWith('/manifest.json') ||
          normalized.endsWith('.js') ||
          normalized.endsWith('.mjs') ||
          normalized.endsWith('.css')
        ) {
          res.header('Cache-Control', 'no-cache, must-revalidate');
          res.header('CDN-Cache-Control', 'no-cache');
        } else {
          res.header('Cache-Control', 'public, max-age=0, must-revalidate');
        }
      },
    });
  } catch {
    // Ignore static serving error in test environments if directory missing
  }

  // Favicon Route (Prevents 404 clutter in mobile browsers)
  app.get('/favicon.ico', async (_request, reply) => {
    return reply.status(204).send();
  });

  // Health Check Endpoint
  app.get('/health', async (_request, reply) => {
    const response: HealthCheckResponse & { uptime: number; environment: string } = {
      status: 'ok',
      service: 'frose-street',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: config.NODE_ENV,
      portals: {
        billing: '/billing',
        packaging: '/packaging',
        kitchen: '/kitchen',
      },
    };
    return reply.status(200).send(response);
  });

  // Readiness Probe (Verifies live PostgreSQL connectivity without leaking internal errors)
  app.get('/health/ready', async (_request, reply) => {
    const timestamp = new Date().toISOString();
    try {
      const customProbe = (app as any).froseHealthProbe;
      if (typeof customProbe === 'function') {
        await customProbe();
      } else if (process.env.USE_MEMORY_DB !== 'true') {
        const db = getDatabase();
        await sql`SELECT 1`.execute(db);
      }
      return reply.status(200).send({
        status: 'ok',
        db: 'connected',
        timestamp,
      });
    } catch {
      return reply.status(503).send({
        status: 'error',
        db: 'unavailable',
        timestamp,
      });
    }
  });

  // Portal routing aliases (HTML responses use sendPortalHtml with stamped ?v=<buildId>)
  app.get('/billing', async (req, reply) => {
    const accept = req.headers.accept || '';
    if (accept.includes('text/html') && sendPortalHtml(reply, 'billing.html')) {
      return reply;
    }
    return reply.status(200).send({
      portal: 'billing',
      status: 'ready',
      message: 'FROSE Street Billing Portal',
    });
  });

  app.get('/packaging', async (req, reply) => {
    const accept = req.headers.accept || '';
    if (accept.includes('text/html') && sendPortalHtml(reply, 'packaging.html')) {
      return reply;
    }
    return reply.status(200).send({
      portal: 'packaging',
      status: 'ready',
      message: 'FROSE Street Packaging & Serving Portal',
    });
  });

  app.get('/kitchen', async (req, reply) => {
    const accept = req.headers.accept || '';
    if (accept.includes('text/html') && sendPortalHtml(reply, 'kitchen.html')) {
      return reply;
    }
    return reply.status(200).send({
      portal: 'kitchen',
      status: 'ready',
      message: 'FROSE Street Kitchen Display Portal',
    });
  });

  // Registration & Onboarding Page Route
  app.get('/register', async (_req, reply) => {
    if (sendPortalHtml(reply, 'register.html')) return reply;
    return reply.status(404).send({ error: 'Register page not found' });
  });

  // Menu & Inventory Configuration Portal Route
  app.get('/menu-setup', async (_req, reply) => {
    if (sendPortalHtml(reply, 'menu-setup.html')) return reply;
    return reply.status(404).send({ error: 'Menu setup page not found' });
  });

  // Super Admin Portal Route
  app.get('/admin', async (_req, reply) => {
    if (sendPortalHtml(reply, 'admin.html')) return reply;
    return reply.status(404).send({ error: 'Super Admin page not found' });
  });

  // Public Customer QR Self-Ordering Portal Route (/order/:slug)
  app.get('/order/:slug', async (_req, reply) => {
    if (sendPortalHtml(reply, 'order.html')) return reply;
    return reply.status(404).send({ error: 'Order page not found' });
  });

  // Login Page Route
  app.get('/login', async (_req, reply) => {
    if (sendPortalHtml(reply, 'login.html')) return reply;
    if (sendPortalHtml(reply, 'register.html')) return reply;
    return reply.status(404).send({ error: 'Login page not found' });
  });

  // Phase 5: Authentication Routes (/api/v1/auth)
  await app.register(authRoutes, { prefix: '/api/v1/auth' });

  // Phase 6: Device Pairing Routes (/api/v1/devices)
  await app.register(deviceRoutes, { prefix: '/api/v1/devices' });

  // Phase 7: Menu Management Routes (/api/v1/menu)
  await app.register(menuRoutes, { prefix: '/api/v1/menu' });

  // Phase 8: Order & Token Engine Routes (/api/v1/orders)
  await app.register(orderRoutes, { prefix: '/api/v1/orders' });

  // Phase 9: Real-Time WebSocket Routes (/api/v1/ws and alias /ws)
  await app.register(websocketRoutes, { prefix: '/api/v1/ws' });
  app.route({
    method: 'GET',
    url: '/ws',
    preValidation: [verifyWsUpgrade],
    wsHandler: handleWsConnection,
    handler: httpWsFallback,
  });

  // Phase 10: Daily Galla, Expenses & Z-Report Routes (/api/v1/galla)
  await app.register(gallaRoutes, { prefix: '/api/v1/galla' });

  // Phase 16: UPI Dynamic QR & Payment Flow Routes (/api/v1/payments)
  await app.register(paymentRoutes, { prefix: '/api/v1/payments' });

  // Phase 18: Subscription, SaaS Licensing & Renewal Routes (/api/v1/subscriptions)
  await app.register(subscriptionRoutes, { prefix: '/api/v1/subscriptions' });

  // Phase 21: Super Admin Multi-Restaurant Management Routes (/api/v1/admin)
  await app.register(adminRoutes, { prefix: '/api/v1/admin' });

  // QR-03: Vendor Dine-In Tables & QR Ordering Pause Routes (/api/v1/tables)
  await app.register(tableRoutes, { prefix: '/api/v1/tables' });

  // QR-04: Public Customer QR Ordering & SSE Tracking Routes (/api/v1/public)
  await app.register(publicOrderRoutes, { prefix: '/api/v1/public' });

  // Test-only endpoint for verifying error handler
  if (config.NODE_ENV === 'test') {
    app.get('/test/custom-error', async () => {
      throw AppError.forbidden('Custom forbidden test error', 'AUTH_FORBIDDEN');
    });

    app.get('/test/unhandled-error', async () => {
      throw new Error('Explosive unhandled error');
    });
  }

  return app;
}
