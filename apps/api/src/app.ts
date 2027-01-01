import path from 'node:path';
import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { platformDb, withEmptyScope } from './database/db.js';
import { sql } from 'drizzle-orm';
import { openApiSpec } from './docs/openapi.js';
import { csrfProtection } from './middleware/csrf.js';
import { errorHandler, notFoundHandler, requestId } from './middleware/error-handler.js';
import { apiRateLimit } from './middleware/rate-limit.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { chatRouter } from './modules/chat/chat.routes.js';
import { profileRouter } from './modules/profile/profile.routes.js';
import { tvRouter } from './modules/live/tv.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { rolesRouter } from './modules/roles/roles.routes.js';
import { permissionsRouter } from './modules/permissions/permissions.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { planningRouter, workOrdersRouter } from './modules/planning/planning.routes.js';
import { itemsRouter } from './modules/items/items.routes.js';
import { customersRouter, suppliersRouter } from './modules/parties/parties.routes.js';
import { salesOrdersRouter } from './modules/sales/sales.routes.js';
import { searchRouter } from './modules/search/search.routes.js';
import { goodsReceiptsRouter, purchaseOrdersRouter } from './modules/purchase/purchase.routes.js';
import { productionRouter } from './modules/production/production.routes.js';
import { stockRouter, materialIssuesRouter } from './modules/stock/stock.routes.js';
import { invoicesRouter } from './modules/invoices/invoices.routes.js';
import { mcpRouter } from './modules/mcp/mcp.routes.js';
import { masterRouter } from './modules/master/master.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { apiRoute } from './utils/route-prefix.js';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY === 'loopback' ? 'loopback' : false);

  app.use(requestId);

  // Swagger UI needs inline scripts, so it gets its own relaxed CSP and is disabled in production.
  if (env.NODE_ENV !== 'production') {
    app.get('/api/v1/openapi.json', (_req, res) => res.json(openApiSpec));
    app.use('/api/docs', helmet({ contentSecurityPolicy: false }), swaggerUi.serve, swaggerUi.setup(openApiSpec));
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'self'"],
        },
      },
      strictTransportSecurity: env.COOKIE_SECURE ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.use(
    cors({
      origin: env.WEB_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Request-Id', 'Authorization'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    }),
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '100kb', strict: true }));

  app.use('/api', apiRateLimit);

  // Uploaded avatars: served as inert images only.
  app.use(
    '/uploads',
    express.static(path.resolve(process.cwd(), env.UPLOAD_DIR), {
      dotfiles: 'deny',
      index: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
        res.setHeader('Cache-Control', 'private, max-age=3600');
      },
    }),
  );

  app.get(apiRoute('/health'), async (_req, res, next) => {
    try {
      await platformDb.execute(sql`select 1`);
      res.json({ success: true, data: { status: 'ok', database: 'up' } });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/v1', csrfProtection);
  // Placed after body parsing, so that everything below runs inside the scope of its own request.
  app.use('/api/v1', (_req, _res, next) => withEmptyScope(next));
  app.use(apiRoute('/master'), masterRouter);
  app.use(apiRoute('/auth'), authRouter);
  app.use(apiRoute('/profile'), profileRouter);
  app.use(apiRoute('/chat'), chatRouter);
  app.use(apiRoute('/dashboard'), dashboardRouter);
  app.use(apiRoute('/tv'), tvRouter);
  app.use(apiRoute('/search'), searchRouter);
  app.use(apiRoute('/customers'), customersRouter);
  app.use(apiRoute('/sales-orders'), salesOrdersRouter);
  app.use(apiRoute('/suppliers'), suppliersRouter);
  app.use(apiRoute('/purchase-orders'), purchaseOrdersRouter);
  app.use(apiRoute('/goods-receipts'), goodsReceiptsRouter);
  app.use(apiRoute('/production'), productionRouter);
  app.use(apiRoute('/items'), itemsRouter);
  app.use(apiRoute('/stock'), stockRouter);
  app.use(apiRoute('/material-issues'), materialIssuesRouter);
  app.use(apiRoute('/invoices'), invoicesRouter);
  app.use(apiRoute('/reports'), reportsRouter);
  app.use(apiRoute('/planning'), planningRouter);
  app.use(apiRoute('/work-orders'), workOrdersRouter);
  app.use(apiRoute('/users'), usersRouter);
  app.use(apiRoute('/roles'), rolesRouter);
  app.use(apiRoute('/permissions'), permissionsRouter);
  app.use(apiRoute('/notifications'), notificationsRouter);
  app.use(apiRoute('/settings'), settingsRouter);
  app.use(apiRoute('/mcp'), mcpRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
