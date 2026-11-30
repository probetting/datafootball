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

function resolvePort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  if (process.env.NODE_ENV === 'production') {
    const envPort = Number(process.env.PORT);
    return Number.isInteger(envPort) && envPort > 0 ? envPort : 3000;
  }
  return 3000;
}

const PORT = resolvePort();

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
    if (!process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    if (process.env.DISABLE_HMR === 'true') {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result =
            (await vite.environments?.client?.transformRequest('/@vite/client')) ??
            (await vite.transformRequest('/@vite/client'));
          if (result?.code) {
            const startToken = 'const transport = normalizeModuleRunnerTransport(';
            const endToken = 'let willUnload = false;';
            const startIdx = result.code.indexOf(startToken);
            const endIdx = result.code.indexOf(endToken);
            if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
              const patched =
                result.code.slice(0, startIdx) +
                'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });\n' +
                result.code.slice(endIdx);
              res.status(200).type('application/javascript').send(patched);
              return;
            }
          }
        } catch {
          // Fall back to default Vite middleware
        }
        next();
      });
    }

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

startServer().catch((err) => {
  console.error('Failed to start QuotaPPG server:', err);
  process.exit(1);
});
