/**
 * `npm run dev`: starts the API and the web app. When a port is taken, for example by another
 * project, it uses the next free one and tells both sides, so nothing in `.env` has to change.
 */
import { existsSync, readFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { parseEnv } from 'node:util';
import concurrently from 'concurrently';

const envFile = new URL('../apps/api/.env', import.meta.url);
const env = { ...(existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {}), ...process.env };

const answers = (port, host) =>
  new Promise((resolve) => {
    const socket = connect({ port, host, timeout: 1000 });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(true));
    socket.once('error', () => done(false));
  });

const opens = (port, host) =>
  new Promise((resolve) => {
    const server = createServer();
    // A computer without IPv6 has no such address, which is not the same as a port in use.
    server.once('error', (err) => resolve(!['EADDRINUSE', 'EACCES'].includes(err.code)));
    server.listen({ port, host, ipv6Only: true }, () => server.close(() => resolve(true)));
  });

/** Asks and tries: Windows can let a port be opened on one address while another address has it. */
async function isFree(port) {
  for (const host of ['127.0.0.1', '::1']) if (await answers(port, host)) return false;
  for (const host of ['127.0.0.1', '::1', '0.0.0.0', '::']) if (!(await opens(port, host))) return false;
  return true;
}

async function freePort(name, wanted) {
  for (let port = wanted; port < wanted + 50; port++) {
    if (!(await isFree(port))) continue;
    if (port !== wanted) console.log(`[dev] Port ${wanted} is in use, so the ${name} uses ${port}`);
    return port;
  }
  throw new Error(`No free port for the ${name} between ${wanted} and ${wanted + 49}`);
}

const wantedApi = Number(env.API_PORT) || 4000;
const wantedWeb = Number(env.WEB_PORT) || 5173;
const api = await freePort('API', wantedApi);
const web = await freePort('web app', wantedWeb);

const apiEnv = { API_PORT: api };
if (api !== wantedApi) apiEnv.API_PUBLIC_URL = `http://localhost:${api}`;
if (web !== 5173) apiEnv.WEB_ORIGIN = `http://localhost:${web}`;

console.log(`[dev] ERP:          http://localhost:${web}`);
console.log(`[dev] Master admin: http://localhost:${web}/master\n`);

const { result } = concurrently(
  [
    { name: 'api', command: 'npm run dev:api', prefixColor: 'blue', env: apiEnv },
    {
      name: 'web',
      command: 'npm run dev:web',
      prefixColor: 'magenta',
      env: { WEB_PORT: web, VITE_API_PROXY: `http://localhost:${api}` },
    },
  ],
  { killOthersOn: ['failure'] },
);
result.catch(() => {
  process.exitCode = 1;
});
