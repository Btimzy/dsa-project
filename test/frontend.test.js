import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { formatMoney, formatDate, secondsRemainingUntil, formatCountdown } from '../public/js/ui.js';
import { clearSession, getSessionUser, getToken } from '../public/js/session.js';
import {
  setApiBaseUrl,
  signup,
  login,
  logout,
  getCurrentUser,
  createEvent,
  updateEvent,
  addTier,
  publishEvent,
  unpublishEvent,
  listOrganizerEvents,
  listEventBookings,
  listEvents,
  getEvent,
  createBooking,
  listMyBookings,
  getRefundPreview,
  pay,
  cancelBooking,
  joinWaitlist,
  listMyWaitlist,
  acceptWaitlistOffer,
  ApiError,
} from '../public/js/api.js';
import { buildServer } from '../src/server.js';
import { createDatabaseConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

function requestStatic(server, pathname) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: pathname,
        method: 'GET',
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            contentType: res.headers['content-type'],
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('Build 6 & 7 - Connected Frontend API Client, UI Formatters, and Static Pages', async (t) => {
  const db = createDatabaseConnection(':memory:');
  const repo = createSqliteRepository(db);
  const paymentGateway = createMockPaymentGateway();
  const server = buildServer({ repo, paymentGateway });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  setApiBaseUrl(`http://127.0.0.1:${port}`);

  t.after(async () => {
    clearSession();
    setApiBaseUrl('');
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  t.beforeEach(() => {
    clearSession();
  });

  await t.test('Rule: formatMoney formats whole cents (kobo) correctly (250000 -> ₦2,500)', () => {
    assert.equal(formatMoney(250000), '₦2,500');
    assert.equal(formatMoney(500000), '₦5,000');
    assert.equal(formatMoney(1500000), '₦15,000');
    assert.equal(formatMoney(0), '₦0');
    assert.equal(formatMoney(250050), '₦2,500.50');
  });

  await t.test('Rule: formatDate formats ISO date string into readable date', () => {
    const formatted = formatDate('2026-11-20T18:00:00.000Z');
    assert.ok(formatted.includes('2026'));
    assert.ok(formatted.includes('Nov'));
  });

  await t.test('Rule: secondsRemainingUntil and formatCountdown derive countdown strictly from server expiresAt', () => {
    const now = new Date('2027-01-01T12:00:00.000Z').getTime();
    assert.equal(secondsRemainingUntil('2027-01-01T12:05:09.000Z', now), 309);
    assert.equal(secondsRemainingUntil('2027-01-01T11:59:00.000Z', now), 0);
    assert.equal(formatCountdown(309), '05:09');
    assert.equal(formatCountdown(0), '00:00');
  });

  await t.test('Connected Flow: Organizer creates, tiers, edits, publishes; Attendee browses, books, pays (with decline retry)', async () => {
    // 1. Organizer signs up through frontend api.js
    const orgSignup = await signup({
      email: 'organizer.connected@example.com',
      password: 'Password123!',
      role: 'organizer',
    });
    assert.equal(orgSignup.user.role, 'organizer');
    assert.equal(getToken(), orgSignup.token);
    assert.equal(getSessionUser().email, 'organizer.connected@example.com');

    // 2. Organizer creates draft event and verifies it's not yet public
    const evt = await createEvent({
      title: 'Lagos Tech Fest 2027',
      city: 'Lagos',
      venue: 'Landmark Centre',
      startsAt: '2027-12-20T18:00:00Z',
    });
    assert.equal(evt.status, 'draft');

    const publicBefore = await listEvents();
    assert.equal(publicBefore.length, 0);

    // 3. Organizer edits event and adds tiers (including a low-capacity VIP tier)
    const edited = await updateEvent(evt.id, { venue: 'Landmark Centre, VI' });
    assert.equal(edited.venue, 'Landmark Centre, VI');

    const generalTier = await addTier(evt.id, {
      name: 'General Admission',
      priceCents: 500_000,
      capacity: 50,
    });
    const vipTier = await addTier(evt.id, {
      name: 'VIP Pass',
      priceCents: 1_500_000,
      capacity: 2,
    });

    // 4. Organizer publishes event -> appears in listEvents & getEvent
    const published = await publishEvent(evt.id);
    assert.equal(published.status, 'published');

    const orgList = await listOrganizerEvents();
    assert.equal(orgList.length, 1);
    assert.equal(orgList[0].tiers.length, 2);

    // Log out organizer
    logout();
    assert.equal(getToken(), null);

    // 5. Public visitor searches and views event
    const searchRes = await listEvents({ q: 'Tech Fest', city: 'Lagos', maxPriceCents: 600_000 }, 'price');
    assert.equal(searchRes.length, 1);
    assert.equal(searchRes[0].id, evt.id);

    const evtDetail = await getEvent(evt.id);
    assert.equal(evtDetail.tiers.length, 2);
    assert.equal(evtDetail.tiers.find((x) => x.id === vipTier.id).seatsLeft, 2);

    // 6. Unauthenticated createBooking fails with UNAUTHENTICATED
    await assert.rejects(
      () => createBooking(generalTier.id, 1),
      (err) => err instanceof ApiError && err.code === 'UNAUTHENTICATED'
    );

    // 7. Attendee 1 signs up and verifies session via getCurrentUser
    await signup({
      email: 'attendee.connected@example.com',
      password: 'Password123!',
      role: 'attendee',
    });
    const me = await getCurrentUser();
    assert.equal(me.role, 'attendee');

    // 8. Attendee 1 books VIP (2 left) -> requesting 3 rejected SOLD_OUT, requesting 2 succeeds
    await assert.rejects(
      () => createBooking(vipTier.id, 3),
      (err) => err instanceof ApiError && err.code === 'SOLD_OUT'
    );

    const vipBooking = await createBooking(vipTier.id, 2);
    assert.equal(vipBooking.status, 'pending');
    assert.ok(vipBooking.expiresAt);
    assert.equal(vipBooking.amountCents, 3_000_000);

    // VIP tier now has 0 seats left
    const evtAfterBook = await getEvent(evt.id);
    assert.equal(evtAfterBook.tiers.find((x) => x.id === vipTier.id).seatsLeft, 0);

    // 9. Payment decline leaves booking pending, retry succeeds
    await assert.rejects(
      () => pay(vipBooking.reference, { shouldDecline: true, declineReason: 'Insufficient funds' }),
      (err) => err instanceof ApiError && err.code === 'PAYMENT_DECLINED'
    );

    const paidResult = await pay(vipBooking.reference, { shouldDecline: false });
    assert.equal(paidResult.booking.status, 'paid');

    // 10. Attendee 1 sees booking in listMyBookings and checks refund preview
    const myBookings = await listMyBookings();
    assert.equal(myBookings.length, 1);
    assert.equal(myBookings[0].reference, vipBooking.reference);

    const preview = await getRefundPreview(vipBooking.reference);
    assert.equal(preview.refundPercent, 100);
    assert.equal(preview.refundCents, 3_000_000);

    // 11. Attendee 2 joins waitlist on sold-out VIP tier, Attendee 1 cancels, Attendee 2 gets & accepts offer
    logout();
    await signup({
      email: 'waiter.connected@example.com',
      password: 'Password123!',
      role: 'attendee',
    });
    const wlEntry = await joinWaitlist(vipTier.id, 2);
    assert.equal(wlEntry.position, 1);

    logout();
    await login({ email: 'attendee.connected@example.com', password: 'Password123!' });
    const refundedVip = await cancelBooking(vipBooking.reference);
    assert.equal(refundedVip.status, 'refunded');

    logout();
    await login({ email: 'waiter.connected@example.com', password: 'Password123!' });
    const myWaitlist = await listMyWaitlist();
    assert.equal(myWaitlist.length, 1);
    assert.equal(myWaitlist[0].status, 'offered');
    const claimed = await acceptWaitlistOffer(wlEntry.id);
    assert.equal(claimed.entry.status, 'accepted');
    assert.equal(claimed.booking.status, 'pending');

    // 12. Organizer logs back in, sees event bookings, and can unpublish event
    logout();
    await login({ email: 'organizer.connected@example.com', password: 'Password123!' });
    const eventBookings = await listEventBookings(evt.id);
    assert.equal(eventBookings.length, 2);

    const unpublished = await unpublishEvent(evt.id);
    assert.equal(unpublished.status, 'draft');
    assert.equal((await listEvents()).length, 0);
  });

  await t.test('Build 7 & 8 Static Server: Serves Tixora HTML pages, CSS, and JS modules', async () => {
    const paths = [
      { path: '/', type: 'text/html', match: 'Tixora' },
      { path: '/event.html', type: 'text/html', match: 'Select a Ticket Tier' },
      { path: '/login.html', type: 'text/html', match: 'Create an account' },
      { path: '/tickets.html', type: 'text/html', match: 'My Waitlist' },
      { path: '/organizer.html', type: 'text/html', match: 'Organizer Dashboard' },
      { path: '/staff.html', type: 'text/html', match: 'Door Check-In Scanner' },
      { path: '/css/styles.css', type: 'text/css' },
      { path: '/js/ui.js', type: 'application/javascript' },
      { path: '/js/session.js', type: 'application/javascript' },
      { path: '/js/api.js', type: 'application/javascript' },
      { path: '/js/pages/home.js', type: 'application/javascript' },
      { path: '/js/pages/event.js', type: 'application/javascript' },
      { path: '/js/pages/login.js', type: 'application/javascript' },
      { path: '/js/pages/tickets.js', type: 'application/javascript' },
      { path: '/js/pages/organizer.js', type: 'application/javascript' },
      { path: '/js/pages/staff.js', type: 'application/javascript' },
    ];

    for (const item of paths) {
      const res = await requestStatic(server, item.path);
      assert.equal(res.statusCode, 200, `Expected 200 for ${item.path}`);
      assert.ok(res.contentType.includes(item.type), `Expected ${item.type} for ${item.path}`);
      if (item.match) {
        assert.ok(res.body.includes(item.match), `Expected "${item.match}" in ${item.path}`);
      }
    }
  });
});
