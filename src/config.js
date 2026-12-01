import { fileURLToPath } from 'node:url';

const defaultDbPath = fileURLToPath(new URL('../data/ticketing.db', import.meta.url));

export const config = {
  port: parseInt(process.env.PORT, 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  dbPath: process.env.DB_PATH || defaultDbPath,
  tokenSecret: process.env.TOKEN_SECRET || 'dev-ticketing-secret-do-not-use-in-prod',
  tokenTtlSeconds: parseInt(process.env.TOKEN_TTL_SECONDS, 10) || 60 * 60 * 24 * 7,
};
