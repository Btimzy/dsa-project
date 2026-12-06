# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 6 Extension: Event Catalogue Expansion & Discovery

### Prompt 1: Expand Tixora event catalogue and homepage discovery experience
- **What I asked:** Expand the event catalogue on a branch off `main` with 15–20 realistic Nigerian events across 7 categories (`Music & Entertainment`, `Technology & Innovation`, `Business & Entrepreneurship`, `Education & Learning`, `Sports & Fitness`, `Food & Lifestyle`, `Arts & Culture`), local event cover imagery, improved homepage discovery (hero search, Browse by Category, Featured Events, Upcoming Events, full search/filter/sort), rich event detail pages, and idempotent SQLite seeding without breaking Builds 1–9 contracts.
- **What came back:** Extended SQLite schema/migrations (`category`, `description`, `image_url`, `ends_at`), updated `filterEvents` (`category` + keyword fields) while leaving `mergeSort` intact, generated 19 local SVG cover assets under `public/images/events/`, updated `scripts/seed.js` with 18 idempotent published Nigerian events across 7 cities, upgraded `index.html`, `home.js`, `event.js`, `organizer.html`, `organizer.js`, `styles.css`, and added `test/catalogExpansion.test.js`.
- **What was wrong (or "nothing"):** Clarified upfront that old branch `build-6` only had pre-Build-7 mock data with no backend connection, so branching from `main` (`build-6-catalog`) preserved the live SQLite backend and REST API; also added URL scheme validation on `imageUrl` (`javascript:`/`data:` rejected with `VALIDATION`), `endsAt >= startsAt` checks, and `onerror` image fallback to `default-event.svg`. Ran full `npm test` (71 tests passing).

## Build 9

### Prompt 1: QR check-in, CI, security, demo-ready
- **What I asked:** Implement Build 9: HMAC-SHA256 QR ticket signing and verification (`src/lib/qrTicket.js`), door check-in service (`src/services/checkInService.js`) with event staff assignment authorization (`event_staff` table) and atomic compare-and-set single admission (`ALREADY_CHECKED_IN`, `INVALID_TICKET`, `FORBIDDEN`), organizer staff assignment and staff scanner UI (`staff.html`, QR display on `tickets.html`), `.github/workflows/ci.yml` running `npm test` on pushes/PRs, HTTP security headers & payload size limit, and full Build 9 test suite.
- **What came back:** Complete QR check-in flow across backend, database, and Tixora frontend using built-in `node:crypto` and zero external packages, GitHub Actions CI workflow, security headers (`nosniff`, `DENY`, `Referrer-Policy`) + 1MB body guard, seeded staff assignment in `scripts/seed.js`, and 9th-build tests in `test/build9.test.js`.
- **What was wrong (or "nothing"):** Kept QR SVG rendering strictly via `document.createElementNS` DOM nodes in `public/js/ui.js` instead of `innerHTML`, and ensured `CheckInService.scanQrTicket` runs an atomic `compareAndSetBookingStatus` (`paid -> checked_in`) so concurrent scans at two gates reject the duplicate with `ALREADY_CHECKED_IN`.

## Build 8

### Prompt 1: Refunds, waitlist, expiry, real test suite & Tixora UI upgrade
- **What I asked:** Implement Build 8 (`src/lib/clock.js`, `src/domain/refundPolicy.js`, atomic compare-and-set paid cancellation refunds, `src/services/seatService.js`, `src/services/waitlistService.js`, `src/jobs/maintenance.js`, `BOOKING_EXPIRED` / `OFFER_EXPIRED` / `ALREADY_ON_WAITLIST` / `EVENT_STARTED` routes, UI refund previews, "Join waitlist" on sold-out tiers, offer countdowns, boundary & concurrency tests, and `docs/debugging-exercise.md`) while upgrading the frontend to Tixora branding with server-derived countdowns.
- **What came back:** Complete refund policy engine, controllable clock, compare-and-set cancellation/waitlist/expiry state transitions, background maintenance job, Tixora indigo/violet UI with server-derived `expiresAt` countdowns and refund preview confirmation, and comprehensive Build 8 test suite in `test/build8.test.js`.
- **What was wrong (or "nothing"):** Updated Build 4's `test/api.test.js` paid-cancel assertion (`INVALID_STATE`) and past event date (`2026-11-20`) since Build 8 enables paid cancellations with refunds on upcoming events (`2027-11-20`); also added backward-compatible `ALTER TABLE` column migrations in `src/db/connection.js` so existing `data/ticketing.db` files seamlessly acquire the new refund/expiry columns.

## Build 7

### Prompt 1: Login, roles and a connected app
- **What I asked:** Implement Build 7: `src/lib/password.js` (scrypt with random salt and `timingSafeEqual`), `src/lib/token.js` (HS256 JWT checking `alg === 'HS256'`, expiry, env secret), `src/services/authService.js` and `src/routes/auth.js` (`/api/auth/signup`, `/api/auth/login`, `/api/auth/me` with `EMAIL_TAKEN` and uniform `INVALID_CREDENTIALS`), `src/http/guards.js` (`requireUser`, `requireRole`) replacing `x-user-id` with Bearer tokens, ownership checks across events and bookings, connected frontend (`public/js/session.js`, `public/js/api.js` using `fetch`, `login.html`, `tickets.html`, `organizer.html`), and auth/RBAC/isolation tests.
- **What came back:** Complete password/token authentication stack, role and ownership enforcement in services and HTTP routes, connected multi-page frontend with loading and error states, and comprehensive unit, API, and connected-client test suites.
- **What was wrong (or "nothing"):** Prompt item 4 mentioned `NOT_FOUND` for reading another attendee's booking while S13 acceptance criteria specify `FORBIDDEN`; kept `FORBIDDEN` (HTTP 403) to match S13 and existing API contracts. Also fixed `signToken()` not to clamp negative `expiresInSeconds` to 0 so expired test tokens carry a past `exp` timestamp, and updated `scripts/seed.js` so seeded users receive valid `scrypt` password hashes.

## Build 6

### Prompt 1: Frontend on mock data
- **What I asked:** Build `public/index.html` (browse events, search, city filter, max price, sort menu), `public/event.html` (event details, ticket tiers, quantity picker, checkout with countdown, mock payment), `public/js/ui.js` (`el(tag, props, children)` using `textContent` and no innerHTML, `formatMoney` 250000 -> ₦2,500, `formatDate`), `public/js/mockData.js`, `public/js/api.js` (Promises matching `docs/api-examples.md`), `public/js/pages/home.js`, `public/js/pages/event.js`, and `public/css/styles.css`.
- **What came back:** Complete client-side application with accessible form controls, responsive CSS, sold-out tier button disabling, dynamic quantity limits (min(10, seatsLeft)), seat hold countdown timer, mock payment decline simulation with retry, and test suite in `test/frontend.test.js`.
- **What was wrong (or "nothing"):** Preserved the title phrase in `public/index.html` required by existing static server regression tests; ensured mock card decline keeps booking in `pending` status so attendees can retry without re-booking; strictly clamped quantity input between 1 and remaining available seats.

## Build 5

### Prompt 1: Move to SQLite and reproduce overselling
- **What I asked:** Create `src/db/schema.sql` and `src/db/connection.js` with tables for users, events, ticket_tiers, and bookings with constraints (`CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` matching `memory.js` methods with parameterized queries, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 simultaneous booking requests at 1 remaining seat to reproduce overselling.
- **What came back:** Full SQLite database setup using built-in `node:sqlite`, schema migrations, seeded sample data script, and demonstration script reproducing 50 simultaneous bookings succeeding for 1 available seat.
- **What was wrong (or "nothing"):** Ensure database directory is automatically created if it does not exist before connecting, and ensure foreign keys and WAL mode are enabled on every connection via `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;`.

### Prompt 2: Database atomic reservation fix
- **What I asked:** Fix the overselling problem in the database using an atomic statement (`UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`) checking changed rows to throw `SOLD_OUT`, explain why lock variables and checking twice fail, add `test/oversell.test.js` verifying 1 success and 49 `SOLD_OUT` plus a negative test proving failure if the fix is removed, and update the demo script to show numbers before and after.
- **What came back:** Atomic reservation statement implemented in `sqlite.js` and wired to `bookingService.js`, `test/oversell.test.js` verifying 50 simultaneous requests result in exactly 1 booking and 49 `SOLD_OUT` plus data persistence across restart, and dual-mode oversell demo script.
- **What was wrong (or "nothing"):** Make sure seat release on cancellation also protects the lower bound (`sold = MAX(0, sold - ?)`) so concurrent cancellations cannot violate check constraints.

## Build 4

### Prompt 1: Build 4 REST API (in memory)
- **What I asked:** Implement in-memory data repositories (`memory.js`), domain services (`eventService.js`, `bookingService.js`), mock payment gateway (`mockPaymentGateway.js`), REST routes with `x-user-id` header authentication and uniform error response format, API examples in `docs/api-examples.md`, and integration tests in `test/api.test.js`.
- **What came back:** Full working REST API with decoupled repository and services, simulation of mock card payment and declines without storing card numbers, comprehensive curl examples in `docs/api-examples.md`, and 8 end-to-end API tests.
- **What was wrong (or "nothing"):** Ensure `src/server.js` only listens on port 3000 when executed as CLI entry point rather than when imported by test suites to prevent dangling open ports; ensure static public directory resolution uses `import.meta.url` rather than `process.cwd()` to run reliably regardless of invocation directory.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Create `docs/architecture.md` with three Mermaid diagrams (layers, data model, booking life cycle) and layer rules, `bookingStateMachine.js` with allowed and terminal transitions and `INVALID_TRANSITION` error code, a tiny router (`router.js`), an HTTP server (`app.js`, `server.js`, `config.js`) answering `GET /health`, serving `public/` files with path escape protection, uniform error shape `{"error":{"code","message"}}`, and test suite in `node:test`.
- **What came back:** Architecture document with 3 valid Mermaid diagrams, state machine implementation with invariant validation, HTTP router with parameter parsing, node:http server with static file containment and uniform error handling, and test suite covering all transitions, routing, and real HTTP calls.
- **What was wrong (or "nothing"):** Ensure that path traversal attempts with encoded or dot-dot characters are strictly contained within `public/` using `path.resolve` boundary verification, and ensure stack traces never leak in 500 error responses.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** Implement `sorting.js` with a custom stable `mergeSort` (without `Array.prototype.sort`), `publishEvent`, `unpublishEvent`, and `listEventSummaries` in `inventory.js`, pure functions (`filterEvents`, `sortEvents`, `searchEvents`) in `eventSearch.js`, automated tests for S02, S03, S04, S05, S06 with `node:test`, and `npm test` script in `package.json`.
- **What came back:** All domain modules and pure search/sort functions were implemented alongside 27 passing automated tests covering all acceptance criteria, error codes, merge sort stability, and immutability.
- **What was wrong (or "nothing"):** Ensure date-only boundary parsing for "to" parameters extends through the end of the specified day (`23:59:59.999Z`) so evening events on that date are matched; ensure merge sort uses `<= 0` to preserve strict stability for equal items.

## Build 1

### Prompt 1: Build 1 domain core (terminal)
- **What I asked:** Implement the initial domain core: `errors.js` (`DomainError`), `ids.js` (`newId`, `newReference` using `node:crypto`), `waitlistQueue.js` (O(1) FIFO Queue using a linked list with private fields), `inventory.js` (in-memory ticket store, event creation, tier creation, booking rules with capacity enforcement, cancellation, O(1) reference lookup, waitlist), `scripts/demo.js`, and `scripts/benchmark-lookup.js`.
- **What came back:** Full ES module implementation across all specified domain files, demo script, benchmark script, and package.json scripts (`demo` and `benchmark`).
- **What was wrong (or "nothing"):** Ensure strict input validation for text fields and safe integer arithmetic for cent amounts; ensure booking data validation occurs before modifying tier inventory so failed bookings never mutate state; ensure `referenceCode` generates unbiased characters using a 32-character alphabet dividing 256.
