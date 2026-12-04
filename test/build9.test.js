import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createQrPayload, verifyQrPayload } from '../src/lib/qrTicket.js';
import { DomainError } from '../src/domain/errors.js';
import { buildServer } from '../src/server.js';
import { createDatabaseConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

function requestApi(server, { method = 'GET', path: reqPath, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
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
          resolve({ statusCode: res.statusCode, headers: res.headers, body: raw, json });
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

test('Build 9 QR Ticket Unit: HMAC signing, verification, and forgery rejection', () => {
  const sampleBooking = {
    reference: '8M4KF79T',
    eventId: 'evt-1',
    tierId: 'tier-1',
    quantity: 2,
  };
  const secret = 'qr-unit-test-secret';
  const payload = createQrPayload(sampleBooking, { secret });
  assert.ok(payload.startsWith('TIXORA1.'));

  const decoded = verifyQrPayload(payload, { secret });
  assert.equal(decoded.ref, '8M4KF79T');
  assert.equal(decoded.eid, 'evt-1');
  assert.equal(decoded.tid, 'tier-1');
  assert.equal(decoded.qty, 2);

  // Tampered payload rejected
  const parts = payload.split('.');
  const tamperedBody = Buffer.from(
    JSON.stringify({ v: 1, ref: '8M4KF79T', eid: 'evt-1', tid: 'tier-1', qty: 99 })
  ).toString('base64url');
  assert.throws(
    () => verifyQrPayload(`${parts[0]}.${tamperedBody}.${parts[2]}`, { secret }),
    (err) => err instanceof DomainError && err.code === 'INVALID_TICKET'
  );

  // Wrong secret or malformed rejected
  assert.throws(
    () => verifyQrPayload(payload, { secret: 'wrong-secret' }),
    (err) => err instanceof DomainError && err.code === 'INVALID_TICKET'
  );
  assert.throws(
    () => verifyQrPayload('forged-random-string', { secret }),
    (err) => err instanceof DomainError && err.code === 'INVALID_TICKET'
  );
});

test('Build 9 Integration: Door QR Check-In, Staff Assignment, Repeat/Concurrent Rejection, Security Headers, & CI', async (t) => {
  const db = createDatabaseConnection(':memory:');
  const repo = createSqliteRepository(db);
  const server = buildServer({ repo, maxBodyBytes: 16 * 1024 });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  // Create accounts: Organizer, Attendee, Assigned Staff, Unassigned Staff
  const orgRes = await requestApi(server, {
    method: 'POST',
    path: '/api/auth/signup',
    body: { email: 'org.b9@example.com', password: 'Password123!', role: 'organizer' },
  });
  const orgToken = orgRes.json.token;

  const attRes = await requestApi(server, {
    method: 'POST',
    path: '/api/auth/signup',
    body: { email: 'att.b9@example.com', password: 'Password123!', role: 'attendee' },
  });
  const attToken = attRes.json.token;

  const staffAssignedRes = await requestApi(server, {
    method: 'POST',
    path: '/api/auth/signup',
    body: { email: 'staff.gate1@example.com', password: 'Password123!', role: 'staff' },
  });
  const staffAssignedToken = staffAssignedRes.json.token;

  const staffOtherRes = await requestApi(server, {
    method: 'POST',
    path: '/api/auth/signup',
    body: { email: 'staff.gate2@example.com', password: 'Password123!', role: 'staff' },
  });
  const staffOtherToken = staffOtherRes.json.token;

  // Organizer creates & publishes event + assigns staff.gate1
  const evtRes = await requestApi(server, {
    method: 'POST',
    path: '/api/events',
    headers: { Authorization: `Bearer ${orgToken}` },
    body: { title: 'Tixora Door Gala', city: 'Lagos', venue: 'Landmark', startsAt: '2027-08-01T18:00:00Z' },
  });
  const eventId = evtRes.json.id;

  const tierRes = await requestApi(server, {
    method: 'POST',
    path: `/api/events/${eventId}/tiers`,
    headers: { Authorization: `Bearer ${orgToken}` },
    body: { name: 'Standard', priceCents: 250_000, capacity: 20 },
  });
  const tierId = tierRes.json.id;

  await requestApi(server, {
    method: 'POST',
    path: `/api/events/${eventId}/publish`,
    headers: { Authorization: `Bearer ${orgToken}` },
  });

  // Assigning non-staff email fails with VALIDATION
  const badAssign = await requestApi(server, {
    method: 'POST',
    path: `/api/organizer/events/${eventId}/staff`,
    headers: { Authorization: `Bearer ${orgToken}` },
    body: { email: 'att.b9@example.com' },
  });
  assert.equal(badAssign.statusCode, 400);
  assert.equal(badAssign.json.error.code, 'VALIDATION');

  // Assigning staff.gate1 succeeds
  const assignRes = await requestApi(server, {
    method: 'POST',
    path: `/api/organizer/events/${eventId}/staff`,
    headers: { Authorization: `Bearer ${orgToken}` },
    body: { email: 'staff.gate1@example.com' },
  });
  assert.equal(assignRes.statusCode, 201);

  // Assigned staff sees event in /api/staff/events; unassigned staff sees empty list
  const assignedEvents = await requestApi(server, {
    method: 'GET',
    path: '/api/staff/events',
    headers: { Authorization: `Bearer ${staffAssignedToken}` },
  });
  assert.equal(assignedEvents.statusCode, 200);
  assert.equal(assignedEvents.json.length, 1);
  assert.equal(assignedEvents.json[0].id, eventId);

  const unassignedEvents = await requestApi(server, {
    method: 'GET',
    path: '/api/staff/events',
    headers: { Authorization: `Bearer ${staffOtherToken}` },
  });
  assert.equal(unassignedEvents.statusCode, 200);
  assert.equal(unassignedEvents.json.length, 0);

  // Attendee books & pays -> receives signed qrPayload
  const pendingBooking = await requestApi(server, {
    method: 'POST',
    path: '/api/bookings',
    headers: { Authorization: `Bearer ${attToken}` },
    body: { tierId, quantity: 2 },
  });
  assert.equal(pendingBooking.statusCode, 201);

  // Scanning unpaid booking (using internally forged/signed payload) rejected with INVALID_TRANSITION
  const unpaidQr = createQrPayload(pendingBooking.json);
  const unpaidScan = await requestApi(server, {
    method: 'POST',
    path: '/api/checkin/scan',
    headers: { Authorization: `Bearer ${staffAssignedToken}` },
    body: { qrPayload: unpaidQr },
  });
  assert.equal(unpaidScan.statusCode, 409);
  assert.equal(unpaidScan.json.error.code, 'INVALID_TRANSITION');

  // Attendee pays
  const paidRes = await requestApi(server, {
    method: 'POST',
    path: `/api/bookings/${pendingBooking.json.reference}/pay`,
    headers: { Authorization: `Bearer ${attToken}` },
    body: { shouldDecline: false },
  });
  assert.equal(paidRes.statusCode, 200);
  const validQr = paidRes.json.booking.qrPayload;
  assert.ok(validQr && validQr.startsWith('TIXORA1.'));

  // Non-staff (attendee / organizer) cannot call /api/checkin/scan -> 403 FORBIDDEN
  const attScan = await requestApi(server, {
    method: 'POST',
    path: '/api/checkin/scan',
    headers: { Authorization: `Bearer ${attToken}` },
    body: { qrPayload: validQr },
  });
  assert.equal(attScan.statusCode, 403);
  assert.equal(attScan.json.error.code, 'FORBIDDEN');

  // Unassigned staff cannot check in tickets for this event -> 403 FORBIDDEN
  const unassignedScan = await requestApi(server, {
    method: 'POST',
    path: '/api/checkin/scan',
    headers: { Authorization: `Bearer ${staffOtherToken}` },
    body: { qrPayload: validQr },
  });
  assert.equal(unassignedScan.statusCode, 403);
  assert.equal(unassignedScan.json.error.code, 'FORBIDDEN');

  // Forged QR payload rejected with 400 INVALID_TICKET
  const forgedScan = await requestApi(server, {
    method: 'POST',
    path: '/api/checkin/scan',
    headers: { Authorization: `Bearer ${staffAssignedToken}` },
    body: { qrPayload: 'TIXORA1.fake.sig' },
  });
  assert.equal(forgedScan.statusCode, 400);
  assert.equal(forgedScan.json.error.code, 'INVALID_TICKET');

  // Concurrent door scans at 2 gates: ONLY ONE succeeds, the other gets ALREADY_CHECKED_IN
  const [scan1, scan2] = await Promise.all([
    requestApi(server, {
      method: 'POST',
      path: '/api/checkin/scan',
      headers: { Authorization: `Bearer ${staffAssignedToken}` },
      body: { qrPayload: validQr },
    }),
    requestApi(server, {
      method: 'POST',
      path: '/api/checkin/scan',
      headers: { Authorization: `Bearer ${staffAssignedToken}` },
      body: { qrPayload: validQr },
    }),
  ]);
  const statuses = [scan1.statusCode, scan2.statusCode].sort();
  assert.deepEqual(statuses, [200, 409]);
  const rejectedScan = scan1.statusCode === 409 ? scan1 : scan2;
  assert.equal(rejectedScan.json.error.code, 'ALREADY_CHECKED_IN');

  // Subsequent scan also rejected with ALREADY_CHECKED_IN
  const repeatScan = await requestApi(server, {
    method: 'POST',
    path: '/api/checkin/scan',
    headers: { Authorization: `Bearer ${staffAssignedToken}` },
    body: { qrPayload: validQr },
  });
  assert.equal(repeatScan.statusCode, 409);
  assert.equal(repeatScan.json.error.code, 'ALREADY_CHECKED_IN');

  // Security headers present on responses & oversized JSON payload rejected with 413
  const health = await requestApi(server, { method: 'GET', path: '/health' });
  assert.equal(health.headers['x-content-type-options'], 'nosniff');
  assert.equal(health.headers['x-frame-options'], 'DENY');

  const hugeBody = JSON.stringify({ junk: 'a'.repeat(20 * 1024) });
  const oversized = await requestApi(server, {
    method: 'POST',
    path: '/api/auth/login',
    body: hugeBody,
  });
  assert.equal(oversized.statusCode, 413);
  assert.equal(oversized.json.error.code, 'PAYLOAD_TOO_LARGE');

  // Verify GitHub Actions CI workflow exists (S16)
  const ciPath = fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url));
  assert.ok(fs.existsSync(ciPath), '.github/workflows/ci.yml must exist');
  const ciContent = fs.readFileSync(ciPath, 'utf-8');
  assert.ok(ciContent.includes('npm test'));
});
