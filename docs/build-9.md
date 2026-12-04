# Build 9: QR check-in, CI, security, demo-ready

*Week 12 of the course. Starts from the finished state of Build 8.*

**You deliver:** signed QR ticket generation for paid bookings, a door check-in API and staff scanner page with event-assignment authorization, atomic rejection of forged and repeated scans, GitHub Actions CI running `npm test` on every push, security hardening (headers & request size limits), and a demo-ready seed script.

**You practise:** HMAC cryptographic ticket verification, atomic idempotent state transitions, role scoping (`staff`), CI pipelines, security review.

**Done when**
- Paid tickets show a signed QR ticket on `tickets.html`.
- Organizers can assign staff members to their events on `organizer.html`.
- Assigned staff can scan/verify tickets on `staff.html`; forged QR tokens (`INVALID_TICKET`), unassigned events (`FORBIDDEN`), non-paid bookings (`INVALID_TRANSITION`), and repeated scans (`ALREADY_CHECKED_IN`) are rejected.
- `.github/workflows/ci.yml` runs `npm test` on every push and pull request.
- `npm test` passes completely.

## User stories in this build

### S14: As staff, I want to scan a ticket's QR code at the door, so that I can admit the right people

- **Given** a staff user assigned to Event A and a paid booking for Event A
  **When** the staff user scans the booking's signed QR code
  **Then** the booking transitions atomically from `paid` to `checked_in`, and admission is granted.
- **Given** a staff user NOT assigned to Event A
  **When** they attempt to scan a ticket for Event A
  **Then** the request is rejected with `FORBIDDEN`.

### S15: As staff, I want to have forged and repeated scans rejected, so that nobody gets in twice or with a fake

- **Given** a tampered or forged QR payload
  **When** staff scans it
  **Then** the request is rejected with `INVALID_TICKET`.
- **Given** a ticket that is already `checked_in`
  **When** staff scans it a second time (or concurrently)
  **Then** the repeat scan is rejected with `ALREADY_CHECKED_IN`.

### S16: As a team, I want to run automated tests on every push, so that we notice breakage early

- **Given** a push or pull request to GitHub
  **When** the CI workflow runs
  **Then** `npm test` executes on Node.js 22+ and fails the check if any test fails.

## Definition of done

The Definition of done in [user-stories.md](user-stories.md) applies to every story in this build.

[All milestones](milestones.md) · [Build 8](build-8.md)
