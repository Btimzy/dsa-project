// Authentication service handling signup, login, and token verification.
// Uses scrypt password hashing and HS256 signed JWT tokens; never exposes password hashes.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken, verifyToken } from '../lib/token.js';

export const ALLOWED_ROLES = Object.freeze(['attendee', 'organizer', 'staff']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

function normalizeEmail(email) {
  if (typeof email !== 'string') {
    throw new DomainError('VALIDATION', 'Email is required');
  }
  const clean = email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(clean)) {
    throw new DomainError('VALIDATION', 'Please provide a valid email address');
  }
  return clean;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new DomainError('VALIDATION', 'Password must be at least 8 characters long');
  }
  if (password.length > 128) {
    throw new DomainError('VALIDATION', 'Password must not exceed 128 characters');
  }
  return password;
}

export class AuthService {
  #repo;
  #tokenOptions;

  constructor(repo, tokenOptions = {}) {
    if (!repo) {
      throw new TypeError('A repository instance is required by AuthService');
    }
    this.#repo = repo;
    this.#tokenOptions = tokenOptions;
  }

  #issueToken(user) {
    return signToken(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
      },
      this.#tokenOptions
    );
  }

  async signup({ email, password, role = 'attendee' } = {}) {
    const cleanEmail = normalizeEmail(email);
    const validPassword = validatePassword(password);
    const cleanRole = typeof role === 'string' ? role.trim().toLowerCase() : '';

    if (!ALLOWED_ROLES.includes(cleanRole)) {
      throw new DomainError(
        'VALIDATION',
        'Role must be "attendee", "organizer", or "staff"'
      );
    }

    const existing = await this.#repo.findUserByEmail(cleanEmail);
    if (existing) {
      throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
    }

    const passwordHash = await hashPassword(validPassword);
    const user = await this.#repo.createUser({
      id: newId(),
      email: cleanEmail,
      role: cleanRole,
      passwordHash,
      createdAt: new Date().toISOString(),
    });

    const token = this.#issueToken(user);
    return {
      user: sanitizeUser(user),
      token,
    };
  }

  async login({ email, password } = {}) {
    const cleanEmail = normalizeEmail(email);
    if (typeof password !== 'string' || password.length === 0) {
      throw new DomainError('VALIDATION', 'Password is required');
    }

    const user = await this.#repo.findUserByEmail(cleanEmail);
    if (!user || !user.passwordHash) {
      throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      throw new DomainError('INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
    }

    const token = this.#issueToken(user);
    return {
      user: sanitizeUser(user),
      token,
    };
  }

  async authenticate(token, verifyOptions = {}) {
    const payload = verifyToken(token, { ...this.#tokenOptions, ...verifyOptions });
    if (!payload.sub) {
      throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
    }

    const user = await this.#repo.findUserById(payload.sub);
    if (!user) {
      throw new DomainError('UNAUTHENTICATED', 'User account no longer exists');
    }

    return sanitizeUser(user);
  }
}

export function createAuthService(repo, tokenOptions = {}) {
  return new AuthService(repo, tokenOptions);
}
