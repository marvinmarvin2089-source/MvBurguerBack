export function createServerConfig({
  environment = process.env.NODE_ENV || 'development',
  port = process.env.PORT,
} = {}) {
  const allowedEnvironments = [
    'development',
    'test',
    'production',
  ];

  if (!allowedEnvironments.includes(environment)) {
    throw new Error('Ambiente de execucao invalido.');
  }

  const serverPort =
    environment === 'test'
      ? 3001
      : Number(port ?? 3001);

  if (
    !Number.isInteger(serverPort) ||
    serverPort < 1 ||
    serverPort > 65535
  ) {
    throw new Error('Porta do servidor invalida.');
  }

  return {
    environment,
    port: serverPort,
    host:
      environment === 'production'
        ? '0.0.0.0'
        : '127.0.0.1',
  };
}