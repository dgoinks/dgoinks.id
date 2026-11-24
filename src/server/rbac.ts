import type { NextFunction, Response } from 'express';
import { getDb, getTursoConfigStatus } from '../db/client';
import {
  hasOperationalCapability,
  type OperationalCapability,
} from '../shared/operations';
import { resolveSessionUser, type AuthedRequest } from './stage2Routes';

export function requireCapability(capability: OperationalCapability) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const config = getTursoConfigStatus();
    const db = getDb();
    if (!config.configured || !db) {
      return res.status(503).json({
        ok: false,
        message: config.message,
      });
    }

    try {
      const user = await resolveSessionUser(req);
      if (!user) {
        return res.status(401).json({
          ok: false,
          message: 'Authentication required. Please sign in to continue.',
        });
      }

      if (!hasOperationalCapability(user.roleCode, user.secondaryRoles, capability)) {
        return res.status(403).json({
          ok: false,
          message: `Insufficient permissions: "${capability}" capability is required for this operation.`,
        });
      }

      req.authUser = user;
      return next();
    } catch (err) {
      return res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to verify permissions.',
      });
    }
  };
}
