import { app } from './app.js';
import { CONFIG } from './config.js';
import { ensureDbInitialized, getDbEngine } from './db.js';
import { getConfiguredEmailMode } from './mailer.js';

async function start() {
  await ensureDbInitialized();
  app.listen(CONFIG.port, () => {
    console.log(
      `[deployadmin] API activa en http://localhost:${CONFIG.port} | DB: ${getDbEngine()} | Email: ${getConfiguredEmailMode()}`
    );
  });
}

start().catch((err) => {
  console.error('Error fatal al iniciar deployadmin:', err);
  process.exit(1);
});
