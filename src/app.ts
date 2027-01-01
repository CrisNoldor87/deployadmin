import express from 'express';
import cors from 'cors';
import { CONFIG } from './config.js';
import { ensureDbInitialized, getDbEngine } from './db.js';
import { getConfiguredEmailMode } from './mailer.js';
import { authRouter } from './routes/auth.js';
import { publicRouter } from './routes/public.js';
import { adminRouter } from './routes/admin.js';

export const app = express();

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (
        CONFIG.corsOrigins.includes('*') ||
        CONFIG.corsOrigins.includes(origin) ||
        origin.endsWith('.vercel.app') ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:')
      ) {
        callback(null, true);
        return;
      }
      callback(new Error(`CORS bloqueado para origen: ${origin}`));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));

app.use(async (_req, res, next) => {
  try {
    await ensureDbInitialized();
    next();
  } catch (err) {
    console.error('Database init failure:', err);
    res.status(500).json({ error: 'Error inicializando base de datos Deploy OS' });
  }
});

app.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'deployadmin',
    status: 'online',
    health: '/api/health',
  });
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'deployadmin',
    dbEngine: getDbEngine(),
    emailMode: getConfiguredEmailMode(),
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRouter);
app.use('/api/public', publicRouter);
app.use('/api/admin', adminRouter);
