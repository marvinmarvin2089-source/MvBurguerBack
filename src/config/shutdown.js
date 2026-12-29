export function createShutdown({
  server,
  database,
  logger = console,
  timeoutMs = 10000,
  exit = (code) => process.exit(code),
}) {
  let shutdownPromise;
  let finished = false;

  function finish(code) {
    if (finished) {
      return;
    }

    finished = true;
    exit(code);
  }

  async function performShutdown(signal) {
    let timeout;

    try {
      logger.info(`[Shutdown] Sinal recebido: ${signal}`);

      timeout = setTimeout(() => {
        logger.error(
          '[Shutdown] Tempo limite de encerramento atingido.',
        );

        finish(1);
      }, timeoutMs);

      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });

      if (finished) {
        return;
      }

      logger.info('[Shutdown] Servidor HTTP encerrado.');

      await database.close();

      if (finished) {
        return;
      }

      logger.info('[Shutdown] PostgreSQL desconectado.');
      logger.info('[Shutdown] Encerramento concluído.');

      finish(0);
    } catch (error) {
      if (finished) {
        return;
      }

      logger.error('[Shutdown] Falha no encerramento.', {
        name: error?.name || 'Error',
      });

      finish(1);
    } finally {
      clearTimeout(timeout);
    }
  }

  return function shutdown(signal = 'manual') {
    if (!shutdownPromise) {
      shutdownPromise = Promise.resolve().then(() =>
        performShutdown(signal),
      );
    }

    return shutdownPromise;
  };
}