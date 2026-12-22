import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { ensureSeeded } from './src/db/seed.ts';
import { ensureAuthSeeded } from './src/db/seed-auth.ts';
import { authRouter } from './src/server/routes-auth.ts';
import { academicRouter } from './src/server/routes-academic.ts';
import { peopleRouter } from './src/server/routes-people.ts';
import { attendanceExamsRouter } from './src/server/routes-attendance-exams.ts';
import { financeRouter } from './src/server/routes-finance.ts';
import { operationsRouter } from './src/server/routes-operations.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env['PORT'] ?? 3000);

  app.use(express.json({ limit: '2mb' }));

  // Public health check (exposes no internal details per PRD)
  app.get('/actuator/health', (_req, res) => {
    res.json({ status: 'UP' });
  });

  // Lazily ensure domain + auth seed data exists on first API hit
  app.use('/api', async (_req, _res, next) => {
    await ensureSeeded();
    await ensureAuthSeeded();
    next();
  });

  app.use('/api', authRouter);
  app.use('/api', academicRouter);
  app.use('/api', peopleRouter);
  app.use('/api', attendanceExamsRouter);
  app.use('/api', financeRouter);
  app.use('/api', operationsRouter);

  if (process.env['NODE_ENV'] === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`SchoolDesk server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SchoolDesk server:', err);
  process.exit(1);
});
