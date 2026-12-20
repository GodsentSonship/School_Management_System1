import { httpServerHandler } from 'cloudflare:node';
import { createApiApp } from '../server/createApiApp';

const WORKER_PORT = 3000;
const app = createApiApp();
app.listen(WORKER_PORT);

const expressHandler = httpServerHandler({ port: WORKER_PORT });

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface WorkerEnv {
  ASSETS: AssetsBinding;
  [key: string]: unknown;
}

function syncWorkerEnvToProcessEnv(env: WorkerEnv): void {
  if (!env || typeof env !== 'object') return;
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string' && value.length > 0) {
      process.env[key] = value;
    }
  }
  if (!process.env.SUPABASE_URL && process.env.VITE_SUPABASE_URL) {
    process.env.SUPABASE_URL = process.env.VITE_SUPABASE_URL;
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: unknown): Promise<Response> {
    syncWorkerEnvToProcessEnv(env);
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return expressHandler.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
