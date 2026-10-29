import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  handleGetMatches,
  handleHydrateMatches,
  handleSyncResults,
} from './api/_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/matches', async (req, res) => {
    await handleGetMatches(req, res);
  });

  app.post('/api/matches/hydrate', async (req, res) => {
    await handleHydrateMatches(req, res);
  });

  app.post('/api/matches/sync-results', async (req, res) => {
    await handleSyncResults(req, res);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QuotaPPG server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
