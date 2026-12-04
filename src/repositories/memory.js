// In-memory data repository with asynchronous operations for events, tiers, and bookings.
// Services receive this repository instance as a dependency injection argument.

export class MemoryRepository {
  #users = new Map();
  #usersByEmail = new Map();
  #sessions = new Map();
  #events = new Map();
  #tiers = new Map();
  #bookings = new Map();
  #bookingsByReference = new Map();
  #waitlist = new Map();
  #waitlistSeq = 0;
  #eventStaff = new Map(); // eventId -> Map<staffUserId, assignment>

  // --- Users ---

  async createUser(user) {
    const clone = structuredClone(user);
    clone.email = clone.email.toLowerCase();
    this.#users.set(clone.id, clone);
    this.#usersByEmail.set(clone.email, clone);
    return structuredClone(clone);
  }

  async findUserById(id) {
    const user = this.#users.get(id);
    return user ? structuredClone(user) : null;
  }

  async findUserByEmail(email) {
    if (typeof email !== 'string') return null;
    const user = this.#usersByEmail.get(email.trim().toLowerCase());
    return user ? structuredClone(user) : null;
  }

  async updateUser(id, partial) {
    const user = this.#users.get(id);
    if (!user) return null;
    const updated = { ...user, ...partial, id: user.id };
    updated.email = updated.email.toLowerCase();
    this.#users.set(id, updated);
    this.#usersByEmail.set(updated.email, updated);
    return structuredClone(updated);
  }

  // --- Sessions ---

  async createSession(session) {
    const clone = structuredClone(session);
    this.#sessions.set(clone.tokenHash, clone);
    return structuredClone(clone);
  }

  async findSessionByTokenHash(tokenHash) {
    const session = this.#sessions.get(tokenHash);
    return session ? structuredClone(session) : null;
  }

  async deleteSessionByTokenHash(tokenHash) {
    return this.#sessions.delete(tokenHash);
  }

  // --- Events ---

  async createEvent(event) {
    const clone = structuredClone(event);
    this.#events.set(clone.id, clone);
    return structuredClone(clone);
  }

  async findEventById(id) {
    const event = this.#events.get(id);
    return event ? structuredClone(event) : null;
  }

  async updateEvent(id, partial) {
    const event = this.#events.get(id);
    if (!event) return null;
    const updated = { ...event, ...partial, id: event.id };
    this.#events.set(id, updated);
    return structuredClone(updated);
  }

  async listEvents() {
    return Array.from(this.#events.values()).map((e) => structuredClone(e));
  }

  // --- Tiers ---

  async createTier(tier) {
    const clone = structuredClone(tier);
    this.#tiers.set(clone.id, clone);
    return structuredClone(clone);
  }

  async findTierById(id) {
    const tier = this.#tiers.get(id);
    return tier ? structuredClone(tier) : null;
  }

  async findTiersByEventId(eventId) {
    const results = [];
    for (const tier of this.#tiers.values()) {
      if (tier.eventId === eventId) {
        results.push(structuredClone(tier));
      }
    }
    return results;
  }

  async updateTier(id, partial) {
    const tier = this.#tiers.get(id);
    if (!tier) return null;
    const updated = { ...tier, ...partial, id: tier.id };
    this.#tiers.set(id, updated);
    return structuredClone(updated);
  }

  async reserveSeats(tierId, quantity) {
    const tier = this.#tiers.get(tierId);
    if (!tier) return false;
    if (tier.sold + quantity > tier.capacity) {
      return false;
    }
    tier.sold += quantity;
    return true;
  }

  async releaseSeats(tierId, quantity) {
    const tier = this.#tiers.get(tierId);
    if (!tier) return false;
    tier.sold = Math.max(0, tier.sold - quantity);
    return true;
  }

  // --- Bookings ---

  async createBooking(booking) {
    const clone = structuredClone(booking);
    this.#bookings.set(clone.id, clone);
    this.#bookingsByReference.set(clone.reference, clone);
    return structuredClone(clone);
  }

  async findBookingById(id) {
    const booking = this.#bookings.get(id);
    return booking ? structuredClone(booking) : null;
  }

  async findBookingByReference(reference) {
    const booking = this.#bookingsByReference.get(reference);
    return booking ? structuredClone(booking) : null;
  }

  async updateBooking(id, partial) {
    const booking = this.#bookings.get(id);
    if (!booking) return null;
    const updated = { ...booking, ...partial, id: booking.id, reference: booking.reference };
    this.#bookings.set(id, updated);
    this.#bookingsByReference.set(updated.reference, updated);
    return structuredClone(updated);
  }

  async compareAndSetBookingStatus(id, expectedStatuses, partial) {
    const booking = this.#bookings.get(id);
    if (!booking) return null;
    const expected = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
    if (!expected.includes(booking.status)) {
      return null;
    }
    const updated = { ...booking, ...partial, id: booking.id, reference: booking.reference };
    this.#bookings.set(id, updated);
    this.#bookingsByReference.set(updated.reference, updated);
    return structuredClone(updated);
  }

  async listExpiredPendingBookings(nowIso) {
    const results = [];
    for (const booking of this.#bookings.values()) {
      if (booking.status === 'pending' && booking.expiresAt && booking.expiresAt <= nowIso) {
        results.push(structuredClone(booking));
      }
    }
    return results.sort((a, b) => (a.expiresAt || '').localeCompare(b.expiresAt || ''));
  }

  async listBookingsByUser(userId) {
    const results = [];
    for (const booking of this.#bookings.values()) {
      if (booking.userId === userId) {
        results.push(structuredClone(booking));
      }
    }
    return results.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  async listBookingsByEvent(eventId) {
    const results = [];
    for (const booking of this.#bookings.values()) {
      if (booking.eventId === eventId) {
        results.push(structuredClone(booking));
      }
    }
    return results.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  // --- Waitlist ---

  async createWaitlistEntry(entry) {
    this.#waitlistSeq += 1;
    const clone = structuredClone({
      ...entry,
      seq: entry.seq ?? this.#waitlistSeq,
      offeredAt: entry.offeredAt || null,
      offerExpiresAt: entry.offerExpiresAt || null,
      bookingId: entry.bookingId || null,
    });
    this.#waitlist.set(clone.id, clone);
    return structuredClone(clone);
  }

  async findWaitlistEntryById(id) {
    const entry = this.#waitlist.get(id);
    return entry ? structuredClone(entry) : null;
  }

  async findActiveWaitlistEntry(tierId, userId) {
    for (const entry of this.#waitlist.values()) {
      if (
        entry.tierId === tierId &&
        entry.userId === userId &&
        (entry.status === 'waiting' || entry.status === 'offered')
      ) {
        return structuredClone(entry);
      }
    }
    return null;
  }

  async listWaitlistByTier(tierId, status = null) {
    const results = [];
    for (const entry of this.#waitlist.values()) {
      if (entry.tierId === tierId && (!status || entry.status === status)) {
        results.push(structuredClone(entry));
      }
    }
    return results.sort((a, b) => a.seq - b.seq);
  }

  async listWaitlistByUser(userId) {
    const results = [];
    for (const entry of this.#waitlist.values()) {
      if (entry.userId === userId) {
        results.push(structuredClone(entry));
      }
    }
    return results.sort((a, b) => b.seq - a.seq);
  }

  async compareAndSetWaitlistStatus(id, expectedStatuses, partial) {
    const entry = this.#waitlist.get(id);
    if (!entry) return null;
    const expected = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
    if (!expected.includes(entry.status)) {
      return null;
    }
    const updated = { ...entry, ...partial, id: entry.id };
    this.#waitlist.set(id, updated);
    return structuredClone(updated);
  }

  async listExpiredWaitlistOffers(nowIso) {
    const results = [];
    for (const entry of this.#waitlist.values()) {
      if (entry.status === 'offered' && entry.offerExpiresAt && entry.offerExpiresAt <= nowIso) {
        results.push(structuredClone(entry));
      }
    }
    return results.sort((a, b) => (a.offerExpiresAt || '').localeCompare(b.offerExpiresAt || ''));
  }

  // --- Event Staff Assignments ---

  async assignStaffToEvent({ eventId, staffUserId, assignedBy, assignedAt }) {
    if (!this.#eventStaff.has(eventId)) {
      this.#eventStaff.set(eventId, new Map());
    }
    const assignment = {
      eventId,
      staffUserId,
      assignedBy,
      assignedAt: assignedAt || new Date().toISOString(),
    };
    this.#eventStaff.get(eventId).set(staffUserId, assignment);
    return structuredClone(assignment);
  }

  async isStaffAssignedToEvent(eventId, staffUserId) {
    const map = this.#eventStaff.get(eventId);
    return Boolean(map && map.has(staffUserId));
  }

  async listStaffByEvent(eventId) {
    const map = this.#eventStaff.get(eventId);
    if (!map) return [];
    const results = [];
    for (const assignment of map.values()) {
      const user = this.#users.get(assignment.staffUserId);
      results.push({
        ...structuredClone(assignment),
        email: user ? user.email : null,
      });
    }
    return results;
  }

  async listEventsByStaff(staffUserId) {
    const results = [];
    for (const [eventId, map] of this.#eventStaff.entries()) {
      if (map.has(staffUserId)) {
        const event = this.#events.get(eventId);
        if (event) {
          results.push(structuredClone(event));
        }
      }
    }
    return results;
  }
}

export function createMemoryRepository() {
  return new MemoryRepository();
}
