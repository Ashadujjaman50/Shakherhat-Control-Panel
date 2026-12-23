import express from 'express';
import path from 'path';
import fs from 'fs';
import cookieParser from 'cookie-parser';
import { getMysqlDiagnostics, initDb } from './src/server/db.js';
import { getSqliteDiagnostics, initSqliteDb } from './src/server/sqlite.js';
import { resolveAppRoot } from './src/server/utils/appPaths.js';
import ordersRouter from './src/server/api/orders.js';
import settingsRouter from './src/server/api/settings.js';
import authRouter from './src/server/api/auth.js';
import posRouter from './src/server/api/pos.js';
import purchasesRouter from './src/server/api/purchases.js';
import suppliersRouter from './src/server/api/suppliers.js';
import accountsRouter from './src/server/api/accounts.js';
import customersRouter from './src/server/api/customers.js';
import steadfastRouter from './src/server/api/steadfast.js';

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  // Initialize local SQLite synchronously; check MySQL in background so Passenger/lsnode never times out on startup
  try {
    initSqliteDb();
    console.log('SQLite initialized successfully.');
  } catch (error) {
    console.error('Failed to initialize SQLite:', error);
  }

  // API Routes
  app.use('/api/orders', ordersRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/pos', posRouter);
  app.use('/api/purchases', purchasesRouter);
  app.use('/api/suppliers', suppliersRouter);
  app.use('/api/accounts', accountsRouter);
  app.use('/api/customers', customersRouter);
  app.use('/api/steadfast', steadfastRouter);

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      sqlite: getSqliteDiagnostics(),
      mysql: getMysqlDiagnostics(),
    });
  });

  // Serve compiled production dist assets if dist folder exists or NODE_ENV=production
  const appRoot = resolveAppRoot();
  const currentDir = typeof __dirname !== 'undefined' ? __dirname : appRoot;
  const distCandidates = [
    path.join(appRoot, 'dist'),
    path.join(process.cwd(), 'dist'),
    currentDir,
    path.join(currentDir, 'dist'),
  ];
  const distPath =
    distCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ||
    path.join(appRoot, 'dist');
  const isProduction = process.env.NODE_ENV === 'production' || fs.existsSync(path.join(distPath, 'index.html'));

  if (isProduction) {
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, () => {
    console.log(`Server is running on ${PORT}`);
    void initDb();
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason);
});

startServer();
