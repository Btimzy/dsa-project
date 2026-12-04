// Pure refund policy calculation based on time remaining until event start.
// Boundaries:
// - >= 7 days before start: 100% refund
// - >= 2 days and < 7 days before start: 50% refund
// - > 0 and < 2 days before start: 0% refund
// - <= 0 (already started): throws EVENT_STARTED
// Always uses Math.floor on integer cents.

import { DomainError } from './errors.js';

export const MS_PER_HOUR = 60 * 60 * 1000;
export const MS_PER_DAY = 24 * MS_PER_HOUR;
export const FULL_REFUND_WINDOW_MS = 7 * MS_PER_DAY;
export const PARTIAL_REFUND_WINDOW_MS = 2 * MS_PER_DAY;

function toTimestampMs(value, fieldName) {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (!Number.isFinite(ms)) {
      throw new DomainError('VALIDATION', `${fieldName} must be a valid date`);
    }
    return ms;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const ms = new Date(value).getTime();
    if (!Number.isFinite(ms)) {
      throw new DomainError('VALIDATION', `${fieldName} must be a valid date`);
    }
    return ms;
  }
  throw new DomainError('VALIDATION', `${fieldName} must be a valid date`);
}

export function calculateRefund({ amountCents, startsAt, now = new Date() }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a non-negative whole number');
  }

  const startsAtMs = toTimestampMs(startsAt, 'startsAt');
  const nowMs = toTimestampMs(now, 'now');
  const timeRemainingMs = startsAtMs - nowMs;

  if (timeRemainingMs <= 0) {
    throw new DomainError('EVENT_STARTED', 'Cannot cancel a booking after the event has started');
  }

  let refundPercent = 0;
  if (timeRemainingMs >= FULL_REFUND_WINDOW_MS) {
    refundPercent = 100;
  } else if (timeRemainingMs >= PARTIAL_REFUND_WINDOW_MS) {
    refundPercent = 50;
  }

  const refundCents = Math.floor((amountCents * refundPercent) / 100);
  const targetState = refundCents > 0 ? 'refunded' : 'cancelled';

  return {
    refundPercent,
    refundCents,
    targetState,
  };
}
