import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './http/app.js';
import { createRouter } from './http/router.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerRoutes } from './http/routes.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSystemClock } from './lib/clock.js';
import { createAuthService } from './services/authService.js';
import { createEventService } from './services/eventService.js';
import { createSeatService } from './services/seatService.js';
import { createBookingService } from './services/bookingService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { createCheckInService } from './services/checkInService.js';
import { startMaintenanceJob } from './jobs/maintenance.js';
import { config } from './config.js';

export function buildServer(options = {}) {
  const router = createRouter();
  const repo = options.repo || createSqliteRepository();
  const paymentGateway = options.paymentGateway || createMockPaymentGateway();
  const clock = options.clock || createSystemClock();

  const authService = createAuthService(repo, options.tokenOptions);
  const eventService = createEventService(repo);
  const seatService = createSeatService(repo);
  const waitlistService = createWaitlistService(repo, {
    seatService,
    clock,
    offerTtlMs: options.waitlistOfferMs ?? config.waitlistOfferMs,
    holdTtlMs: options.bookingHoldMs ?? config.bookingHoldMs,
  });
  const bookingService = createBookingService(repo, paymentGateway, {
    clock,
    seatService,
    holdTtlMs: options.bookingHoldMs ?? config.bookingHoldMs,
  });
  const checkInService = createCheckInService(repo, {
    clock,
    qrOptions: options.qrOptions,
  });

  registerAuthRoutes(router, { authService });
  registerRoutes(router, {
    authService,
    eventService,
    bookingService,
    waitlistService,
    checkInService,
  });

  const app = createApp({ router, ...options });
  app.repo = repo;
  app.paymentGateway = paymentGateway;
  app.clock = clock;
  app.authService = authService;
  app.eventService = eventService;
  app.seatService = seatService;
  app.bookingService = bookingService;
  app.waitlistService = waitlistService;
  app.checkInService = checkInService;

  if (options.enableMaintenanceJob) {
    const job = startMaintenanceJob({
      bookingService,
      waitlistService,
      intervalMs: options.maintenanceIntervalMs ?? config.maintenanceIntervalMs,
    });
    app.maintenanceJob = job;
    app.on('close', () => job.stop());
  }

  return app;
}

// Only start the HTTP listener when executed directly from CLI (e.g. `npm start` or `node src/server.js`)
const currentFilePath = fileURLToPath(import.meta.url).toLowerCase();
const isMain = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === currentFilePath;

if (isMain) {
  const server = buildServer({ enableMaintenanceJob: true });
  server.listen(config.port, () => {
    console.log(`Server listening on http://localhost:${config.port}`);
  });
}
