# Debugging Exercise Write-Up (Build 8)

## Problem Investigated: Duplicate Seat Release Under Concurrent Paid Cancellations

### 1. Symptom
When two `POST /api/bookings/:reference/cancel` requests for the same paid booking arrived concurrently (for example, a user double-clicking the Cancel button or retrying on a slow network):
- Both requests read `booking.status === 'paid'` and passed `assertTransition('paid', 'refunded')`.
- Both requests called `paymentGateway.refund(...)` and `releaseSeats(tierId, quantity)`.
- **Result:** The customer was refunded twice, and `ticket_tiers.sold` decreased by `2 * quantity` (or hit `0` prematurely while other paid bookings remained active), allowing overselling on future bookings.

### 2. Minimal Reproduction
In an async test firing `Promise.all([cancelBooking(userId, ref), cancelBooking(userId, ref)])` against a single `paid` booking:
- Without an atomic guard, the read-check-release-update sequence yields across `await` boundaries (`await paymentGateway.refund(...)` and `await releaseSeats(...)`), letting both promises observe `status === 'paid'` before either writes `status = 'refunded'`.

### 3. Root Cause
Classic **Time-of-Check to Time-of-Use (TOCTOU)** race condition:
1. Request A and Request B both read `booking.status = 'paid'`.
2. State mutation (`status = 'refunded'`) happened *after* asynchronous I/O (`paymentGateway.refund` and `releaseSeats`), rather than atomically claiming ownership of the state transition first.

### 4. Fix Implemented
1. Added atomic compare-and-set transition `compareAndSetBookingStatus(id, expectedStatuses, partial)` in `src/repositories/sqlite.js` (`UPDATE bookings SET status = ?, ... WHERE id = ? AND status IN (?)`) and `src/repositories/memory.js`.
2. In `BookingService.cancelBooking` (`src/services/bookingService.js`), we execute `compareAndSetBookingStatus(booking.id, ['paid'], { status: targetState, ... })` **before** calling `paymentGateway.refund` or `seatService.release`.
3. Only the single request whose `UPDATE` modifies `changes === 1` proceeds to issue the refund and release the seats; the losing concurrent request gets `null` and immediately throws `DomainError('INVALID_TRANSITION', ...)`.
4. The same compare-and-set pattern (`compareAndSetWaitlistStatus`) was applied to waitlist offer expiration and acceptance in `src/services/waitlistService.js` so expired offers release seats at most once.

### 5. Verification
Verified in `test/build8.test.js` (`Build 8 S09 Integration: Paid cancellations by distance, double cancel prevention, and single seat release`):
- Firing two concurrent `cancelBooking` calls via `Promise.allSettled` results in `1` `fulfilled` (`refunded`) and `1` `rejected` (`INVALID_TRANSITION`), with tier `sold` remaining strictly accurate.
