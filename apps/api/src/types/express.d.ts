import type { MasterAdmin } from '@akshar/shared';
import type { AuthContext } from '../modules/rbac/principal.js';

declare global {
  namespace Express {
    interface Request {
      /** Populated by `authenticate` for protected routes. Absent = anonymous. */
      auth?: AuthContext;
      /** Populated by `authenticateMaster` for the master admin panel. */
      master?: MasterAdmin & { sessionId: string };
      /** Correlation id returned as `X-Request-Id` and included in error responses. */
      requestId: string;
    }
  }
}

export {};
