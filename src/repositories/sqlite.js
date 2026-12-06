// SQLite implementation of the data repository using node:sqlite.
// Provides the exact same asynchronous interface as MemoryRepository.
// Uses parameterized queries (?) exclusively to prevent SQL injection.

import { createDatabaseConnection } from '../db/connection.js';

function mapEventRow(row, tierIds = []) {
  if (!row) return null;
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue || '',
    category: row.category || '',
    description: row.description || '',
    imageUrl: row.image_url || '',
    startsAt: row.starts_at,
    endsAt: row.ends_at || null,
    status: row.status,
    tierIds,
    createdAt: row.created_at,
  };
}

function mapTierRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
    createdAt: row.created_at,
  };
}

function mapBookingRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    tierId: row.tier_id,
    eventId: row.event_id,
    quantity: row.quantity,
    amountCents: row.amount_cents,
    status: row.status,
    expiresAt: row.expires_at || null,
    paidAt: row.paid_at || null,
    cancelledAt: row.cancelled_at || null,
    expiredAt: row.expired_at || null,
    refundCents: row.refund_cents ?? null,
    refundId: row.refund_id || null,
    refundedAt: row.refunded_at || null,
    checkedInAt: row.checked_in_at || null,
    checkedInBy: row.checked_in_by || null,
    transactionId: row.transaction_id || null,
    createdAt: row.created_at,
  };
}

function mapWaitlistRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    seq: row.seq,
    tierId: row.tier_id,
    eventId: row.event_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    offeredAt: row.offered_at || null,
    offerExpiresAt: row.offer_expires_at || null,
    bookingId: row.booking_id || null,
    createdAt: row.created_at,
  };
}

function mapUserRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    passwordHash: row.password_hash || null,
    createdAt: row.created_at,
  };
}

function mapSessionRow(row) {
  if (!row) return null;
  return {
    tokenHash: row.token_hash,
    userId: row.user_id,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export class SqliteRepository {
  #db;
  useAtomicReservation = true;

  constructor(db) {
    this.#db = db || createDatabaseConnection();
  }

  get db() {
    return this.#db;
  }

  // --- Users ---

  async createUser(user) {
    const stmt = this.#db.prepare(`
      INSERT INTO users (id, email, role, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    stmt.run(
      user.id,
      user.email.trim().toLowerCase(),
      user.role,
      user.passwordHash || null,
      user.createdAt || new Date().toISOString()
    );
    return this.findUserById(user.id);
  }

  async findUserById(id) {
    const stmt = this.#db.prepare('SELECT * FROM users WHERE id = ?');
    return mapUserRow(stmt.get(id));
  }

  async findUserByEmail(email) {
    if (typeof email !== 'string') return null;
    const stmt = this.#db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)');
    return mapUserRow(stmt.get(email.trim()));
  }

  async updateUser(id, partial) {
    const current = await this.findUserById(id);
    if (!current) return null;

    const fields = [];
    const values = [];
    if (partial.email !== undefined) {
      fields.push('email = ?');
      values.push(partial.email.trim().toLowerCase());
    }
    if (partial.role !== undefined) {
      fields.push('role = ?');
      values.push(partial.role);
    }
    if (partial.passwordHash !== undefined) {
      fields.push('password_hash = ?');
      values.push(partial.passwordHash);
    }

    if (fields.length > 0) {
      values.push(id);
      this.#db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    }

    return this.findUserById(id);
  }

  // --- Sessions ---

  async createSession(session) {
    const stmt = this.#db.prepare(`
      INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `);
    stmt.run(
      session.tokenHash,
      session.userId,
      session.expiresAt,
      session.createdAt || new Date().toISOString()
    );
    return this.findSessionByTokenHash(session.tokenHash);
  }

  async findSessionByTokenHash(tokenHash) {
    const stmt = this.#db.prepare('SELECT * FROM sessions WHERE token_hash = ?');
    return mapSessionRow(stmt.get(tokenHash));
  }

  async deleteSessionByTokenHash(tokenHash) {
    const stmt = this.#db.prepare('DELETE FROM sessions WHERE token_hash = ?');
    const res = stmt.run(tokenHash);
    return res.changes > 0;
  }

  // --- Events ---

  async createEvent(event) {
    const stmt = this.#db.prepare(`
      INSERT INTO events (
        id, organizer_id, title, city, venue, category, description, image_url,
        starts_at, ends_at, status, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      event.id,
      event.organizerId,
      event.title,
      event.city,
      event.venue || '',
      event.category || '',
      event.description || '',
      event.imageUrl || '',
      event.startsAt,
      event.endsAt || null,
      event.status || 'draft',
      event.createdAt || new Date().toISOString()
    );
    return this.findEventById(event.id);
  }

  async findEventById(id) {
    const eventStmt = this.#db.prepare('SELECT * FROM events WHERE id = ?');
    const row = eventStmt.get(id);
    if (!row) return null;

    const tiersStmt = this.#db.prepare('SELECT id FROM ticket_tiers WHERE event_id = ?');
    const tierRows = tiersStmt.all(id);
    const tierIds = tierRows.map((t) => t.id);

    return mapEventRow(row, tierIds);
  }

  async updateEvent(id, partial) {
    const current = await this.findEventById(id);
    if (!current) return null;

    const fields = [];
    const values = [];

    if (partial.title !== undefined) {
      fields.push('title = ?');
      values.push(partial.title);
    }
    if (partial.city !== undefined) {
      fields.push('city = ?');
      values.push(partial.city);
    }
    if (partial.venue !== undefined) {
      fields.push('venue = ?');
      values.push(partial.venue);
    }
    if (partial.category !== undefined) {
      fields.push('category = ?');
      values.push(partial.category);
    }
    if (partial.description !== undefined) {
      fields.push('description = ?');
      values.push(partial.description);
    }
    if (partial.imageUrl !== undefined) {
      fields.push('image_url = ?');
      values.push(partial.imageUrl);
    }
    if (partial.startsAt !== undefined) {
      fields.push('starts_at = ?');
      values.push(partial.startsAt);
    }
    if (partial.endsAt !== undefined) {
      fields.push('ends_at = ?');
      values.push(partial.endsAt);
    }
    if (partial.status !== undefined) {
      fields.push('status = ?');
      values.push(partial.status);
    }

    if (fields.length > 0) {
      values.push(id);
      const sql = `UPDATE events SET ${fields.join(', ')} WHERE id = ?`;
      this.#db.prepare(sql).run(...values);
    }

    return this.findEventById(id);
  }

  async listEvents() {
    const eventsStmt = this.#db.prepare('SELECT * FROM events ORDER BY created_at ASC');
    const rows = eventsStmt.all();

    const tiersStmt = this.#db.prepare('SELECT id, event_id FROM ticket_tiers');
    const tierRows = tiersStmt.all();
    const tiersByEvent = new Map();
    for (const t of tierRows) {
      if (!tiersByEvent.has(t.event_id)) {
        tiersByEvent.set(t.event_id, []);
      }
      tiersByEvent.get(t.event_id).push(t.id);
    }

    return rows.map((row) => mapEventRow(row, tiersByEvent.get(row.id) || []));
  }

  // --- Tiers ---

  async createTier(tier) {
    const stmt = this.#db.prepare(`
      INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      tier.id,
      tier.eventId,
      tier.name,
      tier.priceCents,
      tier.capacity,
      tier.sold || 0,
      tier.createdAt || new Date().toISOString()
    );
    return this.findTierById(tier.id);
  }

  async findTierById(id) {
    const stmt = this.#db.prepare('SELECT * FROM ticket_tiers WHERE id = ?');
    const row = stmt.get(id);
    return mapTierRow(row);
  }

  async findTiersByEventId(eventId) {
    const stmt = this.#db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY price_cents ASC');
    const rows = stmt.all(eventId);
    return rows.map(mapTierRow);
  }

  async updateTier(id, partial) {
    const current = await this.findTierById(id);
    if (!current) return null;

    const fields = [];
    const values = [];

    if (partial.name !== undefined) {
      fields.push('name = ?');
      values.push(partial.name);
    }
    if (partial.priceCents !== undefined) {
      fields.push('price_cents = ?');
      values.push(partial.priceCents);
    }
    if (partial.capacity !== undefined) {
      fields.push('capacity = ?');
      values.push(partial.capacity);
    }
    if (partial.sold !== undefined) {
      fields.push('sold = ?');
      values.push(partial.sold);
    }

    if (fields.length > 0) {
      values.push(id);
      const sql = `UPDATE ticket_tiers SET ${fields.join(', ')} WHERE id = ?`;
      this.#db.prepare(sql).run(...values);
    }

    return this.findTierById(id);
  }

  // --- Atomic Reservation (Build 5 Overselling Fix) ---

  async reserveSeats(tierId, quantity) {
    const stmt = this.#db.prepare(`
      UPDATE ticket_tiers
      SET sold = sold + ?
      WHERE id = ? AND (sold + ?) <= capacity
    `);
    const res = stmt.run(quantity, tierId, quantity);
    return res.changes > 0;
  }

  async releaseSeats(tierId, quantity) {
    const stmt = this.#db.prepare(`
      UPDATE ticket_tiers
      SET sold = MAX(0, sold - ?)
      WHERE id = ?
    `);
    const res = stmt.run(quantity, tierId);
    return res.changes > 0;
  }

  // --- Bookings ---

  async createBooking(booking) {
    const stmt = this.#db.prepare(`
      INSERT INTO bookings (
        id, reference, user_id, tier_id, event_id, quantity, amount_cents, status,
        expires_at, paid_at, cancelled_at, expired_at, refund_cents, refund_id, refunded_at,
        checked_in_at, checked_in_by, transaction_id, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      booking.id,
      booking.reference,
      booking.userId,
      booking.tierId,
      booking.eventId,
      booking.quantity,
      booking.amountCents,
      booking.status,
      booking.expiresAt || null,
      booking.paidAt || null,
      booking.cancelledAt || null,
      booking.expiredAt || null,
      booking.refundCents ?? null,
      booking.refundId || null,
      booking.refundedAt || null,
      booking.checkedInAt || null,
      booking.checkedInBy || null,
      booking.transactionId || null,
      booking.createdAt || new Date().toISOString()
    );
    return this.findBookingById(booking.id);
  }

  async findBookingById(id) {
    const stmt = this.#db.prepare('SELECT * FROM bookings WHERE id = ?');
    const row = stmt.get(id);
    return mapBookingRow(row);
  }

  async findBookingByReference(reference) {
    const stmt = this.#db.prepare('SELECT * FROM bookings WHERE reference = ?');
    const row = stmt.get(reference);
    return mapBookingRow(row);
  }

  async updateBooking(id, partial) {
    const current = await this.findBookingById(id);
    if (!current) return null;

    const { fields, values } = this.#buildBookingPatch(partial);
    if (fields.length > 0) {
      values.push(id);
      const sql = `UPDATE bookings SET ${fields.join(', ')} WHERE id = ?`;
      this.#db.prepare(sql).run(...values);
    }

    return this.findBookingById(id);
  }

  #buildBookingPatch(partial) {
    const fields = [];
    const values = [];

    if (partial.status !== undefined) {
      fields.push('status = ?');
      values.push(partial.status);
    }
    if (partial.expiresAt !== undefined) {
      fields.push('expires_at = ?');
      values.push(partial.expiresAt);
    }
    if (partial.paidAt !== undefined) {
      fields.push('paid_at = ?');
      values.push(partial.paidAt);
    }
    if (partial.cancelledAt !== undefined) {
      fields.push('cancelled_at = ?');
      values.push(partial.cancelledAt);
    }
    if (partial.expiredAt !== undefined) {
      fields.push('expired_at = ?');
      values.push(partial.expiredAt);
    }
    if (partial.refundCents !== undefined) {
      fields.push('refund_cents = ?');
      values.push(partial.refundCents);
    }
    if (partial.refundId !== undefined) {
      fields.push('refund_id = ?');
      values.push(partial.refundId);
    }
    if (partial.refundedAt !== undefined) {
      fields.push('refunded_at = ?');
      values.push(partial.refundedAt);
    }
    if (partial.checkedInAt !== undefined) {
      fields.push('checked_in_at = ?');
      values.push(partial.checkedInAt);
    }
    if (partial.checkedInBy !== undefined) {
      fields.push('checked_in_by = ?');
      values.push(partial.checkedInBy);
    }
    if (partial.transactionId !== undefined) {
      fields.push('transaction_id = ?');
      values.push(partial.transactionId);
    }

    return { fields, values };
  }

  async compareAndSetBookingStatus(id, expectedStatuses, partial) {
    const expected = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
    if (expected.length === 0) return null;

    const { fields, values } = this.#buildBookingPatch(partial);
    if (fields.length === 0) return null;

    const placeholders = expected.map(() => '?').join(', ');
    const sql = `UPDATE bookings SET ${fields.join(', ')} WHERE id = ? AND status IN (${placeholders})`;
    const res = this.#db.prepare(sql).run(...values, id, ...expected);
    if (res.changes === 0) {
      return null;
    }
    return this.findBookingById(id);
  }

  async listExpiredPendingBookings(nowIso) {
    const stmt = this.#db.prepare(`
      SELECT * FROM bookings
      WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?
      ORDER BY expires_at ASC
    `);
    return stmt.all(nowIso).map(mapBookingRow);
  }

  async listBookingsByUser(userId) {
    const stmt = this.#db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC');
    const rows = stmt.all(userId);
    return rows.map(mapBookingRow);
  }

  async listBookingsByEvent(eventId) {
    const stmt = this.#db.prepare('SELECT * FROM bookings WHERE event_id = ? ORDER BY created_at DESC');
    const rows = stmt.all(eventId);
    return rows.map(mapBookingRow);
  }

  // --- Waitlist ---

  async createWaitlistEntry(entry) {
    const maxRow = this.#db.prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM waitlist_entries').get();
    const seq = entry.seq ?? (maxRow.max_seq + 1);

    const stmt = this.#db.prepare(`
      INSERT INTO waitlist_entries (
        id, seq, tier_id, event_id, user_id, quantity, status,
        offered_at, offer_expires_at, booking_id, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      entry.id,
      seq,
      entry.tierId,
      entry.eventId,
      entry.userId,
      entry.quantity,
      entry.status || 'waiting',
      entry.offeredAt || null,
      entry.offerExpiresAt || null,
      entry.bookingId || null,
      entry.createdAt || new Date().toISOString()
    );
    return this.findWaitlistEntryById(entry.id);
  }

  async findWaitlistEntryById(id) {
    const row = this.#db.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(id);
    return mapWaitlistRow(row);
  }

  async findActiveWaitlistEntry(tierId, userId) {
    const row = this.#db.prepare(`
      SELECT * FROM waitlist_entries
      WHERE tier_id = ? AND user_id = ? AND status IN ('waiting', 'offered')
      ORDER BY seq ASC
      LIMIT 1
    `).get(tierId, userId);
    return mapWaitlistRow(row);
  }

  async listWaitlistByTier(tierId, status = null) {
    if (status) {
      const rows = this.#db.prepare(`
        SELECT * FROM waitlist_entries
        WHERE tier_id = ? AND status = ?
        ORDER BY seq ASC
      `).all(tierId, status);
      return rows.map(mapWaitlistRow);
    }
    const rows = this.#db.prepare(`
      SELECT * FROM waitlist_entries
      WHERE tier_id = ?
      ORDER BY seq ASC
    `).all(tierId);
    return rows.map(mapWaitlistRow);
  }

  async listWaitlistByUser(userId) {
    const rows = this.#db.prepare(`
      SELECT * FROM waitlist_entries
      WHERE user_id = ?
      ORDER BY seq DESC
    `).all(userId);
    return rows.map(mapWaitlistRow);
  }

  async compareAndSetWaitlistStatus(id, expectedStatuses, partial) {
    const expected = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
    if (expected.length === 0) return null;

    const fields = [];
    const values = [];
    if (partial.status !== undefined) {
      fields.push('status = ?');
      values.push(partial.status);
    }
    if (partial.offeredAt !== undefined) {
      fields.push('offered_at = ?');
      values.push(partial.offeredAt);
    }
    if (partial.offerExpiresAt !== undefined) {
      fields.push('offer_expires_at = ?');
      values.push(partial.offerExpiresAt);
    }
    if (partial.bookingId !== undefined) {
      fields.push('booking_id = ?');
      values.push(partial.bookingId);
    }

    if (fields.length === 0) return null;

    const placeholders = expected.map(() => '?').join(', ');
    const sql = `UPDATE waitlist_entries SET ${fields.join(', ')} WHERE id = ? AND status IN (${placeholders})`;
    const res = this.#db.prepare(sql).run(...values, id, ...expected);
    if (res.changes === 0) {
      return null;
    }
    return this.findWaitlistEntryById(id);
  }

  async listExpiredWaitlistOffers(nowIso) {
    const rows = this.#db.prepare(`
      SELECT * FROM waitlist_entries
      WHERE status = 'offered' AND offer_expires_at IS NOT NULL AND offer_expires_at <= ?
      ORDER BY offer_expires_at ASC
    `).all(nowIso);
    return rows.map(mapWaitlistRow);
  }

  // --- Event Staff Assignments ---

  async assignStaffToEvent({ eventId, staffUserId, assignedBy, assignedAt }) {
    const timestamp = assignedAt || new Date().toISOString();
    this.#db.prepare(`
      INSERT INTO event_staff (event_id, staff_user_id, assigned_by, assigned_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(event_id, staff_user_id) DO UPDATE SET
        assigned_by = excluded.assigned_by,
        assigned_at = excluded.assigned_at
    `).run(eventId, staffUserId, assignedBy, timestamp);

    return {
      eventId,
      staffUserId,
      assignedBy,
      assignedAt: timestamp,
    };
  }

  async isStaffAssignedToEvent(eventId, staffUserId) {
    const row = this.#db.prepare(`
      SELECT 1 AS assigned FROM event_staff
      WHERE event_id = ? AND staff_user_id = ?
      LIMIT 1
    `).get(eventId, staffUserId);
    return Boolean(row);
  }

  async listStaffByEvent(eventId) {
    const rows = this.#db.prepare(`
      SELECT es.event_id, es.staff_user_id, es.assigned_by, es.assigned_at, u.email
      FROM event_staff es
      JOIN users u ON u.id = es.staff_user_id
      WHERE es.event_id = ?
      ORDER BY es.assigned_at ASC
    `).all(eventId);
    return rows.map((row) => ({
      eventId: row.event_id,
      staffUserId: row.staff_user_id,
      assignedBy: row.assigned_by,
      assignedAt: row.assigned_at,
      email: row.email,
    }));
  }

  async listEventsByStaff(staffUserId) {
    const rows = this.#db.prepare(`
      SELECT e.* FROM events e
      JOIN event_staff es ON es.event_id = e.id
      WHERE es.staff_user_id = ?
      ORDER BY e.starts_at ASC
    `).all(staffUserId);
    return rows.map((row) => mapEventRow(row, []));
  }
}

export function createSqliteRepository(db) {
  return new SqliteRepository(db);
}
