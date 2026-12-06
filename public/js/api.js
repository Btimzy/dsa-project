// Connected API client module for Tixora (Builds 7 & 8).
// All HTTP calls go through this single file using fetch() and Authorization: Bearer <token>.
// Pages must never call fetch directly.

import { clearSession, getToken, setSession } from './session.js';

export class ApiError extends Error {
  constructor(code, message, status = 400, details = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.error = { code, message, ...details };
  }
}

let apiBaseUrl = '';

export function setApiBaseUrl(url) {
  apiBaseUrl = (url || '').replace(/\/+$/, '');
}

async function request(path, { method = 'GET', body, auth = false, optionalAuth = false } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const token = getToken();
  if (token && (auth || optionalAuth)) {
    headers.Authorization = `Bearer ${token}`;
  } else if (auth && !token) {
    throw new ApiError('UNAUTHENTICATED', 'Please log in to continue', 401);
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const code = data?.error?.code || 'REQUEST_FAILED';
    const message = data?.error?.message || `Request failed with status ${response.status}`;
    throw new ApiError(code, message, response.status);
  }

  return data;
}

// --- Auth ---

export async function signup({ email, password, role = 'attendee' }) {
  const data = await request('/api/auth/signup', {
    method: 'POST',
    body: { email, password, role },
  });
  setSession(data.token, data.user);
  return data;
}

export async function login({ email, password }) {
  const data = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  setSession(data.token, data.user);
  return data;
}

export function logout() {
  clearSession();
}

export async function getCurrentUser() {
  const token = getToken();
  if (!token) {
    return null;
  }
  try {
    const data = await request('/api/auth/me', { auth: true });
    if (data?.user) {
      setSession(token, data.user);
      return data.user;
    }
    return null;
  } catch (err) {
    if (err instanceof ApiError && err.code === 'UNAUTHENTICATED') {
      clearSession();
      return null;
    }
    throw err;
  }
}

// --- Public Events ---

export async function listEvents(criteria = {}, sortBy = 'date') {
  const params = new URLSearchParams();
  if (criteria.q && criteria.q.trim()) params.set('q', criteria.q.trim());
  if (criteria.city && criteria.city.trim()) params.set('city', criteria.city.trim());
  if (criteria.category && criteria.category.trim()) params.set('category', criteria.category.trim());
  if (criteria.from) params.set('from', criteria.from);
  if (criteria.to) params.set('to', criteria.to);
  if (criteria.onlyAvailable) params.set('onlyAvailable', 'true');
  if (criteria.maxPriceCents !== undefined && criteria.maxPriceCents !== null && criteria.maxPriceCents !== '') {
    params.set('maxPriceCents', String(criteria.maxPriceCents));
  }
  if (sortBy) params.set('sortBy', sortBy);

  const query = params.toString();
  return request(`/api/events${query ? `?${query}` : ''}`);
}

export async function getEvent(id) {
  if (!id) {
    throw new ApiError('VALIDATION', 'Event ID is required', 400);
  }
  return request(`/api/events/${encodeURIComponent(id)}`, { optionalAuth: true });
}

// --- Attendee Bookings & Refunds ---

export async function createBooking(tierId, quantity) {
  return request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity: Number(quantity) },
    auth: true,
  });
}

export async function listMyBookings() {
  return request('/api/bookings', { auth: true });
}

export async function getBooking(reference) {
  if (!reference) {
    throw new ApiError('VALIDATION', 'Booking reference is required', 400);
  }
  return request(`/api/bookings/${encodeURIComponent(reference)}`, { auth: true });
}

export async function getRefundPreview(reference) {
  if (!reference) {
    throw new ApiError('VALIDATION', 'Booking reference is required', 400);
  }
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-preview`, { auth: true });
}

export async function pay(reference, paymentDetails = {}) {
  if (!reference) {
    throw new ApiError('VALIDATION', 'Booking reference is required', 400);
  }
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: paymentDetails,
    auth: true,
  });
}

export async function cancelBooking(reference) {
  if (!reference) {
    throw new ApiError('VALIDATION', 'Booking reference is required', 400);
  }
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
    auth: true,
  });
}

// --- Waitlist ---

export async function joinWaitlist(tierId, quantity = 1) {
  return request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity: Number(quantity) },
    auth: true,
  });
}

export async function listMyWaitlist() {
  return request('/api/waitlist/me', { auth: true });
}

export async function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, {
    method: 'POST',
    auth: true,
  });
}

export async function cancelWaitlistEntry(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/cancel`, {
    method: 'POST',
    auth: true,
  });
}

// --- Organizer Event Management ---

export async function listOrganizerEvents() {
  return request('/api/organizer/events', { auth: true });
}

export async function createEvent(input) {
  return request('/api/events', {
    method: 'POST',
    body: input,
    auth: true,
  });
}

export async function updateEvent(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: input,
    auth: true,
  });
}

export async function addTier(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: input,
    auth: true,
  });
}

export async function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
    auth: true,
  });
}

export async function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
    auth: true,
  });
}

export async function listEventBookings(eventId) {
  return request(`/api/organizer/events/${encodeURIComponent(eventId)}/bookings`, {
    auth: true,
  });
}

export async function assignEventStaff(eventId, { email, userId }) {
  return request(`/api/organizer/events/${encodeURIComponent(eventId)}/staff`, {
    method: 'POST',
    body: { email, userId },
    auth: true,
  });
}

export async function listEventStaff(eventId) {
  return request(`/api/organizer/events/${encodeURIComponent(eventId)}/staff`, {
    auth: true,
  });
}

// --- Staff Door Check-In ---

export async function listStaffEvents() {
  return request('/api/staff/events', { auth: true });
}

export async function scanQrTicket(qrPayload, eventId = null) {
  return request('/api/checkin/scan', {
    method: 'POST',
    body: { qrPayload, eventId },
    auth: true,
  });
}
