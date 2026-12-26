import { env } from './config/env.js';
import { createApp } from './app.js';
import { closeDatabase, requireCompanyScope } from './database/db.js';

requireCompanyScope();
const app = createApp();

const server = app.listen(env.API_PORT, (err?: Error) => {
  // Express calls this for a failure too, such as a port that is already in use.
  if (err) {
    console.error(`[api] Could not start on port ${env.API_PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`[api] ${env.APP_NAME} API listening on http://localhost:${env.API_PORT} (${env.NODE_ENV})`);
  if (env.NODE_ENV !== 'production') {
    console.log(`[api] Swagger UI: http://localhost:${env.API_PORT}/api/docs`);
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 35_000;

function shutdown(signal: string) {
  console.log(`[api] ${signal} received, shutting down`);
  server.close(() => {
    void closeDatabase().then(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
