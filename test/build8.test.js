import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { calculateRefund, MS_PER_DAY, MS_PER_HOUR } from '../src/domain/refundPolicy.js';
import { createFixedClock } from '../src/lib/clock.js';
import { DomainError } from '../src/domain/errors.js';
import { createDatabaseConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createEventService } from '../src/services/eventService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { runMaintenance } from '../src/jobs/maintenance.js';
import { buildServer } from '../src/server.js';

function requestApi(server, { method = 'GET', path, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          ...headers,
          ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf-8');
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {
            // Non-JSON
          }
          resolve({ statusCode: res.statusCode, body: raw, json });
        });
      }
    );
    req.on('error', reject);
    if (body !== null) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

test('Build 8 Refund Policy Unit: boundaries (exactly 7d, 6d23h, exactly 2d, 1d23h, started, Math.floor)', () => {
  const startsAt = '2027-06-15T12:00:00.000Z';
  const startMs = new Date(startsAt).getTime();

  // Exactly 7 days -> better tier (100%)
  const exact7d = calculateRefund({
    amountCents: 500_000,
    startsAt,
    now: new Date(startMs - 7 * MS_PER_DAY),
  });
  assert.equal(exact7d.refundPercent, 100);
  assert.equal(exact7d.refundCents, 500_000);
  assert.equal(exact7d.targetState, 'refunded');

  // 6 days 23 hours -> 50%
  const under7d = calculateRefund({
    amountCents: 500_000,
    startsAt,
    now: new Date(startMs - (6 * MS_PER_DAY + 23 * MS_PER_HOUR)),
  });
  assert.equal(under7d.refundPercent, 50);
  assert.equal(under7d.refundCents, 250_000);
  assert.equal(under7d.targetState, 'refunded');

  // Exactly 2 days -> better tier (50%)
  const exact2d = calculateRefund({
    amountCents: 500_000,
    startsAt,
    now: new Date(startMs - 2 * MS_PER_DAY),
  });
  assert.equal(exact2d.refundPercent, 50);
  assert.equal(exact2d.refundCents, 250_000);
  assert.equal(exact2d.targetState, 'refunded');

  // 1 day 23 hours -> 0%
  const under2d = calculateRefund({
    amountCents: 500_000,
    startsAt,
    now: new Date(startMs - (1 * MS_PER_DAY + 23 * MS_PER_HOUR)),
  });
  assert.equal(under2d.refundPercent, 0);
  assert.equal(under2d.refundCents, 0);
  assert.equal(under2d.targetState, 'cancelled');

  // Math.floor on odd kobo at 50% (101 * 50 / 100 = 50)
  const oddFloor = calculateRefund({
    amountCents: 101,
    startsAt,
    now: new Date(startMs - 3 * MS_PER_DAY),
  });
  assert.equal(oddFloor.refundCents, 50);

  // Event started -> throws EVENT_STARTED
  assert.throws(
    () => calculateRefund({ amountCents: 500_000, startsAt, now: new Date(startMs) }),
    (err) => err instanceof DomainError && err.code === 'EVENT_STARTED'
  );
  assert.throws(
    () => calculateRefund({ amountCents: 500_000, startsAt, now: new Date(startMs + 60_000) }),
    (err) => err instanceof DomainError && err.code === 'EVENT_STARTED'
  );
});

test('Build 8 S09 Integration: Paid cancellations by distance, double cancel prevention, and single seat release', async (t) => {
  const db = createDatabaseConnection(':memory:');
  const repo = createSqliteRepository(db);
  const paymentGateway = createMockPaymentGateway();
  const clock = createFixedClock('2027-06-01T12:00:00.000Z');
  const seatService = createSeatService(repo);
  const eventService = createEventService(repo);
  const bookingService = createBookingService(repo, paymentGateway, { clock, seatService });

  t.after(() => db.close());

  const event = await eventService.createEvent('org_1', {
    title: 'Refund Policy Concert',
    city: 'Lagos',
    venue: 'Landmark',
    startsAt: '2027-06-15T12:00:00.000Z', // 14 days after clock start
  });
  const tier = await eventService.addTier('org_1', event.id, {
    name: 'General',
    priceCents: 100_000,
    capacity: 10,
  });
  await eventService.publishEvent('org_1', event.id);

  // 1. Event 10 days away -> 100% refund & seats released once
  clock.set('2027-06-05T12:00:00.000Z');
  const b1 = await bookingService.bookTickets('att_1', { tierId: tier.id, quantity: 2 });
  await bookingService.payBooking('att_1', b1.reference, { shouldDecline: false });

  const c1 = await bookingService.cancelBooking('att_1', b1.reference);
  assert.equal(c1.status, 'refunded');
  assert.equal(c1.refundPercent, 100);
  assert.equal(c1.refundCents, 100_000 * 2);
  assert.ok(c1.refundId);
  assert.equal((await repo.findTierById(tier.id)).sold, 0);

  // Cancelling twice (even concurrently) never releases seats again
  await assert.rejects(
    () => bookingService.cancelBooking('att_1', b1.reference),
    (err) => err instanceof DomainError && err.code === 'INVALID_TRANSITION'
  );
  assert.equal((await repo.findTierById(tier.id)).sold, 0);

  // 2. Concurrent double-cancel on a 3-day-away paid booking -> only 1 succeeds, seats released once
  const b2 = await bookingService.bookTickets('att_2', { tierId: tier.id, quantity: 3 });
  await bookingService.payBooking('att_2', b2.reference, { shouldDecline: false });
  const bOther = await bookingService.bookTickets('att_other', { tierId: tier.id, quantity: 2 });
  assert.equal((await repo.findTierById(tier.id)).sold, 5); // 3 + 2 sold

  clock.set('2027-06-12T12:00:00.000Z'); // 3 days before start -> 50%
  const concurrentResults = await Promise.allSettled([
    bookingService.cancelBooking('att_2', b2.reference),
    bookingService.cancelBooking('att_2', b2.reference),
  ]);
  const fulfilled = concurrentResults.filter((r) => r.status === 'fulfilled');
  const rejected = concurrentResults.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(fulfilled[0].value.status, 'refunded');
  assert.equal(fulfilled[0].value.refundPercent, 50);
  assert.equal(fulfilled[0].value.refundCents, 150_000);
  assert.equal((await repo.findTierById(tier.id)).sold, 2, 'Only bOther (2 seats) should remain sold');

  // 3. Event 1 day away -> 0% refund, status becomes cancelled, seats still released
  const b3 = await bookingService.bookTickets('att_3', { tierId: tier.id, quantity: 1 });
  await bookingService.payBooking('att_3', b3.reference, { shouldDecline: false });
  clock.set('2027-06-14T12:00:00.000Z'); // 1 day away -> 0%
  const c3 = await bookingService.cancelBooking('att_3', b3.reference);
  assert.equal(c3.status, 'cancelled');
  assert.equal(c3.refundPercent, 0);
  assert.equal(c3.refundCents, 0);
  assert.equal((await repo.findTierById(tier.id)).sold, 2);

  // Clean up bOther
  await bookingService.cancelBooking('att_other', bOther.reference);
  assert.equal((await repo.findTierById(tier.id)).sold, 0);
});

test('Build 8 S10 Integration: Pending hold expiry job, BOOKING_EXPIRED, and paid bookings untouched', async (t) => {
  const db = createDatabaseConnection(':memory:');
  const repo = createSqliteRepository(db);
  const paymentGateway = createMockPaymentGateway();
  const clock = createFixedClock('2027-05-01T10:00:00.000Z');
  const seatService = createSeatService(repo);
  const eventService = createEventService(repo);
  const waitlistService = createWaitlistService(repo, { seatService, clock });
  const bookingService = createBookingService(repo, paymentGateway, {
    clock,
    seatService,
    holdTtlMs: 10 * 60 * 1000, // 10 minutes
  });

  t.after(() => db.close());

  const event = await eventService.createEvent('org_1', {
    title: 'Hold Expiry Show',
    city: 'Abuja',
    venue: 'ICC',
    startsAt: '2027-05-20T18:00:00.000Z',
  });
  const tier = await eventService.addTier('org_1', event.id, {
    name: 'Standard',
    priceCents: 200_000,
    capacity: 5,
  });
  await eventService.publishEvent('org_1', event.id);

  // Paid booking + Pending booking
  const paidBooking = await bookingService.bookTickets('att_paid', { tierId: tier.id, quantity: 2 });
  await bookingService.payBooking('att_paid', paidBooking.reference, { shouldDecline: false });

  const pendingBooking = await bookingService.bookTickets('att_pending', { tierId: tier.id, quantity: 3 });
  assert.equal((await repo.findTierById(tier.id)).sold, 5);

  // Before hold expires: maintenance expires nothing
  clock.advance(9 * 60 * 1000);
  const preSweep = await runMaintenance({ bookingService, waitlistService });
  assert.equal(preSweep.expiredBookingsCount, 0);
  assert.equal((await repo.findTierById(tier.id)).sold, 5);

  // Past hold expiry (10 mins total): maintenance cancels pending booking & releases seats, leaves paid untouched
  clock.advance(2 * 60 * 1000);
  const sweep = await runMaintenance({ bookingService, waitlistService });
  assert.equal(sweep.expiredBookingsCount, 1);

  const expiredRecord = await repo.findBookingByReference(pendingBooking.reference);
  assert.equal(expiredRecord.status, 'cancelled');
  assert.ok(expiredRecord.expiredAt);

  const paidRecord = await repo.findBookingByReference(paidBooking.reference);
  assert.equal(paidRecord.status, 'paid', 'Paid booking must remain paid');
  assert.equal((await repo.findTierById(tier.id)).sold, 2, 'Only paid booking seats remain sold');

  // Trying to pay the expired booking rejects with BOOKING_EXPIRED
  await assert.rejects(
    () => bookingService.payBooking('att_pending', pendingBooking.reference, { shouldDecline: false }),
    (err) => err instanceof DomainError && err.code === 'BOOKING_EXPIRED'
  );
});

test('Build 8 S11 & S12 Integration: FIFO waitlist, held seats, offer expiry passing to B, and OFFER_EXPIRED', async (t) => {
  const db = createDatabaseConnection(':memory:');
  const repo = createSqliteRepository(db);
  const paymentGateway = createMockPaymentGateway();
  const clock = createFixedClock('2027-05-01T10:00:00.000Z');
  const seatService = createSeatService(repo);
  const eventService = createEventService(repo);
  const waitlistService = createWaitlistService(repo, {
    seatService,
    clock,
    offerTtlMs: 15 * 60 * 1000, // 15 minutes
    holdTtlMs: 10 * 60 * 1000,
  });
  const bookingService = createBookingService(repo, paymentGateway, { clock, seatService });

  t.after(() => db.close());

  const event = await eventService.createEvent('org_1', {
    title: 'Sold Out Festival',
    city: 'Lagos',
    venue: 'Eko',
    startsAt: '2027-05-30T19:00:00.000Z',
  });
  const tier = await eventService.addTier('org_1', event.id, {
    name: 'Front Row',
    priceCents: 300_000,
    capacity: 1,
  });
  await eventService.publishEvent('org_1', event.id);

  // Joining when seats remain -> NOT_SOLD_OUT
  await assert.rejects(
    () => waitlistService.joinWaitlist('att_A', { tierId: tier.id, quantity: 1 }),
    (err) => err instanceof DomainError && err.code === 'NOT_SOLD_OUT'
  );

  // Holder buys the only seat
  const holderBooking = await bookingService.bookTickets('att_holder', { tierId: tier.id, quantity: 1 });
  await bookingService.payBooking('att_holder', holderBooking.reference, { shouldDecline: false });

  // A, B, C join waitlist in strict FIFO order
  const entryA = await waitlistService.joinWaitlist('att_A', { tierId: tier.id, quantity: 1 });
  const entryB = await waitlistService.joinWaitlist('att_B', { tierId: tier.id, quantity: 1 });
  const entryC = await waitlistService.joinWaitlist('att_C', { tierId: tier.id, quantity: 1 });
  assert.equal(entryA.position, 1);
  assert.equal(entryB.position, 2);
  assert.equal(entryC.position, 3);

  // Repeat join -> ALREADY_ON_WAITLIST
  await assert.rejects(
    () => waitlistService.joinWaitlist('att_A', { tierId: tier.id, quantity: 1 }),
    (err) => err instanceof DomainError && err.code === 'ALREADY_ON_WAITLIST'
  );

  // Holder cancels -> A (not B or C) gets offer, and seat is HELD for A
  await bookingService.cancelBooking('att_holder', holderBooking.reference);

  const afterCancelA = await repo.findWaitlistEntryById(entryA.id);
  const afterCancelB = await repo.findWaitlistEntryById(entryB.id);
  const afterCancelC = await repo.findWaitlistEntryById(entryC.id);
  assert.equal(afterCancelA.status, 'offered');
  assert.equal(afterCancelB.status, 'waiting');
  assert.equal(afterCancelC.status, 'waiting');

  // Seat really is held: outsider D cannot steal it with bookTickets!
  assert.equal((await repo.findTierById(tier.id)).sold, 1);
  await assert.rejects(
    () => bookingService.bookTickets('att_outsider', { tierId: tier.id, quantity: 1 }),
    (err) => err instanceof DomainError && err.code === 'SOLD_OUT'
  );

  // Advance clock past A's 15-min offer deadline & run maintenance -> A expires, B gets offer
  clock.advance(16 * 60 * 1000);
  const sweep = await runMaintenance({ bookingService, waitlistService });
  assert.equal(sweep.expiredOffersCount, 1);

  assert.equal((await repo.findWaitlistEntryById(entryA.id)).status, 'expired');
  assert.equal((await repo.findWaitlistEntryById(entryB.id)).status, 'offered');
  assert.equal((await repo.findWaitlistEntryById(entryC.id)).status, 'waiting');

  // A tries to accept expired offer -> OFFER_EXPIRED
  await assert.rejects(
    () => waitlistService.acceptOffer('att_A', entryA.id),
    (err) => err instanceof DomainError && err.code === 'OFFER_EXPIRED'
  );

  // B accepts offer within window -> gets pending booking and pays cleanly without double-reserving
  const acceptedB = await waitlistService.acceptOffer('att_B', entryB.id);
  assert.equal(acceptedB.entry.status, 'accepted');
  assert.equal(acceptedB.booking.status, 'pending');
  assert.equal((await repo.findTierById(tier.id)).sold, 1);

  const paidB = await bookingService.payBooking('att_B', acceptedB.booking.reference, { shouldDecline: false });
  assert.equal(paidB.booking.status, 'paid');
});

test('Build 8 HTTP API: Refund preview, paid cancel, waitlist routes, and error codes', async (t) => {
  const db = createDatabaseConnection(':memory:');
  const repo = createSqliteRepository(db);
  const clock = createFixedClock('2027-06-01T10:00:00.000Z');
  const server = buildServer({ repo, clock });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  const orgRes = await requestApi(server, {
    method: 'POST',
    path: '/api/auth/signup',
    body: { email: 'org.b8@example.com', password: 'Password123!', role: 'organizer' },
  });
  const orgToken = orgRes.json.token;

  const att1Res = await requestApi(server, {
    method: 'POST',
    path: '/api/auth/signup',
    body: { email: 'att1.b8@example.com', password: 'Password123!', role: 'attendee' },
  });
  const att1Token = att1Res.json.token;

  const att2Res = await requestApi(server, {
    method: 'POST',
    path: '/api/auth/signup',
    body: { email: 'att2.b8@example.com', password: 'Password123!', role: 'attendee' },
  });
  const att2Token = att2Res.json.token;

  const evt = await requestApi(server, {
    method: 'POST',
    path: '/api/events',
    headers: { Authorization: `Bearer ${orgToken}` },
    body: { title: 'Tixora Gala', city: 'Lagos', venue: 'Eko', startsAt: '2027-06-20T18:00:00Z' },
  });
  const tier = await requestApi(server, {
    method: 'POST',
    path: `/api/events/${evt.json.id}/tiers`,
    headers: { Authorization: `Bearer ${orgToken}` },
    body: { name: 'Single Seat', priceCents: 400_000, capacity: 1 },
  });
  await requestApi(server, {
    method: 'POST',
    path: `/api/events/${evt.json.id}/publish`,
    headers: { Authorization: `Bearer ${orgToken}` },
  });

  // Attendee 2 tries waitlist while seat available -> 409 NOT_SOLD_OUT
  const wlEarly = await requestApi(server, {
    method: 'POST',
    path: '/api/waitlist',
    headers: { Authorization: `Bearer ${att2Token}` },
    body: { tierId: tier.json.id, quantity: 1 },
  });
  assert.equal(wlEarly.statusCode, 409);
  assert.equal(wlEarly.json.error.code, 'NOT_SOLD_OUT');

  // Attendee 1 books & pays
  const b1 = await requestApi(server, {
    method: 'POST',
    path: '/api/bookings',
    headers: { Authorization: `Bearer ${att1Token}` },
    body: { tierId: tier.json.id, quantity: 1 },
  });
  await requestApi(server, {
    method: 'POST',
    path: `/api/bookings/${b1.json.reference}/pay`,
    headers: { Authorization: `Bearer ${att1Token}` },
    body: { shouldDecline: false },
  });

  // Attendee 2 joins waitlist
  const wlJoin = await requestApi(server, {
    method: 'POST',
    path: '/api/waitlist',
    headers: { Authorization: `Bearer ${att2Token}` },
    body: { tierId: tier.json.id, quantity: 1 },
  });
  assert.equal(wlJoin.statusCode, 201);
  assert.equal(wlJoin.json.position, 1);

  // Attendee 1 previews refund before cancelling
  const preview = await requestApi(server, {
    method: 'GET',
    path: `/api/bookings/${b1.json.reference}/refund-preview`,
    headers: { Authorization: `Bearer ${att1Token}` },
  });
  assert.equal(preview.statusCode, 200);
  assert.equal(preview.json.refundPercent, 100);
  assert.equal(preview.json.refundCents, 400_000);

  // Attendee 1 cancels -> 100% refunded, Attendee 2 offered seat
  const cancelRes = await requestApi(server, {
    method: 'POST',
    path: `/api/bookings/${b1.json.reference}/cancel`,
    headers: { Authorization: `Bearer ${att1Token}` },
  });
  assert.equal(cancelRes.statusCode, 200);
  assert.equal(cancelRes.json.status, 'refunded');
  assert.equal(cancelRes.json.refundCents, 400_000);

  // Attendee 2 sees offer on /api/waitlist/me and accepts it
  const wlMe = await requestApi(server, {
    method: 'GET',
    path: '/api/waitlist/me',
    headers: { Authorization: `Bearer ${att2Token}` },
  });
  assert.equal(wlMe.statusCode, 200);
  assert.equal(wlMe.json[0].status, 'offered');

  const acceptRes = await requestApi(server, {
    method: 'POST',
    path: `/api/waitlist/${wlJoin.json.id}/accept`,
    headers: { Authorization: `Bearer ${att2Token}` },
  });
  assert.equal(acceptRes.statusCode, 200);
  assert.equal(acceptRes.json.entry.status, 'accepted');
  assert.equal(acceptRes.json.booking.status, 'pending');
});
