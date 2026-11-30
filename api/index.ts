import type { IncomingMessage, ServerResponse } from 'node:http';
import { createDgoinksApp } from '../src/server/createApp';

const { app } = createDgoinksApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url && !req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
  }
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
