// Controllable clock abstraction for time-sensitive domain logic and deterministic tests.

export function createSystemClock() {
  return {
    now() {
      return new Date();
    },
    nowMs() {
      return Date.now();
    },
    toIsoString() {
      return new Date().toISOString();
    },
  };
}

export function createFixedClock(initialTime = Date.now()) {
  let currentMs = initialTime instanceof Date
    ? initialTime.getTime()
    : typeof initialTime === 'string'
      ? new Date(initialTime).getTime()
      : Number(initialTime);

  if (!Number.isFinite(currentMs)) {
    throw new TypeError('initialTime must be a valid Date, ISO string, or timestamp');
  }

  return {
    now() {
      return new Date(currentMs);
    },
    nowMs() {
      return currentMs;
    },
    toIsoString() {
      return new Date(currentMs).toISOString();
    },
    set(nextTime) {
      const parsed = nextTime instanceof Date
        ? nextTime.getTime()
        : typeof nextTime === 'string'
          ? new Date(nextTime).getTime()
          : Number(nextTime);
      if (!Number.isFinite(parsed)) {
        throw new TypeError('nextTime must be a valid Date, ISO string, or timestamp');
      }
      currentMs = parsed;
      return this.now();
    },
    advance(ms) {
      if (!Number.isFinite(ms)) {
        throw new TypeError('advance(ms) requires a finite number of milliseconds');
      }
      currentMs += ms;
      return this.now();
    },
  };
}
