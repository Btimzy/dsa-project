import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createDatabaseConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { buildServer } from '../src/server.js';
import { CATALOG_EVENTS, seedDatabase } from '../scripts/seed.js';
import { ApiError, createBooking, getEvent, listEvents, setApiBaseUrl, signup } from '../public/js/api.js';
import { clearSession } from '../public/js/session.js';

function requestHttp(server, pathname) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request({ hostname: '127.0.0.1', port, path: pathname, method: 'GET' }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          contentType: res.headers['content-type'] || '',
          body: Buffer.concat(chunks).toString('utf-8'),
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

test('Catalog Expansion: Idempotent seed, categories, SVG assets, search/filter/sort, and booking rules', async (t) => {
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

  // 1. Seed once and seed twice -> exact count, 0 duplicates
  const firstSeed = await seedDatabase(db);
  assert.equal(firstSeed.eventCount, CATALOG_EVENTS.length);
  assert.equal(firstSeed.createdCount, CATALOG_EVENTS.length);
  assert.ok(CATALOG_EVENTS.length >= 15 && CATALOG_EVENTS.length <= 20);

  const secondSeed = await seedDatabase(db);
  assert.equal(secondSeed.eventCount, CATALOG_EVENTS.length);
  assert.equal(secondSeed.createdCount, 0);

  // 2. Verify all 7 categories and 7 cities are represented with future 2027 dates
  const allPublished = await listEvents({}, 'date');
  assert.equal(allPublished.length, CATALOG_EVENTS.length);

  const categories = new Set(allPublished.map((e) => e.category));
  const expectedCategories = [
    'Music & Entertainment',
    'Technology & Innovation',
    'Business & Entrepreneurship',
    'Education & Learning',
    'Sports & Fitness',
    'Food & Lifestyle',
    'Arts & Culture',
  ];
  for (const cat of expectedCategories) {
    assert.ok(categories.has(cat), `Missing category ${cat}`);
  }

  const cities = new Set(allPublished.map((e) => e.city));
  for (const city of ['Lagos', 'Abuja', 'Port Harcourt', 'Ibadan', 'Enugu', 'Kaduna', 'Jos']) {
    assert.ok(cities.has(city), `Missing city ${city}`);
  }

  const referenceNow = new Date('2026-12-06T00:00:00Z').getTime();
  for (const evt of allPublished) {
    assert.ok(evt.description.length > 20, `Missing rich description on ${evt.title}`);
    assert.ok(evt.imageUrl.startsWith('images/events/'), `Missing cover path on ${evt.title}`);
    assert.ok(new Date(evt.startsAt).getTime() > referenceNow, `Event ${evt.title} must be in the future`);
    assert.ok(evt.endsAt && new Date(evt.endsAt).getTime() > new Date(evt.startsAt).getTime());

    // Static SVG cover asset exists & serves 200 image/svg+xml
    const publicRoot = fileURLToPath(new URL('../public', import.meta.url));
    const diskPath = path.resolve(publicRoot, evt.imageUrl);
    assert.ok(fs.existsSync(diskPath), `Missing SVG asset file: ${diskPath}`);
    const assetRes = await requestHttp(server, `/${evt.imageUrl}`);
    assert.equal(assetRes.statusCode, 200);
    assert.ok(assetRes.contentType.includes('image/svg+xml'));
  }

  // Fallback cover serves cleanly too
  const fallbackRes = await requestHttp(server, '/images/events/default-event.svg');
  assert.equal(fallbackRes.statusCode, 200);
  assert.ok(fallbackRes.contentType.includes('image/svg+xml'));

  // 3. Category filter, city filter, keyword search, price/availability sorting, and empty state
  const musicEvents = await listEvents({ category: 'music & entertainment' }, 'date');
  assert.equal(musicEvents.length, 3);
  assert.ok(musicEvents.every((e) => e.category === 'Music & Entertainment'));

  const keywordEvents = await listEvents({ q: 'Afrobeats' }, 'date');
  assert.equal(keywordEvents.length, 1);
  assert.equal(keywordEvents[0].title, 'Afrobeats Night Experience');

  const lagosSortedByPrice = await listEvents({ city: 'Lagos' }, 'price');
  assert.ok(lagosSortedByPrice.length >= 4);
  for (let i = 1; i < lagosSortedByPrice.length; i += 1) {
    assert.ok(lagosSortedByPrice[i - 1].minPriceCents <= lagosSortedByPrice[i].minPriceCents);
  }

  const emptySearch = await listEvents({ q: 'nonexistent-event-xyz-999' }, 'date');
  assert.deepEqual(emptySearch, []);

  // 4. Event detail page data & sold-out tier protection
  const lagosTech = allPublished.find((e) => e.title === 'Lagos Tech Fest 2027');
  assert.ok(lagosTech);
  const detail = await getEvent(lagosTech.id);
  assert.equal(detail.category, 'Technology & Innovation');
  assert.equal(detail.organizerEmail, 'organizer@lagostech.com');
  assert.ok(detail.tiers.length === 3);

  const soldOutTier = detail.tiers.find((tier) => tier.seatsLeft === 0);
  assert.ok(soldOutTier, 'Expected Early Bird tier to be sold out for waitlist showcase');

  await signup({
    email: 'catalog.tester@example.com',
    password: 'Password123!',
    role: 'attendee',
  });

  await assert.rejects(
    () => createBooking(soldOutTier.id, 1),
    (err) => err instanceof ApiError && err.code === 'SOLD_OUT'
  );

  // 5. Validation rejects unsafe imageUrl schemes and inverted endsAt
  await assert.rejects(
    () =>
      server.eventService.createEvent('org_001', {
        title: 'Bad Image Event',
        city: 'Lagos',
        startsAt: '2027-08-01T10:00:00Z',
        imageUrl: 'javascript:alert(1)',
      }),
    (err) => err.code === 'VALIDATION'
  );

  await assert.rejects(
    () =>
      server.eventService.createEvent('org_001', {
        title: 'Inverted Date Event',
        city: 'Lagos',
        startsAt: '2027-08-01T15:00:00Z',
        endsAt: '2027-08-01T12:00:00Z',
      }),
    (err) => err.code === 'VALIDATION'
  );

  // 6. Frontend static safety check: no innerHTML assignments and discovery UI headings present
  const publicDir = fileURLToPath(new URL('../public', import.meta.url));
  const indexHtml = fs.readFileSync(path.resolve(publicDir, 'index.html'), 'utf-8');
  const homeJs = fs.readFileSync(path.resolve(publicDir, 'js/pages/home.js'), 'utf-8');
  const eventJs = fs.readFileSync(path.resolve(publicDir, 'js/pages/event.js'), 'utf-8');
  assert.ok(indexHtml.includes('Find Your Next Unforgettable Experience.'));
  assert.ok(indexHtml.includes('Browse by Category'));
  assert.ok(indexHtml.includes('Featured Events'));
  assert.equal(/\.innerHTML\s*=/.test(homeJs), false);
  assert.equal(/\.innerHTML\s*=/.test(eventJs), false);
});
