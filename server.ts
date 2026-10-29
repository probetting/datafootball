import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  handleGetMatches,
  handleHydrateMatches,
  handleSyncResults,
} from './api/_engine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/matches', async (req, res, next) => {
    try {
      await handleGetMatches(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/hydrate', async (req, res, next) => {
    try {
      await handleHydrateMatches(req, res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/sync-results', async (req, res, next) => {
    try {
      await handleSyncResults(req, res);
    } catch (err) {
      next(err);
    }
  });

  // Never allow unmatched /api/* routes to fall through to SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API non trovato.' });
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

  // Ensure any Express-level error on /api/* returns JSON rather than HTML
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Errore interno del server API.',
        });
      }
      return;
    }
    next(err);
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QuotaPPG server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
