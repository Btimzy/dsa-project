// API client module for Build 6 frontend.
// Interacts with mockData.js and returns Promises in the exact shape
// of the real REST API endpoints (docs/api-examples.md).
// Pages must never call fetch directly.

import { getMockState } from './mockData.js';

export class ApiError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.error = { code, message, ...details };
  }
}

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

function generateReference() {
  let ref = '';
  for (let i = 0; i < 8; i++) {
    const idx = Math.floor(Math.random() * ALPHABET.length);
    ref += ALPHABET[idx];
  }
  return ref;
}

function delay(ms = 30) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function listEvents(criteria = {}, sortBy = 'date') {
  await delay();
  const { events, tiers } = getMockState();

  const summaries = events
    .filter((event) => event.status === 'published')
    .map((event) => {
      const eventTiers = tiers.filter((t) => t.eventId === event.id);
      let minPriceCents = null;
      let totalCapacity = 0;
      let totalSold = 0;

      for (const tier of eventTiers) {
        if (minPriceCents === null || tier.priceCents < minPriceCents) {
          minPriceCents = tier.priceCents;
        }
        totalCapacity += tier.capacity;
        totalSold += tier.sold;
      }

      const seatsLeft = Math.max(0, totalCapacity - totalSold);

      return {
        id: event.id,
        organizerId: event.organizerId,
        title: event.title,
        city: event.city,
        venue: event.venue,
        startsAt: event.startsAt,
        status: event.status,
        tierCount: eventTiers.length,
        minPriceCents,
        seatsLeft,
        totalCapacity,
        totalSold,
      };
    });

  // Apply filters
  let filtered = summaries.filter((item) => {
    if (criteria.q && criteria.q.trim()) {
      const q = criteria.q.trim().toLowerCase();
      const inTitle = item.title.toLowerCase().includes(q);
      const inCity = item.city.toLowerCase().includes(q);
      const inVenue = item.venue.toLowerCase().includes(q);
      if (!inTitle && !inCity && !inVenue) {
        return false;
      }
    }

    if (criteria.city && criteria.city.trim()) {
      const targetCity = criteria.city.trim().toLowerCase();
      if (item.city.toLowerCase() !== targetCity) {
        return false;
      }
    }

    if (criteria.maxPriceCents !== undefined && criteria.maxPriceCents !== null && criteria.maxPriceCents !== '') {
      const maxPrice = Number(criteria.maxPriceCents);
      if (!Number.isNaN(maxPrice)) {
        if (item.minPriceCents === null || item.minPriceCents > maxPrice) {
          return false;
        }
      }
    }

    if (criteria.onlyAvailable) {
      if (item.seatsLeft <= 0) {
        return false;
      }
    }

    if (criteria.from) {
      const fromTime = new Date(criteria.from).getTime();
      const eventTime = new Date(item.startsAt).getTime();
      if (eventTime < fromTime) {
        return false;
      }
    }

    if (criteria.to) {
      const toTime = new Date(criteria.to).getTime();
      const eventTime = new Date(item.startsAt).getTime();
      if (eventTime > toTime) {
        return false;
      }
    }

    return true;
  });

  // Sort
  filtered.sort((a, b) => {
    if (sortBy === 'price') {
      const priceA = a.minPriceCents ?? 0;
      const priceB = b.minPriceCents ?? 0;
      return priceA - priceB;
    }
    if (sortBy === 'availability') {
      return b.seatsLeft - a.seatsLeft;
    }
    // Default: date ascending
    const timeA = new Date(a.startsAt).getTime();
    const timeB = new Date(b.startsAt).getTime();
    return timeA - timeB;
  });

  return filtered;
}

export async function getEvent(id) {
  await delay();
  if (!id) {
    throw new ApiError('VALIDATION', 'Event ID is required');
  }

  const { events, tiers } = getMockState();
  const event = events.find((e) => e.id === id);
  if (!event) {
    throw new ApiError('NOT_FOUND', `Event ${id} not found`);
  }

  const eventTiers = tiers
    .filter((t) => t.eventId === id)
    .map((tier) => ({
      ...tier,
      seatsLeft: Math.max(0, tier.capacity - tier.sold),
    }));

  return {
    ...event,
    tiers: eventTiers,
  };
}

export async function createBooking(tierId, quantity) {
  await delay();
  const parsedQty = Number(quantity);
  if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > 10) {
    throw new ApiError('VALIDATION', 'Quantity must be a whole number between 1 and 10');
  }

  const { events, tiers, bookings } = getMockState();
  const tier = tiers.find((t) => t.id === tierId);
  if (!tier) {
    throw new ApiError('NOT_FOUND', `Tier ${tierId} not found`);
  }

  const event = events.find((e) => e.id === tier.eventId);
  if (!event || event.status !== 'published') {
    throw new ApiError('INVALID_STATE', 'Cannot book tickets for an event that is not published');
  }

  const seatsLeft = tier.capacity - tier.sold;
  if (seatsLeft < parsedQty) {
    const message = seatsLeft <= 0 ? `${tier.name} is sold out` : `Only ${seatsLeft} ticket(s) left in ${tier.name}`;
    throw new ApiError('SOLD_OUT', message, { seatsLeft });
  }

  tier.sold += parsedQty;

  let reference;
  do {
    reference = generateReference();
  } while (bookings.some((b) => b.reference === reference));

  const booking = {
    id: `bkg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    reference,
    userId: 'attendee_current',
    tierId: tier.id,
    tierName: tier.name,
    eventId: tier.eventId,
    eventTitle: event.title,
    eventCity: event.city,
    eventVenue: event.venue,
    eventStartsAt: event.startsAt,
    quantity: parsedQty,
    amountCents: tier.priceCents * parsedQty,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  bookings.push(booking);
  return booking;
}

export async function pay(reference, paymentDetails = {}) {
  await delay();
  if (!reference) {
    throw new ApiError('VALIDATION', 'Booking reference is required');
  }

  const { bookings } = getMockState();
  const booking = bookings.find((b) => b.reference === reference);
  if (!booking) {
    throw new ApiError('NOT_FOUND', `Booking ${reference} not found`);
  }

  if (booking.status === 'paid') {
    throw new ApiError('INVALID_TRANSITION', 'Booking is already paid');
  }

  if (booking.status === 'cancelled') {
    throw new ApiError('INVALID_TRANSITION', 'Cannot pay for a cancelled booking');
  }

  if (paymentDetails?.shouldDecline) {
    const reason = paymentDetails.declineReason || 'Card declined by issuing bank';
    throw new ApiError('PAYMENT_DECLINED', reason);
  }

  booking.status = 'paid';
  booking.paidAt = new Date().toISOString();
  booking.transactionId = `txn_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  return {
    booking: { ...booking },
    payment: {
      success: true,
      transactionId: booking.transactionId,
      amountCents: booking.amountCents,
      currency: 'kobo',
      chargedAt: booking.paidAt,
    },
  };
}

export async function getBooking(reference) {
  await delay();
  const { bookings } = getMockState();
  const booking = bookings.find((b) => b.reference === reference);
  if (!booking) {
    throw new ApiError('NOT_FOUND', `Booking ${reference} not found`);
  }
  return { ...booking };
}

export async function cancelBooking(reference) {
  await delay();
  const { tiers, bookings } = getMockState();
  const booking = bookings.find((b) => b.reference === reference);
  if (!booking) {
    throw new ApiError('NOT_FOUND', `Booking ${reference} not found`);
  }

  if (booking.status === 'paid') {
    throw new ApiError('INVALID_STATE', 'Only unpaid bookings can be cancelled in this build');
  }

  if (booking.status === 'cancelled') {
    return booking;
  }

  const tier = tiers.find((t) => t.id === booking.tierId);
  if (tier) {
    tier.sold = Math.max(0, tier.sold - booking.quantity);
  }

  booking.status = 'cancelled';
  booking.cancelledAt = new Date().toISOString();
  return { ...booking };
}
