import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { bootstrapTursoDatabase } from './src/db/bootstrap';
import { getTursoConfigStatus } from './src/db/client';
import { registerApiRoutes } from './src/server/registerApiRoutes';
import { startDigiflazzCatalogScheduler } from './src/server/digiflazzService';

function parseCliFlag(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const eqArg = process.argv.find((a) => a.startsWith(`${flag}=`));
  return eqArg ? eqArg.slice(flag.length + 1) : undefined;
}

const cliPort = Number(parseCliFlag('--port'));
const envPort = Number(process.env.PORT);
const PORT =
  Number.isFinite(cliPort) && cliPort > 0
    ? cliPort
    : process.env.NODE_ENV !== 'production'
      ? Number.isFinite(envPort) && envPort > 0 && envPort !== 8080
        ? envPort
        : 3000
      : Number.isFinite(envPort) && envPort > 0
        ? envPort
        : 3000;
const HOST = parseCliFlag('--host') || '0.0.0.0';

const NO_HMR_VITE_CLIENT_SHIM = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`.trim();

async function createAppServer() {
  const app = express();
  app.set('trust proxy', 1);
  const defaultJsonParser = express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  });
  app.use((req, res, next) => {
    if (req.path === '/api/media/upload' || req.path === '/api/operations/uploads/product-image') {
      return next();
    }
    return defaultJsonParser(req, res, next);
  });

  const uploadsDir = path.resolve(process.cwd(), 'public', 'uploads');
  const productUploadsDir = path.join(uploadsDir, 'products');
  if (!fs.existsSync(productUploadsDir)) {
    fs.mkdirSync(productUploadsDir, { recursive: true });
  }
  app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));

  // Start Turso schema/seed synchronization immediately without blocking port 3000 bind.
  // API endpoints (except /api/health) await settlement so cold-start requests stay race-free.
  let bootstrapSettled = false;
  const bootstrapPromise = bootstrapTursoDatabase()
    .then((startupSync) => {
      if (startupSync.configured) {
        console.log(`Turso auto-sync: ${startupSync.message}`);
      }
      return startupSync;
    })
    .catch((err) => {
      console.error('Turso auto-sync error:', err);
      return null;
    })
    .finally(() => {
      bootstrapSettled = true;
    });

  app.use('/api', async (req, _res, next) => {
    if (!bootstrapSettled && req.path !== '/health') {
      await bootstrapPromise;
    }
    next();
  });

  registerApiRoutes(app);
  bootstrapPromise.finally(() => {
    startDigiflazzCatalogScheduler();
  });

  // Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    // HMR is disabled in this runtime: serve a clean Vite dev shim without WebSocket connection attempts
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(NO_HMR_VITE_CLIENT_SHIM);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, HOST, () => {
    const status = getTursoConfigStatus();
    console.log(`DGOINKS server listening on http://${HOST}:${PORT}`);
    console.log(`Turso status: ${status.message}`);
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start DGOINKS server:', err);
  process.exit(1);
});
