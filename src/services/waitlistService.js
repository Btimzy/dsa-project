// Waitlist service managing FIFO queue enrollment, time-limited seat offers,
// offer expiration rollover, and acceptance into pending bookings.

import { config } from '../config.js';
import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { createSystemClock } from '../lib/clock.js';
import { createSeatService } from './seatService.js';

export const MAX_WAITLIST_QUANTITY = 10;

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

export class WaitlistService {
  #repo;
  #seatService;
  #clock;
  #offerTtlMs;
  #holdTtlMs;

  constructor(
    repo,
    {
      seatService = createSeatService(repo),
      clock = createSystemClock(),
      offerTtlMs = config.waitlistOfferMs,
      holdTtlMs = config.bookingHoldMs,
    } = {}
  ) {
    if (!repo) {
      throw new TypeError('A repository instance is required by WaitlistService');
    }
    this.#repo = repo;
    this.#seatService = seatService;
    this.#clock = clock;
    this.#offerTtlMs = offerTtlMs;
    this.#holdTtlMs = holdTtlMs;

    this.#seatService.onSeatsFreed(async (tierId) => {
      await this.offerNextForTier(tierId);
    });
  }

  async joinWaitlist(userId, input = {}) {
    const cleanUserId = requireText(userId, 'User ID');
    const { tierId, quantity = 1 } = input || {};
    const cleanTierId = requireText(tierId, 'Tier ID');
    const parsedQty = Number(quantity);

    if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > MAX_WAITLIST_QUANTITY) {
      throw new DomainError(
        'VALIDATION',
        `quantity must be between 1 and ${MAX_WAITLIST_QUANTITY}`
      );
    }

    const tier = await this.#repo.findTierById(cleanTierId);
    if (!tier) {
      throw new DomainError('NOT_FOUND', `Tier ${cleanTierId} not found`);
    }

    const event = await this.#repo.findEventById(tier.eventId);
    if (!event || event.status !== 'published') {
      throw new DomainError('INVALID_STATE', 'Cannot join waitlist for an unpublished event');
    }

    if (parsedQty > tier.capacity) {
      throw new DomainError('VALIDATION', `Requested quantity exceeds tier capacity (${tier.capacity})`);
    }

    const seatsLeft = tier.capacity - tier.sold;
    if (seatsLeft >= parsedQty) {
      throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
    }

    const existing = await this.#repo.findActiveWaitlistEntry(cleanTierId, cleanUserId);
    if (existing) {
      throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
    }

    const entry = await this.#repo.createWaitlistEntry({
      id: newId(),
      tierId: tier.id,
      eventId: tier.eventId,
      userId: cleanUserId,
      quantity: parsedQty,
      status: 'waiting',
      createdAt: this.#clock.toIsoString(),
    });

    const waitingQueue = await this.#repo.listWaitlistByTier(tier.id, 'waiting');
    const idx = waitingQueue.findIndex((item) => item.id === entry.id);
    const position = idx >= 0 ? idx + 1 : waitingQueue.length;

    return {
      ...entry,
      position,
    };
  }

  async offerNextForTier(tierId) {
    const offeredEntries = [];

    while (true) {
      const waiting = await this.#repo.listWaitlistByTier(tierId, 'waiting');
      if (waiting.length === 0) {
        break;
      }

      const candidate = waiting[0];
      const reserved = await this.#seatService.reserve(tierId, candidate.quantity);
      if (!reserved) {
        // Strict FIFO head-of-line: stop until enough seats are freed for candidate
        break;
      }

      const nowMs = this.#clock.nowMs();
      const offeredAt = new Date(nowMs).toISOString();
      const offerExpiresAt = new Date(nowMs + this.#offerTtlMs).toISOString();

      const updated = await this.#repo.compareAndSetWaitlistStatus(
        candidate.id,
        ['waiting'],
        {
          status: 'offered',
          offeredAt,
          offerExpiresAt,
        }
      );

      if (!updated) {
        // Entry changed state concurrently; roll back the seat reservation cleanly
        await this.#seatService.release(tierId, candidate.quantity, { notifyWaitlist: false });
        continue;
      }

      offeredEntries.push(updated);
    }

    return offeredEntries;
  }

  async expireOffers() {
    const nowIso = this.#clock.toIsoString();
    const expiredOffers = await this.#repo.listExpiredWaitlistOffers(nowIso);
    let expiredCount = 0;

    for (const offer of expiredOffers) {
      const updated = await this.#repo.compareAndSetWaitlistStatus(
        offer.id,
        ['offered'],
        { status: 'expired' }
      );
      if (updated) {
        expiredCount += 1;
        await this.#seatService.release(offer.tierId, offer.quantity);
      }
    }

    return expiredCount;
  }

  async acceptOffer(userId, entryId) {
    const cleanUserId = requireText(userId, 'User ID');
    const cleanEntryId = requireText(entryId, 'Waitlist entry ID');

    const entry = await this.#repo.findWaitlistEntryById(cleanEntryId);
    if (!entry) {
      throw new DomainError('NOT_FOUND', `Waitlist entry ${cleanEntryId} not found`);
    }

    if (entry.userId !== cleanUserId) {
      throw new DomainError('FORBIDDEN', 'You cannot accept another user\'s waitlist offer');
    }

    if (entry.status === 'expired') {
      throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
    }

    if (entry.status !== 'offered') {
      throw new DomainError('INVALID_STATE', 'This waitlist entry does not have an active offer');
    }

    if (entry.offerExpiresAt && new Date(entry.offerExpiresAt).getTime() <= this.#clock.nowMs()) {
      const expired = await this.#repo.compareAndSetWaitlistStatus(
        entry.id,
        ['offered'],
        { status: 'expired' }
      );
      if (expired) {
        await this.#seatService.release(entry.tierId, entry.quantity);
      }
      throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
    }

    const tier = await this.#repo.findTierById(entry.tierId);
    if (!tier) {
      throw new DomainError('NOT_FOUND', `Tier ${entry.tierId} not found`);
    }

    const nowMs = this.#clock.nowMs();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + this.#holdTtlMs).toISOString();

    let reference;
    do {
      reference = newReference();
    } while (await this.#repo.findBookingByReference(reference));

    const bookingId = newId();
    const accepted = await this.#repo.compareAndSetWaitlistStatus(
      entry.id,
      ['offered'],
      { status: 'accepted', bookingId }
    );

    if (!accepted) {
      const latest = await this.#repo.findWaitlistEntryById(entry.id);
      if (latest?.status === 'expired') {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }
      throw new DomainError('INVALID_STATE', 'Waitlist offer is no longer available');
    }

    // Seats were already reserved when the offer was created; do not reserve a second time
    const booking = await this.#repo.createBooking({
      id: bookingId,
      reference,
      userId: cleanUserId,
      tierId: tier.id,
      eventId: tier.eventId,
      quantity: entry.quantity,
      amountCents: tier.priceCents * entry.quantity,
      status: 'pending',
      expiresAt,
      createdAt,
    });

    return {
      entry: accepted,
      booking,
    };
  }

  async cancelEntry(userId, entryId) {
    const cleanUserId = requireText(userId, 'User ID');
    const cleanEntryId = requireText(entryId, 'Waitlist entry ID');

    const entry = await this.#repo.findWaitlistEntryById(cleanEntryId);
    if (!entry) {
      throw new DomainError('NOT_FOUND', `Waitlist entry ${cleanEntryId} not found`);
    }

    if (entry.userId !== cleanUserId) {
      throw new DomainError('FORBIDDEN', 'You cannot modify another user\'s waitlist entry');
    }

    if (entry.status !== 'waiting' && entry.status !== 'offered') {
      throw new DomainError('INVALID_STATE', `Waitlist entry is already ${entry.status}`);
    }

    const cancelled = await this.#repo.compareAndSetWaitlistStatus(
      entry.id,
      ['waiting', 'offered'],
      { status: 'cancelled' }
    );

    if (!cancelled) {
      throw new DomainError('INVALID_STATE', 'Waitlist entry could not be cancelled');
    }

    // If an active offer was declined/cancelled, release its held seats to pass to the next waiter
    if (entry.status === 'offered') {
      await this.#seatService.release(entry.tierId, entry.quantity);
    }

    return cancelled;
  }

  async listUserWaitlist(userId) {
    const cleanUserId = requireText(userId, 'User ID');
    const entries = await this.#repo.listWaitlistByUser(cleanUserId);
    const enriched = [];

    for (const entry of entries) {
      const event = await this.#repo.findEventById(entry.eventId);
      const tier = await this.#repo.findTierById(entry.tierId);
      let position = null;
      if (entry.status === 'waiting') {
        const queue = await this.#repo.listWaitlistByTier(entry.tierId, 'waiting');
        const idx = queue.findIndex((item) => item.id === entry.id);
        position = idx >= 0 ? idx + 1 : null;
      }

      let bookingReference = null;
      if (entry.bookingId) {
        const booking = await this.#repo.findBookingById(entry.bookingId);
        bookingReference = booking ? booking.reference : null;
      }

      enriched.push({
        ...entry,
        position,
        bookingReference,
        tierName: tier ? tier.name : null,
        tierPriceCents: tier ? tier.priceCents : null,
        eventTitle: event ? event.title : null,
        eventCity: event ? event.city : null,
        eventVenue: event ? event.venue : null,
        eventStartsAt: event ? event.startsAt : null,
      });
    }

    return enriched;
  }
}

export function createWaitlistService(repo, options = {}) {
  return new WaitlistService(repo, options);
}
