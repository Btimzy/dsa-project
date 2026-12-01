// Authentication and role-based authorization guards for HTTP routes.
// Replaces the temporary x-user-id header with verified Bearer HS256 tokens.

import { DomainError } from '../domain/errors.js';

export function extractBearerToken(req) {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader !== 'string') {
    return null;
  }
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return null;
  }
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export async function optionalUser(req, authService) {
  const token = extractBearerToken(req);
  if (!token) {
    return null;
  }
  try {
    const user = await authService.authenticate(token);
    req.user = user;
    return user;
  } catch {
    return null;
  }
}

export async function requireUser(req, authService) {
  const token = extractBearerToken(req);
  if (!token) {
    throw new DomainError('UNAUTHENTICATED', 'Missing or malformed Bearer token');
  }
  const user = await authService.authenticate(token);
  req.user = user;
  return user;
}

export function requireRole(user, ...allowedRoles) {
  if (!user) {
    throw new DomainError('UNAUTHENTICATED', 'Authentication required');
  }
  const roles = allowedRoles.flat();
  if (!roles.includes(user.role)) {
    throw new DomainError('FORBIDDEN', 'You do not have permission to perform this action');
  }
  return user;
}
