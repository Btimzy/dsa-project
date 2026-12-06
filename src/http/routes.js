// Route definitions for the Event Ticketing REST API.
// Uses Bearer token guards (requireUser, requireRole) and delegates business rules to services.

import { DomainError } from '../domain/errors.js';
import { sendJson } from './app.js';
import { optionalUser, requireRole, requireUser } from './guards.js';

export function registerRoutes(router, {
  authService,
  eventService,
  bookingService,
  waitlistService,
  checkInService,
}) {
  // --- Public Event Browsing & Details ---

  router.get('/api/events', async (req, res) => {
    const query = req.query || {};
    const criteria = {
      q: query.q,
      city: query.city,
      category: query.category,
      from: query.from,
      to: query.to,
      onlyAvailable: query.onlyAvailable === 'true',
    };

    if (query.maxPriceCents !== undefined && query.maxPriceCents !== '') {
      const parsed = Number(query.maxPriceCents);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new DomainError('VALIDATION', 'maxPriceCents must be a non-negative whole number of cents');
      }
      criteria.maxPriceCents = parsed;
    }

    const sortBy = query.sortBy || 'date';
    const summaries = await eventService.listEventSummaries(criteria, sortBy, { publishedOnly: true });
    sendJson(res, 200, summaries);
  });

  router.get('/api/events/:id', async (req, res, { params }) => {
    const viewer = authService ? await optionalUser(req, authService) : null;
    const event = await eventService.getEventById(params.id, {
      requesterId: viewer ? viewer.id : null,
    });
    sendJson(res, 200, event);
  });

  // --- Organizer Endpoints (Role: organizer + ownership verified in service) ---

  router.get('/api/organizer/events', async (req, res) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const events = await eventService.listOrganizerEvents(user.id);
    sendJson(res, 200, events);
  });

  router.get('/api/organizer/events/:id/bookings', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const bookings = await eventService.listEventBookings(user.id, params.id);
    sendJson(res, 200, bookings);
  });

  router.get('/api/organizer/events/:id/staff', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const staff = await eventService.listEventStaff(user.id, params.id);
    sendJson(res, 200, staff);
  });

  router.post('/api/organizer/events/:id/staff', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const assignment = await eventService.assignStaff(user.id, params.id, req.body);
    sendJson(res, 201, assignment);
  });

  router.post('/api/events', async (req, res) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const event = await eventService.createEvent(user.id, req.body);
    sendJson(res, 201, event);
  });

  router.patch('/api/events/:id', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const updated = await eventService.updateEvent(user.id, params.id, req.body);
    sendJson(res, 200, updated);
  });

  router.post('/api/events/:id/tiers', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const tier = await eventService.addTier(user.id, params.id, req.body);
    sendJson(res, 201, tier);
  });

  router.post('/api/events/:id/publish', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const event = await eventService.publishEvent(user.id, params.id);
    sendJson(res, 200, event);
  });

  router.post('/api/events/:id/unpublish', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'organizer');
    const event = await eventService.unpublishEvent(user.id, params.id);
    sendJson(res, 200, event);
  });

  // --- Booking Endpoints (Attendee / Organizer; Staff cannot book or read bookings) ---

  router.get('/api/bookings', async (req, res) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const bookings = await bookingService.listUserBookings(user.id);
    sendJson(res, 200, bookings);
  });

  router.get('/api/bookings/:reference', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const booking = await bookingService.getBookingByReference(user.id, params.reference);
    sendJson(res, 200, booking);
  });

  router.get('/api/bookings/:reference/refund-preview', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const preview = await bookingService.previewCancellation(user.id, params.reference);
    sendJson(res, 200, preview);
  });

  router.post('/api/bookings', async (req, res) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const booking = await bookingService.bookTickets(user.id, req.body);
    sendJson(res, 201, booking);
  });

  router.post('/api/bookings/:reference/pay', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const result = await bookingService.payBooking(user.id, params.reference, req.body);
    sendJson(res, 200, result);
  });

  router.post('/api/bookings/:reference/cancel', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const cancelled = await bookingService.cancelBooking(user.id, params.reference);
    sendJson(res, 200, cancelled);
  });

  // --- Waitlist Endpoints ---

  router.post('/api/waitlist', async (req, res) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const entry = await waitlistService.joinWaitlist(user.id, req.body);
    sendJson(res, 201, entry);
  });

  router.get('/api/waitlist/me', async (req, res) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const entries = await waitlistService.listUserWaitlist(user.id);
    sendJson(res, 200, entries);
  });

  router.post('/api/waitlist/:id/accept', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const result = await waitlistService.acceptOffer(user.id, params.id);
    sendJson(res, 200, result);
  });

  router.post('/api/waitlist/:id/cancel', async (req, res, { params }) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'attendee', 'organizer');
    const cancelled = await waitlistService.cancelEntry(user.id, params.id);
    sendJson(res, 200, cancelled);
  });

  // --- Staff Door Check-In Endpoints (Role: staff ONLY) ---

  router.get('/api/staff/events', async (req, res) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'staff');
    const events = await eventService.listAssignedEventsForStaff(user.id);
    sendJson(res, 200, events);
  });

  router.post('/api/checkin/scan', async (req, res) => {
    const user = await requireUser(req, authService);
    requireRole(user, 'staff');
    const { qrPayload, eventId = null } = req.body || {};
    const result = await checkInService.scanQrTicket(user.id, qrPayload, { eventId });
    sendJson(res, 200, result);
  });
}
