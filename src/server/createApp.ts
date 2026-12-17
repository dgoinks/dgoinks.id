import 'dotenv/config';
import express, { type Express, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { bootstrapTursoDatabase, type BootstrapResult } from '../db/bootstrap';
import { registerApiRoutes } from './registerApiRoutes';

export interface DgoinksAppBundle {
  app: Express;
  bootstrapPromise: Promise<BootstrapResult | null>;
}

export function createDgoinksApp(): DgoinksAppBundle {
  const app = express();
  app.set('trust proxy', 1);

  const defaultJsonParser = express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  });

  app.use((req, res, next) => {
    if (
      req.path === '/api/media/upload' ||
      req.path === '/api/operations/uploads/product-image' ||
      req.path === '/api/admin/website/upload-image'
    ) {
      return next();
    }
    return defaultJsonParser(req, res, next);
  });

  // Serve local /uploads when writable (in AI Studio / Node server); skip mkdir on read-only serverless FS
  const uploadsDir = path.resolve(process.cwd(), 'public', 'uploads');
  const productUploadsDir = path.join(uploadsDir, 'products');
  try {
    if (!fs.existsSync(productUploadsDir)) {
      fs.mkdirSync(productUploadsDir, { recursive: true });
    }
    app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));
  } catch {
    // Read-only serverless filesystem (e.g. Vercel /var/task): Cloudinary handles media storage
  }

  // Start Turso schema/seed verification without blocking port bind,
  // and ensure API endpoints (except /api/health) await settlement.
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

  app.use('/api', async (req: Request, _res: Response, next) => {
    if (!bootstrapSettled && req.path !== '/health') {
      await bootstrapPromise;
    }
    next();
  });

  registerApiRoutes(app);

  return { app, bootstrapPromise };
}
