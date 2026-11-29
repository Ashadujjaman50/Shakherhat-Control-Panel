import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import cookieParser from 'cookie-parser';
import { initDb } from './src/server/db.js';
import { initSqliteDb } from './src/server/sqlite.js';
import ordersRouter from './src/server/api/orders.js';
import settingsRouter from './src/server/api/settings.js';
import authRouter from './src/server/api/auth.js';
import posRouter from './src/server/api/pos.js';
import purchasesRouter from './src/server/api/purchases.js';
import accountsRouter from './src/server/api/accounts.js';
import customersRouter from './src/server/api/customers.js';

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;

  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  // Initialize DB tables if they don't exist
  try {
    await initDb();
    await initSqliteDb();
    console.log('Database initialized successfully.');
  } catch (error) {
    console.error('Failed to initialize database:', error);
  }

  // API Routes
  app.use('/api/orders', ordersRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/pos', posRouter);
  app.use('/api/purchases', purchasesRouter);
  app.use('/api/accounts', accountsRouter);
  app.use('/api/customers', customersRouter);

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Serve compiled production dist assets if dist folder exists or NODE_ENV=production
  const distPath = path.join(process.cwd(), 'dist');
  const isProduction = process.env.NODE_ENV === 'production' || fs.existsSync(path.join(distPath, 'index.html'));

  if (isProduction) {
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, () => {
    console.log(`Server is running on ${PORT}`);
  });
}

startServer();
