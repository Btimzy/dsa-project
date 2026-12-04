import { fileURLToPath } from 'node:url';

const defaultDbPath = fileURLToPath(new URL('../data/ticketing.db', import.meta.url));

export const config = {
  port: parseInt(process.env.PORT, 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  dbPath: process.env.DB_PATH || defaultDbPath,
  tokenSecret: process.env.TOKEN_SECRET || 'dev-ticketing-secret-do-not-use-in-prod',
  qrSecret: process.env.QR_SECRET || process.env.TOKEN_SECRET || 'dev-tixora-qr-secret-change-in-prod',
  tokenTtlSeconds: parseInt(process.env.TOKEN_TTL_SECONDS, 10) || 60 * 60 * 24 * 7,
  bookingHoldMs: parseInt(process.env.BOOKING_HOLD_MS, 10) || 10 * 60 * 1000,
  waitlistOfferMs: parseInt(process.env.WAITLIST_OFFER_MS, 10) || 15 * 60 * 1000,
  maintenanceIntervalMs: parseInt(process.env.MAINTENANCE_INTERVAL_MS, 10) || 30 * 1000,
  maxBodyBytes: parseInt(process.env.MAX_BODY_BYTES, 10) || 1024 * 1024,
};
