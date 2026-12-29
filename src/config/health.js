export function createHealthHandler({ database, timeoutMs = 3000 }) {
  let pendingCheck;

  function checkDatabase() {
    if (!pendingCheck) {
      pendingCheck = Promise.resolve()
        .then(() => database.authenticate())
        .finally(() => {
          pendingCheck = undefined;
        });
    }

    return pendingCheck;
  }

  return async function healthHandler(request, response) {
    void request;

    let timeout;

    response.set("Cache-Control", "no-store");

    try {
      await Promise.race([
        checkDatabase(),

        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            reject(new Error("Health check timeout."));
          }, timeoutMs);
        }),
      ]);

      return response.status(200).json({
        status: "ok",
        database: "connected",
      });
    } catch {
      return response.status(503).json({
        status: "unavailable",
        database: "unavailable",
      });
    } finally {
      clearTimeout(timeout);
    }
  };
}
