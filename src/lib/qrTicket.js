// Signed QR ticket payload creation and verification using HMAC-SHA256.
// Prevents forged or tampered door tickets using constant-time signature checks.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { DomainError } from '../domain/errors.js';

const QR_PREFIX = 'TIXORA1';

function resolveQrSecret(override) {
  const secret = override ?? config.qrSecret;
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('QR_SECRET must be configured');
  }
  return secret;
}

export function createQrPayload(booking, { secret } = {}) {
  if (!booking || !booking.reference || !booking.eventId || !booking.tierId) {
    throw new TypeError('Booking with reference, eventId, and tierId is required');
  }

  const body = {
    v: 1,
    ref: booking.reference,
    eid: booking.eventId,
    tid: booking.tierId,
    qty: booking.quantity,
  };

  const encoded = Buffer.from(JSON.stringify(body), 'utf-8').toString('base64url');
  const signingInput = `${QR_PREFIX}.${encoded}`;
  const sig = createHmac('sha256', resolveQrSecret(secret))
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${sig}`;
}

export function verifyQrPayload(qrToken, { secret } = {}) {
  if (typeof qrToken !== 'string' || qrToken.trim().length === 0) {
    throw new DomainError('INVALID_TICKET', 'QR ticket payload is required');
  }

  const parts = qrToken.trim().split('.');
  if (parts.length !== 3 || parts[0] !== QR_PREFIX || !parts[1] || !parts[2]) {
    throw new DomainError('INVALID_TICKET', 'Invalid or malformed QR ticket');
  }

  const [prefix, encoded, signatureSegment] = parts;
  const signingInput = `${prefix}.${encoded}`;
  const expectedSig = createHmac('sha256', resolveQrSecret(secret))
    .update(signingInput)
    .digest();

  let actualSig;
  try {
    actualSig = Buffer.from(signatureSegment, 'base64url');
  } catch {
    throw new DomainError('INVALID_TICKET', 'Invalid QR ticket signature');
  }

  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new DomainError('INVALID_TICKET', 'Forged or tampered QR ticket');
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.ref || !parsed.eid) {
      throw new Error('Missing fields');
    }
    return parsed;
  } catch {
    throw new DomainError('INVALID_TICKET', 'Corrupted QR ticket data');
  }
}
