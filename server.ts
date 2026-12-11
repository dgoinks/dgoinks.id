import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { DgoinksAppBundle } from './src/server/createApp';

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

const rootApp = express();
rootApp.set('trust proxy', 1);

let settledBundle: DgoinksAppBundle | null = null;
let dgoinksAppPromise: Promise<DgoinksAppBundle> | null = null;
let viteMiddlewarePromise: Promise<(req: Request, res: Response, next: NextFunction) => void> | null =
  null;
let viteInitError: unknown = null;

function getDgoinksBundle(): Promise<DgoinksAppBundle> {
  if (!dgoinksAppPromise) {
    dgoinksAppPromise = import('./src/server/createApp').then(async ({ createDgoinksApp }) => {
      const bundle = createDgoinksApp();
      settledBundle = bundle;
      try {
        const { getTursoConfigStatus } = await import('./src/db/client');
        const status = getTursoConfigStatus();
        console.log(`Turso status: ${status.message}`);
      } catch {
        // Ignore status log error during startup
      }
      return bundle;
    });
  }
  return dgoinksAppPromise;
}

if (process.env.NODE_ENV !== 'production') {
  rootApp.get('/@vite/client', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(NO_HMR_VITE_CLIENT_SHIM);
  });
}

rootApp.get('/api/health', async (req: Request, res: Response, next: NextFunction) => {
  if (!settledBundle) {
    res.json({
      ok: true,
      status: 'initializing',
      configured: Boolean(process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL),
    });
    return;
  }
  return settledBundle.app(req, res, next);
});

rootApp.use(async (req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
    try {
      const bundle = await getDgoinksBundle();
      return bundle.app(req, res, next);
    } catch (err) {
      return next(err);
    }
  }
  return next();
});

if (process.env.NODE_ENV !== 'production') {
  rootApp.use(async (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
      return next();
    }
    try {
      if (!viteMiddlewarePromise) {
        viteMiddlewarePromise = import('vite')
          .then(({ createServer: createViteServer }) =>
            createViteServer({
              server: {
                middlewareMode: true,
                hmr: false,
                ws: false,
                watch: null,
              },
              appType: 'spa',
            })
          )
          .then((vite) => vite.middlewares as (req: Request, res: Response, next: NextFunction) => void)
          .catch((err) => {
            viteInitError = err;
            console.error('Failed to initialize Vite dev middleware:', err);
            throw err;
          });
      }
      const middlewares = await viteMiddlewarePromise;
      return middlewares(req, res, next);
    } catch (err) {
      return next(err ?? viteInitError);
    }
  });
} else {
  const distDir = path.resolve(process.cwd(), 'dist');
  rootApp.use(express.static(distDir));
  rootApp.get('*', (_req: Request, res: Response) => {
    const indexFile = path.join(distDir, 'index.html');
    if (fs.existsSync(indexFile)) {
      res.sendFile(indexFile);
    } else {
      res.status(404).send('Build output not found. Run npm run build.');
    }
  });
}

rootApp.listen(PORT, HOST, () => {
  console.log(`DGOINKS server listening on http://${HOST}:${PORT}`);
  // Warm up backend API & Vite immediately after TCP bind succeeds
  void getDgoinksBundle().catch((err) => {
    console.error('Failed to initialize DGOINKS backend:', err);
  });
  if (process.env.NODE_ENV !== 'production' && !viteMiddlewarePromise) {
    viteMiddlewarePromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
            ws: false,
            watch: null,
          },
          appType: 'spa',
        })
      )
      .then((vite) => vite.middlewares as (req: Request, res: Response, next: NextFunction) => void)
      .catch((err) => {
        viteInitError = err;
        console.error('Failed to initialize Vite dev middleware:', err);
        throw err;
      });
  }
});
