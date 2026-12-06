// Event domain service managing event lifecycle, tier assignments, publishing, and search.
// Reuses domain search and sorting logic directly without duplication.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { filterEvents, sortEvents } from '../domain/eventSearch.js';

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

function requireWholeNumber(value, field, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new DomainError('VALIDATION', `${field} must be a whole number of at least ${min}`);
  }
  return value;
}

function optionalDateIso(value, field) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (
    !(
      typeof value === 'string' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      value instanceof Date
    )
  ) {
    throw new DomainError('VALIDATION', `${field} must be a valid date`);
  }
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new DomainError('VALIDATION', `${field} must be a valid date`);
  }
  return date.toISOString();
}

function optionalText(value, field) {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new DomainError('VALIDATION', `${field} must be a string`);
  }
  return value.trim();
}

function optionalImageUrl(value) {
  const clean = optionalText(value, 'imageUrl');
  if (!clean) return '';
  if (/^(javascript|data|vbscript):/i.test(clean)) {
    throw new DomainError('VALIDATION', 'imageUrl uses an unsupported URL scheme');
  }
  return clean;
}

export class EventService {
  #repo;

  constructor(repo) {
    if (!repo) {
      throw new TypeError('A repository instance is required by EventService');
    }
    this.#repo = repo;
  }

  async createEvent(organizerId, input = {}) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const {
      title,
      city,
      venue = '',
      category = '',
      description = '',
      imageUrl = '',
      startsAt,
      endsAt = null,
    } = input || {};
    const cleanTitle = requireText(title, 'Title');
    const cleanCity = requireText(city, 'City');
    const cleanVenue = optionalText(venue, 'Venue');
    const cleanCategory = optionalText(category, 'Category');
    const cleanDescription = optionalText(description, 'Description');
    const cleanImageUrl = optionalImageUrl(imageUrl);

    if (
      !(
        typeof startsAt === 'string' ||
        (typeof startsAt === 'number' && Number.isFinite(startsAt)) ||
        startsAt instanceof Date
      )
    ) {
      throw new DomainError('VALIDATION', 'startsAt must be a valid date');
    }

    const date = startsAt instanceof Date ? new Date(startsAt.getTime()) : new Date(startsAt);
    if (Number.isNaN(date.getTime())) {
      throw new DomainError('VALIDATION', 'startsAt must be a valid date');
    }

    const cleanEndsAt = optionalDateIso(endsAt, 'endsAt');
    if (cleanEndsAt && new Date(cleanEndsAt).getTime() < date.getTime()) {
      throw new DomainError('VALIDATION', 'endsAt cannot be earlier than startsAt');
    }

    const event = {
      id: newId(),
      organizerId: cleanOrganizerId,
      title: cleanTitle,
      city: cleanCity,
      venue: cleanVenue,
      category: cleanCategory,
      description: cleanDescription,
      imageUrl: cleanImageUrl,
      startsAt: date.toISOString(),
      endsAt: cleanEndsAt,
      status: 'draft',
      tierIds: [],
      createdAt: new Date().toISOString(),
    };

    return this.#repo.createEvent(event);
  }

  async addTier(organizerId, eventId, input = {}) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const cleanEventId = requireText(eventId, 'Event ID');
    const event = await this.#repo.findEventById(cleanEventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    if (event.organizerId !== cleanOrganizerId) {
      throw new DomainError('FORBIDDEN', 'You can only add tiers to your own events');
    }

    const { name, priceCents, capacity } = input || {};
    const cleanName = requireText(name, 'Tier name');
    const cleanPrice = requireWholeNumber(priceCents, 'Price (in cents)', 0);
    const cleanCapacity = requireWholeNumber(capacity, 'Capacity', 1);

    const tier = {
      id: newId(),
      eventId: cleanEventId,
      name: cleanName,
      priceCents: cleanPrice,
      capacity: cleanCapacity,
      sold: 0,
      createdAt: new Date().toISOString(),
    };

    const savedTier = await this.#repo.createTier(tier);
    const updatedTierIds = [...(event.tierIds || []), savedTier.id];
    await this.#repo.updateEvent(event.id, { tierIds: updatedTierIds });

    return savedTier;
  }

  async updateEvent(organizerId, eventId, input = {}) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const cleanEventId = requireText(eventId, 'Event ID');
    const event = await this.#repo.findEventById(cleanEventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    if (event.organizerId !== cleanOrganizerId) {
      throw new DomainError('FORBIDDEN', 'You can only edit your own events');
    }

    const partial = {};
    if (input.title !== undefined) {
      partial.title = requireText(input.title, 'Title');
    }
    if (input.city !== undefined) {
      partial.city = requireText(input.city, 'City');
    }
    if (input.venue !== undefined) {
      partial.venue = optionalText(input.venue, 'Venue');
    }
    if (input.category !== undefined) {
      partial.category = optionalText(input.category, 'Category');
    }
    if (input.description !== undefined) {
      partial.description = optionalText(input.description, 'Description');
    }
    if (input.imageUrl !== undefined) {
      partial.imageUrl = optionalImageUrl(input.imageUrl);
    }
    if (input.startsAt !== undefined) {
      if (
        !(
          typeof input.startsAt === 'string' ||
          (typeof input.startsAt === 'number' && Number.isFinite(input.startsAt)) ||
          input.startsAt instanceof Date
        )
      ) {
        throw new DomainError('VALIDATION', 'startsAt must be a valid date');
      }
      const date = input.startsAt instanceof Date
        ? new Date(input.startsAt.getTime())
        : new Date(input.startsAt);
      if (Number.isNaN(date.getTime())) {
        throw new DomainError('VALIDATION', 'startsAt must be a valid date');
      }
      partial.startsAt = date.toISOString();
    }
    if (input.endsAt !== undefined) {
      partial.endsAt = optionalDateIso(input.endsAt, 'endsAt');
    }

    const effectiveStart = new Date(partial.startsAt || event.startsAt).getTime();
    const effectiveEnd = partial.endsAt !== undefined ? partial.endsAt : event.endsAt;
    if (effectiveEnd && new Date(effectiveEnd).getTime() < effectiveStart) {
      throw new DomainError('VALIDATION', 'endsAt cannot be earlier than startsAt');
    }

    return this.#repo.updateEvent(event.id, partial);
  }

  async publishEvent(organizerId, eventId) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const cleanEventId = requireText(eventId, 'Event ID');
    const event = await this.#repo.findEventById(cleanEventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    if (event.organizerId !== cleanOrganizerId) {
      throw new DomainError('FORBIDDEN', 'You can only publish your own events');
    }

    const tiers = await this.#repo.findTiersByEventId(cleanEventId);
    if (!tiers || tiers.length === 0) {
      throw new DomainError('INVALID_STATE', 'Cannot publish an event with no ticket tiers');
    }

    return this.#repo.updateEvent(event.id, { status: 'published' });
  }

  async unpublishEvent(organizerId, eventId) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const cleanEventId = requireText(eventId, 'Event ID');
    const event = await this.#repo.findEventById(cleanEventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    if (event.organizerId !== cleanOrganizerId) {
      throw new DomainError('FORBIDDEN', 'You can only unpublish your own events');
    }

    return this.#repo.updateEvent(event.id, { status: 'draft' });
  }

  async getEventById(eventId, { requesterId = null } = {}) {
    const cleanEventId = requireText(eventId, 'Event ID');
    const event = await this.#repo.findEventById(cleanEventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    if (event.status !== 'published' && event.organizerId !== requesterId) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    const tiers = (await this.#repo.findTiersByEventId(cleanEventId)).map((tier) => ({
      ...tier,
      seatsLeft: Math.max(0, tier.capacity - tier.sold),
    }));
    const organizer = typeof this.#repo.findUserById === 'function'
      ? await this.#repo.findUserById(event.organizerId)
      : null;
    return {
      ...event,
      organizerEmail: organizer ? organizer.email : null,
      tiers,
    };
  }

  async listOrganizerEvents(organizerId) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const events = await this.#repo.listEvents();
    const owned = [];

    for (const event of events) {
      if (event.organizerId !== cleanOrganizerId) {
        continue;
      }

      const tiers = (await this.#repo.findTiersByEventId(event.id)).map((tier) => ({
        ...tier,
        seatsLeft: Math.max(0, tier.capacity - tier.sold),
      }));

      let minPriceCents = null;
      let totalCapacity = 0;
      let totalSold = 0;
      for (const tier of tiers) {
        if (minPriceCents === null || tier.priceCents < minPriceCents) {
          minPriceCents = tier.priceCents;
        }
        totalCapacity += tier.capacity;
        totalSold += tier.sold;
      }

      owned.push({
        ...event,
        tiers,
        tierCount: tiers.length,
        minPriceCents,
        totalCapacity,
        totalSold,
        seatsLeft: Math.max(0, totalCapacity - totalSold),
      });
    }

    return owned;
  }

  async listEventBookings(organizerId, eventId) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const cleanEventId = requireText(eventId, 'Event ID');

    const event = await this.#repo.findEventById(cleanEventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    if (event.organizerId !== cleanOrganizerId) {
      throw new DomainError('FORBIDDEN', 'You can only view bookings for your own events');
    }

    const tiers = await this.#repo.findTiersByEventId(cleanEventId);
    const tierById = new Map(tiers.map((t) => [t.id, t]));
    const bookings = await this.#repo.listBookingsByEvent(cleanEventId);

    const enriched = [];
    for (const booking of bookings) {
      const tier = tierById.get(booking.tierId);
      const user = typeof this.#repo.findUserById === 'function'
        ? await this.#repo.findUserById(booking.userId)
        : null;
      enriched.push({
        ...booking,
        tierName: tier ? tier.name : 'Unknown Tier',
        attendeeEmail: user ? user.email : null,
      });
    }
    return enriched;
  }

  async listEventSummaries(criteria = {}, sortBy = 'date', { publishedOnly = true } = {}) {
    const events = await this.#repo.listEvents();
    const summaries = [];

    for (const event of events) {
      if (publishedOnly && event.status !== 'published') {
        continue;
      }

      const tiers = await this.#repo.findTiersByEventId(event.id);
      let minPriceCents = null;
      let totalCapacity = 0;
      let totalSold = 0;

      for (const tier of tiers) {
        if (minPriceCents === null || tier.priceCents < minPriceCents) {
          minPriceCents = tier.priceCents;
        }
        totalCapacity += tier.capacity;
        totalSold += tier.sold;
      }

      summaries.push({
        id: event.id,
        organizerId: event.organizerId,
        title: event.title,
        city: event.city,
        venue: event.venue,
        category: event.category || '',
        description: event.description || '',
        imageUrl: event.imageUrl || '',
        startsAt: event.startsAt,
        endsAt: event.endsAt || null,
        status: event.status,
        tierCount: tiers.length,
        minPriceCents,
        seatsLeft: totalCapacity - totalSold,
        totalCapacity,
        totalSold,
      });
    }

    const filtered = filterEvents(summaries, criteria);
    return sortEvents(filtered, sortBy);
  }

  async assignStaff(organizerId, eventId, input = {}) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const cleanEventId = requireText(eventId, 'Event ID');

    const event = await this.#repo.findEventById(cleanEventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    if (event.organizerId !== cleanOrganizerId) {
      throw new DomainError('FORBIDDEN', 'You can only assign staff to your own events');
    }

    const { email, userId } = input || {};
    let staffUser = null;
    if (typeof userId === 'string' && userId.trim().length > 0) {
      staffUser = await this.#repo.findUserById(userId.trim());
    } else if (typeof email === 'string' && email.trim().length > 0) {
      staffUser = await this.#repo.findUserByEmail(email.trim().toLowerCase());
    } else {
      throw new DomainError('VALIDATION', 'Staff email or userId is required');
    }

    if (!staffUser) {
      throw new DomainError('NOT_FOUND', 'Staff user account not found');
    }
    if (staffUser.role !== 'staff') {
      throw new DomainError('VALIDATION', 'Assigned user must have the "staff" role');
    }

    const assignment = await this.#repo.assignStaffToEvent({
      eventId: event.id,
      staffUserId: staffUser.id,
      assignedBy: cleanOrganizerId,
      assignedAt: new Date().toISOString(),
    });

    return {
      ...assignment,
      email: staffUser.email,
    };
  }

  async listEventStaff(organizerId, eventId) {
    const cleanOrganizerId = requireText(organizerId, 'Organizer ID');
    const cleanEventId = requireText(eventId, 'Event ID');

    const event = await this.#repo.findEventById(cleanEventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event ${cleanEventId} not found`);
    }
    if (event.organizerId !== cleanOrganizerId) {
      throw new DomainError('FORBIDDEN', 'You can only view staff for your own events');
    }

    return this.#repo.listStaffByEvent(cleanEventId);
  }

  async listAssignedEventsForStaff(staffUserId) {
    const cleanStaffId = requireText(staffUserId, 'Staff User ID');
    return this.#repo.listEventsByStaff(cleanStaffId);
  }
}

export function createEventService(repo) {
  return new EventService(repo);
}
