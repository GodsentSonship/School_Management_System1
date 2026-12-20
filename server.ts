import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { attachClassroomWebSocketServer } from './server/classroomWs';
import { createApiApp } from './server/createApiApp';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = createApiApp();

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (
              id.endsWith('vite/dist/client/client.mjs') ||
              id.endsWith('vite\\dist\\client\\client.mjs')
            ) {
              const target = 'const createWebSocketModuleRunnerTransport = (options) => {';
              if (code.includes(target)) {
                return {
                  code: code.replace(
                    target,
                    `${target}\n  return { async connect() {}, disconnect() {}, send() {} };`
                  ),
                  map: null,
                };
              }
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  attachClassroomWebSocketServer(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`EDUGAP server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export { app };
export default app;
