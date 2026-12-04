// Booking domain service handling ticket booking, payments, policy refunds, and hold expiry.
// Enforces atomic compare-and-set status transitions so seats are released at most once.

import { config } from '../config.js';
import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { BOOKING_STATES, assertTransition } from '../domain/bookingStateMachine.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { createSystemClock } from '../lib/clock.js';
import { createQrPayload } from '../lib/qrTicket.js';
import { createSeatService } from './seatService.js';

export const MAX_TICKETS_PER_BOOKING = 10;

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

export class BookingService {
  #repo;
  #paymentGateway;
  #clock;
  #seatService;
  #holdTtlMs;

  constructor(
    repo,
    paymentGateway,
    {
      clock = createSystemClock(),
      seatService = createSeatService(repo),
      holdTtlMs = config.bookingHoldMs,
    } = {}
  ) {
    if (!repo) {
      throw new TypeError('A repository instance is required by BookingService');
    }
    if (!paymentGateway) {
      throw new TypeError('A payment gateway instance is required by BookingService');
    }
    this.#repo = repo;
    this.#paymentGateway = paymentGateway;
    this.#clock = clock;
    this.#seatService = seatService;
    this.#holdTtlMs = holdTtlMs;
  }

  async bookTickets(userId, input = {}) {
    const cleanUserId = requireText(userId, 'User ID');
    const { tierId, quantity } = input || {};
    const cleanTierId = requireText(tierId, 'Tier ID');

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
      throw new DomainError('VALIDATION', `quantity must be between 1 and ${MAX_TICKETS_PER_BOOKING}`);
    }

    const tier = await this.#repo.findTierById(cleanTierId);
    if (!tier) {
      throw new DomainError('NOT_FOUND', `Tier ${cleanTierId} not found`);
    }

    const event = await this.#repo.findEventById(tier.eventId);
    if (!event || event.status !== 'published') {
      throw new DomainError('INVALID_STATE', 'Cannot book tickets for an event that is not published');
    }

    const seatsLeft = tier.capacity - tier.sold;
    if (seatsLeft < quantity) {
      const message = seatsLeft === 0
        ? `${tier.name} is sold out`
        : `Only ${seatsLeft} ticket(s) left in ${tier.name}`;
      throw new DomainError('SOLD_OUT', message, { seatsLeft });
    }

    const amountCents = tier.priceCents * quantity;
    if (!Number.isSafeInteger(amountCents)) {
      throw new DomainError('VALIDATION', 'Booking amount exceeds supported whole-cent range');
    }

    const wonSeat = await this.#seatService.reserve(tier.id, quantity);
    if (!wonSeat) {
      throw new DomainError('SOLD_OUT', `${tier.name} is sold out`, { seatsLeft: 0 });
    }

    let reference;
    do {
      reference = newReference();
    } while (await this.#repo.findBookingByReference(reference));

    const nowMs = this.#clock.nowMs();
    const booking = {
      id: newId(),
      reference,
      userId: cleanUserId,
      tierId: tier.id,
      eventId: tier.eventId,
      quantity,
      amountCents,
      status: BOOKING_STATES.PENDING,
      expiresAt: new Date(nowMs + this.#holdTtlMs).toISOString(),
      createdAt: new Date(nowMs).toISOString(),
    };

    return this.#repo.createBooking(booking);
  }

  async payBooking(userId, reference, paymentDetails = {}) {
    const cleanUserId = requireText(userId, 'User ID');
    const cleanReference = requireText(reference, 'Booking reference');

    const booking = await this.#repo.findBookingByReference(cleanReference);
    if (!booking) {
      throw new DomainError('NOT_FOUND', `Booking ${cleanReference} not found`);
    }

    if (booking.userId !== cleanUserId) {
      throw new DomainError('FORBIDDEN', 'You are not authorized to pay for this booking');
    }

    if (booking.status === BOOKING_STATES.CANCELLED && booking.expiredAt) {
      throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
    }

    if (
      booking.status === BOOKING_STATES.PENDING &&
      booking.expiresAt &&
      new Date(booking.expiresAt).getTime() <= this.#clock.nowMs()
    ) {
      const nowIso = this.#clock.toIsoString();
      const expired = await this.#repo.compareAndSetBookingStatus(
        booking.id,
        [BOOKING_STATES.PENDING],
        {
          status: BOOKING_STATES.CANCELLED,
          cancelledAt: nowIso,
          expiredAt: nowIso,
        }
      );
      if (expired) {
        await this.#seatService.release(booking.tierId, booking.quantity);
      }
      throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
    }

    assertTransition(booking.status, BOOKING_STATES.PAID);

    const chargeResult = await this.#paymentGateway.charge({
      amountCents: booking.amountCents,
      currency: 'kobo',
      shouldDecline: Boolean(paymentDetails?.shouldDecline),
      declineReason: paymentDetails?.declineReason || 'Card declined',
    });

    if (!chargeResult.success || chargeResult.declined) {
      throw new DomainError('PAYMENT_DECLINED', chargeResult.reason || 'Payment was declined by payment gateway');
    }

    const updatedBooking = await this.#repo.compareAndSetBookingStatus(
      booking.id,
      [BOOKING_STATES.PENDING],
      {
        status: BOOKING_STATES.PAID,
        paidAt: chargeResult.chargedAt || this.#clock.toIsoString(),
        transactionId: chargeResult.transactionId,
      }
    );

    if (!updatedBooking) {
      throw new DomainError('INVALID_TRANSITION', 'Booking is no longer pending');
    }

    return {
      booking: {
        ...updatedBooking,
        qrPayload: createQrPayload(updatedBooking),
      },
      payment: chargeResult,
    };
  }

  async previewCancellation(userId, reference) {
    const cleanUserId = requireText(userId, 'User ID');
    const cleanReference = requireText(reference, 'Booking reference');

    const booking = await this.#repo.findBookingByReference(cleanReference);
    if (!booking) {
      throw new DomainError('NOT_FOUND', `Booking ${cleanReference} not found`);
    }

    if (booking.userId !== cleanUserId) {
      throw new DomainError('FORBIDDEN', 'You are not authorized to cancel this booking');
    }

    if (booking.status === BOOKING_STATES.PENDING) {
      return {
        reference: booking.reference,
        status: booking.status,
        amountCents: booking.amountCents,
        refundPercent: 0,
        refundCents: 0,
        targetState: BOOKING_STATES.CANCELLED,
      };
    }

    assertTransition(booking.status, BOOKING_STATES.CANCELLED);

    const event = await this.#repo.findEventById(booking.eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${booking.eventId} not found`);
    }

    const policy = calculateRefund({
      amountCents: booking.amountCents,
      startsAt: event.startsAt,
      now: this.#clock.now(),
    });

    return {
      reference: booking.reference,
      status: booking.status,
      amountCents: booking.amountCents,
      ...policy,
    };
  }

  async cancelBooking(userId, reference) {
    const cleanUserId = requireText(userId, 'User ID');
    const cleanReference = requireText(reference, 'Booking reference');

    const booking = await this.#repo.findBookingByReference(cleanReference);
    if (!booking) {
      throw new DomainError('NOT_FOUND', `Booking ${cleanReference} not found`);
    }

    if (booking.userId !== cleanUserId) {
      throw new DomainError('FORBIDDEN', 'You are not authorized to cancel this booking');
    }

    if (booking.status === BOOKING_STATES.PENDING) {
      assertTransition(booking.status, BOOKING_STATES.CANCELLED);
      const updated = await this.#repo.compareAndSetBookingStatus(
        booking.id,
        [BOOKING_STATES.PENDING],
        {
          status: BOOKING_STATES.CANCELLED,
          cancelledAt: this.#clock.toIsoString(),
          refundCents: 0,
        }
      );

      if (!updated) {
        throw new DomainError('INVALID_TRANSITION', 'Booking could not be cancelled');
      }

      await this.#seatService.release(booking.tierId, booking.quantity);
      return { ...updated, refundPercent: 0, refundCents: 0 };
    }

    if (booking.status === BOOKING_STATES.PAID) {
      const event = await this.#repo.findEventById(booking.eventId);
      if (!event) {
        throw new DomainError('NOT_FOUND', `Event ${booking.eventId} not found`);
      }

      const { refundPercent, refundCents, targetState } = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: this.#clock.now(),
      });

      assertTransition(booking.status, targetState);

      const nowIso = this.#clock.toIsoString();
      let refundResult = null;

      // Compare-and-set guarantees seats and refunds are executed at most once even under concurrency
      const transitioned = await this.#repo.compareAndSetBookingStatus(
        booking.id,
        [BOOKING_STATES.PAID],
        {
          status: targetState,
          cancelledAt: nowIso,
          refundCents,
        }
      );

      if (!transitioned) {
        throw new DomainError('INVALID_TRANSITION', 'Booking has already been cancelled or refunded');
      }

      let finalBooking = transitioned;
      if (refundCents > 0) {
        refundResult = await this.#paymentGateway.refund({
          transactionId: booking.transactionId,
          amountCents: refundCents,
          currency: 'kobo',
        });
        finalBooking = await this.#repo.updateBooking(booking.id, {
          refundId: refundResult.refundId,
          refundedAt: refundResult.refundedAt || nowIso,
        });
      }

      await this.#seatService.release(booking.tierId, booking.quantity);

      return {
        ...finalBooking,
        refundPercent,
        refundCents,
        refund: refundResult,
      };
    }

    // Already cancelled, refunded, or checked_in
    assertTransition(booking.status, BOOKING_STATES.CANCELLED);
    return booking;
  }

  async expirePendingBookings() {
    const nowIso = this.#clock.toIsoString();
    const expiredBookings = await this.#repo.listExpiredPendingBookings(nowIso);
    let expiredCount = 0;

    for (const booking of expiredBookings) {
      const transitioned = await this.#repo.compareAndSetBookingStatus(
        booking.id,
        [BOOKING_STATES.PENDING],
        {
          status: BOOKING_STATES.CANCELLED,
          cancelledAt: nowIso,
          expiredAt: nowIso,
        }
      );

      if (transitioned) {
        expiredCount += 1;
        await this.#seatService.release(booking.tierId, booking.quantity);
      }
    }

    return expiredCount;
  }

  async #enrichBooking(booking) {
    const event = await this.#repo.findEventById(booking.eventId);
    const tier = await this.#repo.findTierById(booking.tierId);
    const qrPayload = (booking.status === BOOKING_STATES.PAID || booking.status === BOOKING_STATES.CHECKED_IN)
      ? createQrPayload(booking)
      : null;

    return {
      ...booking,
      tierName: tier ? tier.name : null,
      eventTitle: event ? event.title : null,
      eventCity: event ? event.city : null,
      eventVenue: event ? event.venue : null,
      eventStartsAt: event ? event.startsAt : null,
      qrPayload,
    };
  }

  async getBookingByReference(userId, reference) {
    const cleanUserId = requireText(userId, 'User ID');
    const cleanReference = requireText(reference, 'Booking reference');

    const booking = await this.#repo.findBookingByReference(cleanReference);
    if (!booking) {
      throw new DomainError('NOT_FOUND', `Booking ${cleanReference} not found`);
    }

    if (booking.userId !== cleanUserId) {
      throw new DomainError('FORBIDDEN', 'You are not authorized to view this booking');
    }

    return this.#enrichBooking(booking);
  }

  async listUserBookings(userId) {
    const cleanUserId = requireText(userId, 'User ID');
    const bookings = await this.#repo.listBookingsByUser(cleanUserId);
    const enriched = [];
    for (const booking of bookings) {
      enriched.push(await this.#enrichBooking(booking));
    }
    return enriched;
  }
}

export function createBookingService(repo, paymentGateway, options = {}) {
  return new BookingService(repo, paymentGateway, options);
}
