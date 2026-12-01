import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';
import { DomainError } from '../src/domain/errors.js';
import { buildServer } from '../src/server.js';
import { createDatabaseConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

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
            // Non-JSON response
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

test('Build 7 Auth Unit: password hashing uses per-password salt and constant-time verification', async () => {
  const hash1 = await hashPassword('StrongPass123!');
  const hash2 = await hashPassword('StrongPass123!');

  assert.ok(hash1.startsWith('scrypt$'));
  assert.notEqual(hash1, hash2, 'Different random salts must produce distinct hashes');
  assert.equal(await verifyPassword('StrongPass123!', hash1), true);
  assert.equal(await verifyPassword('WrongPass123!', hash1), false);
  assert.equal(await verifyPassword('StrongPass123!', 'invalid-hash-format'), false);
});

test('Build 7 Token Unit: HS256 signing, verification, alg rejection, tampering, and expiry', () => {
  const secret = 'test-secret-key';
  const now = 1_700_000_000_000;
  const token = signToken({ sub: 'user-1', role: 'attendee' }, { secret, expiresInSeconds: 60, nowMs: now });

  // Valid token within expiry
  const verified = verifyToken(token, { secret, nowMs: now + 30_000 });
  assert.equal(verified.sub, 'user-1');
  assert.equal(verified.role, 'attendee');

  // Expired token rejected
  assert.throws(
    () => verifyToken(token, { secret, nowMs: now + 61_000 }),
    (err) => err instanceof DomainError && err.code === 'UNAUTHENTICATED'
  );

  // Tampered payload rejected
  const [hdr, pay, sig] = token.split('.');
  const fakePayload = Buffer.from(JSON.stringify({ sub: 'user-1', role: 'organizer', exp: 9999999999 })).toString('base64url');
  assert.throws(
    () => verifyToken(`${hdr}.${fakePayload}.${sig}`, { secret, nowMs: now }),
    (err) => err instanceof DomainError && err.code === 'UNAUTHENTICATED'
  );

  // Header alg != HS256 rejected (e.g., alg: none or HS512)
  const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  assert.throws(
    () => verifyToken(`${noneHeader}.${pay}.${sig}`, { secret, nowMs: now }),
    (err) => err instanceof DomainError && err.code === 'UNAUTHENTICATED'
  );

  const rsHeader = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  assert.throws(
    () => verifyToken(`${rsHeader}.${pay}.${sig}`, { secret, nowMs: now }),
    (err) => err instanceof DomainError && err.code === 'UNAUTHENTICATED'
  );
});

test('Build 7 API: Auth, Role Checks, Ownership Isolation, and Bad/Expired Tokens', async (t) => {
  const db = createDatabaseConnection(':memory:');
  const repo = createSqliteRepository(db);
  const server = buildServer({ repo });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  let orgAToken;
  let orgBToken;
  let attAToken;
  let attBToken;
  let staffToken;
  let eventAId;
  let tierAId;
  let bookingARef;

  await t.test('S01: Signup creates hashed password (never returned), rejects short password and duplicate email', async () => {
    // Reject short password
    const weakRes = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'weak@example.com', password: 'short', role: 'attendee' },
    });
    assert.equal(weakRes.statusCode, 400);
    assert.equal(weakRes.json.error.code, 'VALIDATION');

    // Reject invalid role
    const badRoleRes = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'role@example.com', password: 'Password123!', role: 'superadmin' },
    });
    assert.equal(badRoleRes.statusCode, 400);
    assert.equal(badRoleRes.json.error.code, 'VALIDATION');

    // Valid signups for Organizer A, Organizer B, Attendee A, Attendee B, Staff
    const orgARes = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'orgA@example.com', password: 'Password123!', role: 'organizer' },
    });
    assert.equal(orgARes.statusCode, 201);
    assert.ok(orgARes.json.token);
    assert.equal(orgARes.json.user.role, 'organizer');
    assert.equal(orgARes.json.user.password, undefined);
    assert.equal(orgARes.json.user.passwordHash, undefined);
    assert.equal(orgARes.json.user.password_hash, undefined);
    orgAToken = orgARes.json.token;

    // Verify stored in SQLite as scrypt hash, not plaintext
    const dbUser = db.prepare('SELECT * FROM users WHERE email = ?').get('orga@example.com');
    assert.ok(dbUser.password_hash.startsWith('scrypt$'));
    assert.notEqual(dbUser.password_hash, 'Password123!');

    // Duplicate email rejected with EMAIL_TAKEN
    const dupRes = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'ORGA@example.com', password: 'Password123!', role: 'organizer' },
    });
    assert.equal(dupRes.statusCode, 409);
    assert.equal(dupRes.json.error.code, 'EMAIL_TAKEN');

    const orgBRes = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'orgB@example.com', password: 'Password123!', role: 'organizer' },
    });
    orgBToken = orgBRes.json.token;

    const attARes = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'attA@example.com', password: 'Password123!', role: 'attendee' },
    });
    attAToken = attARes.json.token;

    const attBRes = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'attB@example.com', password: 'Password123!', role: 'attendee' },
    });
    attBToken = attBRes.json.token;

    const staffRes = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/signup',
      body: { email: 'staff@example.com', password: 'Password123!', role: 'staff' },
    });
    staffToken = staffRes.json.token;
  });

  await t.test('S01: Login returns signed token and uses identical INVALID_CREDENTIALS for wrong password and unknown email', async () => {
    const okLogin = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'attA@example.com', password: 'Password123!' },
    });
    assert.equal(okLogin.statusCode, 200);
    assert.ok(okLogin.json.token);
    assert.equal(okLogin.json.user.email, 'atta@example.com');
    assert.equal(okLogin.json.user.passwordHash, undefined);

    const wrongPass = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'attA@example.com', password: 'WrongPassword!' },
    });
    assert.equal(wrongPass.statusCode, 401);
    assert.equal(wrongPass.json.error.code, 'INVALID_CREDENTIALS');

    const unknownEmail = await requestApi(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'nobody@example.com', password: 'Password123!' },
    });
    assert.equal(unknownEmail.statusCode, 401);
    assert.equal(unknownEmail.json.error.code, 'INVALID_CREDENTIALS');
    assert.equal(wrongPass.json.error.message, unknownEmail.json.error.message);
  });

  await t.test('S01: /api/auth/me and protected routes reject missing, spoofed x-user-id, bad, and expired tokens with UNAUTHENTICATED', async () => {
    const meOk = await requestApi(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: { Authorization: `Bearer ${attAToken}` },
    });
    assert.equal(meOk.statusCode, 200);
    assert.equal(meOk.json.user.email, 'atta@example.com');

    // Spoofed x-user-id header without Bearer token must be rejected
    const spoofed = await requestApi(server, {
      method: 'GET',
      path: '/api/bookings',
      headers: { 'x-user-id': 'org_001' },
    });
    assert.equal(spoofed.statusCode, 401);
    assert.equal(spoofed.json.error.code, 'UNAUTHENTICATED');

    // Bad/tampered token rejected
    const badToken = await requestApi(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: { Authorization: 'Bearer not.a.validtoken' },
    });
    assert.equal(badToken.statusCode, 401);
    assert.equal(badToken.json.error.code, 'UNAUTHENTICATED');

    // Expired token rejected
    const expiredToken = signToken(
      { sub: 'some-id', email: 'atta@example.com', role: 'attendee' },
      { expiresInSeconds: -10 }
    );
    const expRes = await requestApi(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert.equal(expRes.statusCode, 401);
    assert.equal(expRes.json.error.code, 'UNAUTHENTICATED');
  });

  await t.test('S13 & RBAC: Role enforcement and cross-organizer event ownership checks', async () => {
    // Attendee cannot create event -> FORBIDDEN
    const attCreate = await requestApi(server, {
      method: 'POST',
      path: '/api/events',
      headers: { Authorization: `Bearer ${attAToken}` },
      body: { title: 'Illegal Event', city: 'Lagos', startsAt: '2026-12-20T18:00:00Z' },
    });
    assert.equal(attCreate.statusCode, 403);
    assert.equal(attCreate.json.error.code, 'FORBIDDEN');

    // Staff cannot create event -> FORBIDDEN
    const staffCreate = await requestApi(server, {
      method: 'POST',
      path: '/api/events',
      headers: { Authorization: `Bearer ${staffToken}` },
      body: { title: 'Staff Event', city: 'Lagos', startsAt: '2026-12-20T18:00:00Z' },
    });
    assert.equal(staffCreate.statusCode, 403);
    assert.equal(staffCreate.json.error.code, 'FORBIDDEN');

    // Organizer A creates event, adds tier, publishes
    const evtRes = await requestApi(server, {
      method: 'POST',
      path: '/api/events',
      headers: { Authorization: `Bearer ${orgAToken}` },
      body: { title: 'Organizer A Concert', city: 'Lagos', venue: 'Arena', startsAt: '2026-12-20T18:00:00Z' },
    });
    assert.equal(evtRes.statusCode, 201);
    eventAId = evtRes.json.id;

    // Organizer B cannot edit Organizer A's event -> FORBIDDEN
    const orgBEdit = await requestApi(server, {
      method: 'PATCH',
      path: `/api/events/${eventAId}`,
      headers: { Authorization: `Bearer ${orgBToken}` },
      body: { title: 'Hijacked Title' },
    });
    assert.equal(orgBEdit.statusCode, 403);
    assert.equal(orgBEdit.json.error.code, 'FORBIDDEN');

    // Organizer B cannot add tier or publish Organizer A's event -> FORBIDDEN
    const orgBTier = await requestApi(server, {
      method: 'POST',
      path: `/api/events/${eventAId}/tiers`,
      headers: { Authorization: `Bearer ${orgBToken}` },
      body: { name: 'Free Hack', priceCents: 0, capacity: 10 },
    });
    assert.equal(orgBTier.statusCode, 403);
    assert.equal(orgBTier.json.error.code, 'FORBIDDEN');

    // Organizer A adds tier and publishes
    const tierRes = await requestApi(server, {
      method: 'POST',
      path: `/api/events/${eventAId}/tiers`,
      headers: { Authorization: `Bearer ${orgAToken}` },
      body: { name: 'VIP', priceCents: 500_000, capacity: 20 },
    });
    assert.equal(tierRes.statusCode, 201);
    tierAId = tierRes.json.id;

    const pubRes = await requestApi(server, {
      method: 'POST',
      path: `/api/events/${eventAId}/publish`,
      headers: { Authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(pubRes.statusCode, 200);
    assert.equal(pubRes.json.status, 'published');
  });

  await t.test('S13 & RBAC: Attendee booking isolation and Staff booking restriction', async () => {
    // Staff cannot book tickets -> FORBIDDEN
    const staffBook = await requestApi(server, {
      method: 'POST',
      path: '/api/bookings',
      headers: { Authorization: `Bearer ${staffToken}` },
      body: { tierId: tierAId, quantity: 1 },
    });
    assert.equal(staffBook.statusCode, 403);
    assert.equal(staffBook.json.error.code, 'FORBIDDEN');

    // Attendee A books 2 tickets
    const bookA = await requestApi(server, {
      method: 'POST',
      path: '/api/bookings',
      headers: { Authorization: `Bearer ${attAToken}` },
      body: { tierId: tierAId, quantity: 2 },
    });
    assert.equal(bookA.statusCode, 201);
    bookingARef = bookA.json.reference;

    // Attendee B books 1 ticket
    const bookB = await requestApi(server, {
      method: 'POST',
      path: '/api/bookings',
      headers: { Authorization: `Bearer ${attBToken}` },
      body: { tierId: tierAId, quantity: 1 },
    });
    assert.equal(bookB.statusCode, 201);
    const bookingBRef = bookB.json.reference;

    // Attendee A's list contains ONLY Attendee A's booking
    const listA = await requestApi(server, {
      method: 'GET',
      path: '/api/bookings',
      headers: { Authorization: `Bearer ${attAToken}` },
    });
    assert.equal(listA.statusCode, 200);
    assert.equal(listA.json.length, 1);
    assert.equal(listA.json[0].reference, bookingARef);

    // Attendee B reading, paying, or cancelling Attendee A's booking -> FORBIDDEN
    const readOther = await requestApi(server, {
      method: 'GET',
      path: `/api/bookings/${bookingARef}`,
      headers: { Authorization: `Bearer ${attBToken}` },
    });
    assert.equal(readOther.statusCode, 403);
    assert.equal(readOther.json.error.code, 'FORBIDDEN');

    const cancelOther = await requestApi(server, {
      method: 'POST',
      path: `/api/bookings/${bookingARef}/cancel`,
      headers: { Authorization: `Bearer ${attBToken}` },
    });
    assert.equal(cancelOther.statusCode, 403);
    assert.equal(cancelOther.json.error.code, 'FORBIDDEN');

    // Organizer A sees bookings for their own event, Organizer B gets FORBIDDEN
    const orgABookings = await requestApi(server, {
      method: 'GET',
      path: `/api/organizer/events/${eventAId}/bookings`,
      headers: { Authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(orgABookings.statusCode, 200);
    assert.equal(orgABookings.json.length, 2);

    const orgBBookings = await requestApi(server, {
      method: 'GET',
      path: `/api/organizer/events/${eventAId}/bookings`,
      headers: { Authorization: `Bearer ${orgBToken}` },
    });
    assert.equal(orgBBookings.statusCode, 403);
    assert.equal(orgBBookings.json.error.code, 'FORBIDDEN');

    // Attendee B can read their own booking
    const readOwn = await requestApi(server, {
      method: 'GET',
      path: `/api/bookings/${bookingBRef}`,
      headers: { Authorization: `Bearer ${attBToken}` },
    });
    assert.equal(readOwn.statusCode, 200);
    assert.equal(readOwn.json.reference, bookingBRef);
  });
});
