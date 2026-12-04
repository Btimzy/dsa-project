// Door check-in service for staff QR scanning.
// Verifies HMAC-signed QR tickets, event staff assignments, and atomic paid -> checked_in CAS.

import { DomainError } from '../domain/errors.js';
import { BOOKING_STATES, assertTransition } from '../domain/bookingStateMachine.js';
import { createSystemClock } from '../lib/clock.js';
import { verifyQrPayload } from '../lib/qrTicket.js';

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

export class CheckInService {
  #repo;
  #clock;
  #qrOptions;

  constructor(repo, { clock = createSystemClock(), qrOptions = {} } = {}) {
    if (!repo) {
      throw new TypeError('A repository instance is required by CheckInService');
    }
    this.#repo = repo;
    this.#clock = clock;
    this.#qrOptions = qrOptions;
  }

  async scanQrTicket(staffUserId, qrToken, { eventId = null } = {}) {
    const cleanStaffId = requireText(staffUserId, 'Staff User ID');
    const payload = verifyQrPayload(qrToken, this.#qrOptions);

    if (eventId && payload.eid !== eventId) {
      throw new DomainError('FORBIDDEN', 'This ticket is for a different event');
    }

    const assigned = await this.#repo.isStaffAssignedToEvent(payload.eid, cleanStaffId);
    if (!assigned) {
      throw new DomainError('FORBIDDEN', 'You are not assigned to check in tickets for this event');
    }

    const booking = await this.#repo.findBookingByReference(payload.ref);
    if (!booking || booking.eventId !== payload.eid || booking.tierId !== payload.tid) {
      throw new DomainError('INVALID_TICKET', 'Ticket does not match any valid booking record');
    }

    if (booking.status === BOOKING_STATES.CHECKED_IN) {
      throw new DomainError('ALREADY_CHECKED_IN', `Ticket ${booking.reference} has already been checked in`);
    }

    assertTransition(booking.status, BOOKING_STATES.CHECKED_IN);

    const nowIso = this.#clock.toIsoString();
    const updated = await this.#repo.compareAndSetBookingStatus(
      booking.id,
      [BOOKING_STATES.PAID],
      {
        status: BOOKING_STATES.CHECKED_IN,
        checkedInAt: nowIso,
        checkedInBy: cleanStaffId,
      }
    );

    if (!updated) {
      const latest = await this.#repo.findBookingByReference(booking.reference);
      if (latest?.status === BOOKING_STATES.CHECKED_IN) {
        throw new DomainError('ALREADY_CHECKED_IN', `Ticket ${booking.reference} has already been checked in`);
      }
      throw new DomainError('INVALID_TRANSITION', 'Ticket cannot be checked in');
    }

    const tier = await this.#repo.findTierById(updated.tierId);
    const event = await this.#repo.findEventById(updated.eventId);
    const attendee = typeof this.#repo.findUserById === 'function'
      ? await this.#repo.findUserById(updated.userId)
      : null;

    return {
      admitted: true,
      booking: updated,
      eventTitle: event ? event.title : null,
      tierName: tier ? tier.name : null,
      attendeeEmail: attendee ? attendee.email : null,
    };
  }
}

export function createCheckInService(repo, options = {}) {
  return new CheckInService(repo, options);
}
