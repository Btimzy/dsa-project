import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { formatMoney, formatDate } from '../public/js/ui.js';
import { resetMockData, getMockState } from '../public/js/mockData.js';
import {
  listEvents,
  getEvent,
  createBooking,
  pay,
  cancelBooking,
  getBooking,
  ApiError,
} from '../public/js/api.js';
import { buildServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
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

test('Build 6 - Frontend, Mock API, and UI Formatting', async (t) => {
  t.beforeEach(() => {
    resetMockData();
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

  await t.test('S05 Mock API: listEvents with filtering and sorting', async () => {
    // 1. List all events
    const all = await listEvents();
    assert.ok(all.length >= 4);

    // 2. Filter by search query
    const searchMatch = await listEvents({ q: 'Tech Fest' });
    assert.equal(searchMatch.length, 1);
    assert.equal(searchMatch[0].id, 'evt-lagos-tech-fest');

    // 3. Filter by city
    const abuja = await listEvents({ city: 'Abuja' });
    assert.equal(abuja.length, 1);
    assert.equal(abuja[0].city, 'Abuja');

    // 4. Filter by max price (kobo)
    const cheap = await listEvents({ maxPriceCents: 150000 }); // <= ₦1,500
    assert.ok(cheap.length > 0);
    for (const evt of cheap) {
      assert.ok(evt.minPriceCents <= 150000);
    }

    // 5. Sort by price
    const byPrice = await listEvents({}, 'price');
    for (let i = 0; i < byPrice.length - 1; i++) {
      assert.ok((byPrice[i].minPriceCents ?? 0) <= (byPrice[i + 1].minPriceCents ?? 0));
    }

    // 6. Sort by availability
    const byAvail = await listEvents({}, 'availability');
    for (let i = 0; i < byAvail.length - 1; i++) {
      assert.ok(byAvail[i].seatsLeft >= byAvail[i + 1].seatsLeft);
    }
  });

  await t.test('S06 Mock API: getEvent returns event details and ticket tiers with seatsLeft', async () => {
    const evt = await getEvent('evt-lagos-tech-fest');
    assert.equal(evt.id, 'evt-lagos-tech-fest');
    assert.ok(Array.isArray(evt.tiers));
    assert.ok(evt.tiers.length >= 3);

    // Check sold out tier
    const earlyBird = evt.tiers.find((t) => t.id === 'tier-ltf-early-bird');
    assert.ok(earlyBird);
    assert.equal(earlyBird.sold, earlyBird.capacity);
    assert.equal(earlyBird.seatsLeft, 0);

    // Check non-existent event
    await assert.rejects(
      () => getEvent('invalid-event-id'),
      (err) => err instanceof ApiError && err.code === 'NOT_FOUND'
    );
  });

  await t.test('S06 Mock API: createBooking enforces capacity and quantity limits (max 10, cannot exceed seatsLeft)', async () => {
    // 1. Quantity > 10 rejected
    await assert.rejects(
      () => createBooking('tier-ltf-general', 11),
      (err) => err instanceof ApiError && err.code === 'VALIDATION'
    );

    // 2. Quantity < 1 rejected
    await assert.rejects(
      () => createBooking('tier-ltf-general', 0),
      (err) => err instanceof ApiError && err.code === 'VALIDATION'
    );

    // 3. Booking sold out tier rejected
    await assert.rejects(
      () => createBooking('tier-ltf-early-bird', 1),
      (err) => err instanceof ApiError && err.code === 'SOLD_OUT'
    );

    // 4. Booking tier with 2 seats left: requesting 3 rejected
    await assert.rejects(
      () => createBooking('tier-ltf-vip', 3),
      (err) => err instanceof ApiError && err.code === 'SOLD_OUT'
    );

    // 5. Booking tier with 2 seats left: requesting 2 succeeds
    const booking = await createBooking('tier-ltf-vip', 2);
    assert.ok(booking.reference);
    assert.equal(booking.quantity, 2);
    assert.equal(booking.status, 'pending');
    assert.equal(booking.amountCents, 3000000);

    // VIP tier is now sold out
    const updatedEvt = await getEvent('evt-lagos-tech-fest');
    const vipTier = updatedEvt.tiers.find((t) => t.id === 'tier-ltf-vip');
    assert.equal(vipTier.seatsLeft, 0);

    // Subsequent booking rejected as sold out
    await assert.rejects(
      () => createBooking('tier-ltf-vip', 1),
      (err) => err instanceof ApiError && err.code === 'SOLD_OUT'
    );
  });

  await t.test('S07 Mock API: Mock payment handling, card decline retry, and cancellation', async () => {
    const booking = await createBooking('tier-ltf-general', 2);
    assert.equal(booking.status, 'pending');

    // 1. Payment declined
    await assert.rejects(
      () => pay(booking.reference, { shouldDecline: true, declineReason: 'Insufficient funds' }),
      (err) => err instanceof ApiError && err.code === 'PAYMENT_DECLINED'
    );

    // Booking remains pending so user can retry
    const pendingBooking = await getBooking(booking.reference);
    assert.equal(pendingBooking.status, 'pending');

    // 2. Retry with successful payment
    const paidResult = await pay(booking.reference, { shouldDecline: false });
    assert.equal(paidResult.booking.status, 'paid');
    assert.equal(paidResult.payment.success, true);
    assert.ok(paidResult.payment.transactionId);

    // 3. Paying again throws INVALID_TRANSITION
    await assert.rejects(
      () => pay(booking.reference, { shouldDecline: false }),
      (err) => err instanceof ApiError && err.code === 'INVALID_TRANSITION'
    );
  });

  await t.test('Build 6 API: Cancel unpaid booking releases seats', async () => {
    const initialEvt = await getEvent('evt-lagos-tech-fest');
    const generalTierInitial = initialEvt.tiers.find((t) => t.id === 'tier-ltf-general');
    const initialSeats = generalTierInitial.seatsLeft;

    const booking = await createBooking('tier-ltf-general', 3);
    const midEvt = await getEvent('evt-lagos-tech-fest');
    assert.equal(
      midEvt.tiers.find((t) => t.id === 'tier-ltf-general').seatsLeft,
      initialSeats - 3
    );

    // Cancel booking releases the 3 seats
    const cancelled = await cancelBooking(booking.reference);
    assert.equal(cancelled.status, 'cancelled');

    const finalEvt = await getEvent('evt-lagos-tech-fest');
    assert.equal(
      finalEvt.tiers.find((t) => t.id === 'tier-ltf-general').seatsLeft,
      initialSeats
    );
  });

  await t.test('Build 6 Static Server: Serves index.html, event.html, css, and js modules', async () => {
    const repo = createMemoryRepository();
    const paymentGateway = createMockPaymentGateway();
    const server = buildServer({ repo, paymentGateway });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      // 1. Root index.html
      const rootRes = await requestStatic(server, '/');
      assert.equal(rootRes.statusCode, 200);
      assert.ok(rootRes.contentType.includes('text/html'));
      assert.ok(rootRes.body.includes('Discover Upcoming Events'));

      // 2. event.html
      const eventRes = await requestStatic(server, '/event.html');
      assert.equal(eventRes.statusCode, 200);
      assert.ok(eventRes.contentType.includes('text/html'));
      assert.ok(eventRes.body.includes('Select a Ticket Tier'));

      // 3. CSS styles
      const cssRes = await requestStatic(server, '/css/styles.css');
      assert.equal(cssRes.statusCode, 200);
      assert.ok(cssRes.contentType.includes('text/css'));

      // 4. JS modules
      const uiJsRes = await requestStatic(server, '/js/ui.js');
      assert.equal(uiJsRes.statusCode, 200);
      assert.ok(uiJsRes.contentType.includes('application/javascript'));

      const apiJsRes = await requestStatic(server, '/js/api.js');
      assert.equal(apiJsRes.statusCode, 200);

      const homeJsRes = await requestStatic(server, '/js/pages/home.js');
      assert.equal(homeJsRes.statusCode, 200);

      const eventJsRes = await requestStatic(server, '/js/pages/event.js');
      assert.equal(eventJsRes.statusCode, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
