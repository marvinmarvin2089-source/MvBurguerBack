import { demoMode } from './config/mode.js';
import { verifyDemoTargets } from './config/verifyDemoTargets.js';

import app from './app.js';
import database from './database/index.js';

const isTestEnvironment = process.env.NODE_ENV === 'test';

const port = isTestEnvironment
  ? 3001
  : Number(process.env.PORT || 3001);

const host = isTestEnvironment
  ? '127.0.0.1'
  : '0.0.0.0';

async function startServer() {
  try {
    await database.connection.authenticate();
    if (demoMode) await verifyDemoTargets(database.connection);

    console.log('Conexao com PostgreSQL: OK');

    const server = app.listen(port, host, () => {
      console.log(`Servidor: http://${host}:${port}`);
      console.log(
        `Ambiente: ${process.env.NODE_ENV || 'development'}`,
      );
    });

    server.on('error', async (error) => {
      console.error('Falha no servidor:', error.code);
      await database.connection.close();
      process.exitCode = 1;
    });
  } catch (error) {
    console.error('Falha na inicializacao:', error.name);
    await database.connection.close();
    process.exitCode = 1;
  }
}

startServer();