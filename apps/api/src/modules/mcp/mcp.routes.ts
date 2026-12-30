import { Router, type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { tokenRateLimit } from '../../middleware/rate-limit.js';
import { asyncRoute } from '../../utils/async.js';
import { buildMcpServer } from './mcp.server.js';
import { authenticateToken } from './tokens.service.js';

/**
 * @openapi
 * /mcp:
 *   post:
 *     tags: [AI access]
 *     summary: Model Context Protocol endpoint (streamable HTTP, without sessions) for AI programs
 *     description: Read-only. Needs an access key from Settings as a bearer token, and shows what its owner may see.
 *     responses:
 *       200: { description: JSON-RPC answer }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 */
export const mcpRouter = Router();
mcpRouter.post(
  '/',
  asyncRoute(authenticateToken),
  tokenRateLimit,
  asyncRoute(async (req: Request, res: Response) => {
    const server = buildMcpServer(req);
    // Every request stands on its own, so nothing has to be remembered between two of them.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req as never, res, req.body);
  }),
);
/** There is no stream to listen to and no session to end. */
mcpRouter.all('/', (_req: Request, res: Response) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
});
