// HS256 JWT signing and verification using built-in node:crypto.
// Enforces alg === 'HS256', constant-time HMAC comparison, and token expiry.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { DomainError } from '../domain/errors.js';

function encodeSegment(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf-8').toString('base64url');
}

function decodeSegment(segment) {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf-8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function resolveSecret(secretOverride) {
  const secret = secretOverride ?? config.tokenSecret;
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('TOKEN_SECRET must be configured');
  }
  return secret;
}

export function signToken(
  payload,
  {
    secret,
    expiresInSeconds = config.tokenTtlSeconds,
    nowMs = Date.now(),
  } = {}
) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Token payload must be an object');
  }

  const signingSecret = resolveSecret(secret);
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + Math.floor(expiresInSeconds);

  const headerSegment = encodeSegment({ alg: 'HS256', typ: 'JWT' });
  const payloadSegment = encodeSegment({ ...payload, iat, exp });
  const signingInput = `${headerSegment}.${payloadSegment}`;

  const signature = createHmac('sha256', signingSecret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function verifyToken(token, { secret, nowMs = Date.now() } = {}) {
  if (typeof token !== 'string' || token.trim().length === 0) {
    throw new DomainError('UNAUTHENTICATED', 'Authentication token is required');
  }

  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }

  const [headerSegment, payloadSegment, signatureSegment] = parts;
  if (!headerSegment || !payloadSegment || !signatureSegment) {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }

  // Strictly validate header before trusting anything else
  const header = decodeSegment(headerSegment);
  if (!header || typeof header !== 'object' || header.alg !== 'HS256') {
    throw new DomainError('UNAUTHENTICATED', 'Unsupported or invalid token algorithm');
  }

  const signingSecret = resolveSecret(secret);
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const expectedSig = createHmac('sha256', signingSecret).update(signingInput).digest();

  let actualSig;
  try {
    actualSig = Buffer.from(signatureSegment, 'base64url');
  } catch {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }

  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }

  const payload = decodeSegment(payloadSegment);
  if (!payload || typeof payload !== 'object') {
    throw new DomainError('UNAUTHENTICATED', 'Invalid token payload');
  }

  const nowSeconds = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== 'number' || nowSeconds >= payload.exp) {
    throw new DomainError('UNAUTHENTICATED', 'Authentication token has expired');
  }

  return payload;
}
