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
}

export function createMemoryRepository() {
  return new MemoryRepository();
}
