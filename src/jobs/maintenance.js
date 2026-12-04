// Maintenance job that expires stale pending booking holds and stale waitlist offers,
// releasing seats and rolling offers forward in FIFO order.

export async function runMaintenance({ bookingService, waitlistService }) {
  const expiredBookingsCount = bookingService
    ? await bookingService.expirePendingBookings()
    : 0;
  const expiredOffersCount = waitlistService
    ? await waitlistService.expireOffers()
    : 0;

  return {
    expiredBookingsCount,
    expiredOffersCount,
  };
}

export function startMaintenanceJob({
  bookingService,
  waitlistService,
  intervalMs = 30_000,
} = {}) {
  let running = false;

  const runNow = async () => {
    if (running) return { expiredBookingsCount: 0, expiredOffersCount: 0 };
    running = true;
    try {
      return await runMaintenance({ bookingService, waitlistService });
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    runNow().catch(() => {
      // Keep periodic interval resilient to transient errors
    });
  }, intervalMs);

  // Never keep Node process alive solely for background sweep timer
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return {
    runNow,
    stop() {
      clearInterval(timer);
    },
  };
}
