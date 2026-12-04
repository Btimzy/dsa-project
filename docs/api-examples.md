# API Examples & curl Reference

All endpoints accept and return JSON. Protected routes authenticate the caller via `Authorization: Bearer <token>` returned by `/api/auth/signup` or `/api/auth/login`.

---

### 0. Sign Up & Log In

**Sign Up (`POST /api/auth/signup`):**
```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{
    "email": "organizer@lagostech.com",
    "password": "Password123!",
    "role": "organizer"
  }'
```

**Response (`201 Created`):**
```json
{
  "user": {
    "id": "e4c84a2b-3129-45e6-993d-49d685fa6901",
    "email": "organizer@lagostech.com",
    "role": "organizer",
    "createdAt": "2026-10-28T14:00:00.000Z"
  },
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Log In (`POST /api/auth/login`):**
```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "organizer@lagostech.com",
    "password": "Password123!"
  }'
```

**Current User (`GET /api/auth/me`):**
```bash
curl http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer <TOKEN>"
```

---

### 1. Create Event (Organizer)

**Request:**
```bash
curl -X POST http://localhost:3000/api/events \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORG_TOKEN>" \
  -d '{
    "title": "Lagos Tech Fest 2026",
    "city": "Lagos",
    "venue": "Landmark Centre",
    "startsAt": "2026-11-20T18:00:00Z"
  }'
```

**Response (`201 Created`):**
```json
{
  "id": "e4c84a2b-3129-45e6-993d-49d685fa6901",
  "organizerId": "org_001",
  "title": "Lagos Tech Fest 2026",
  "city": "Lagos",
  "venue": "Landmark Centre",
  "startsAt": "2026-11-20T18:00:00.000Z",
  "status": "draft",
  "tierIds": [],
  "createdAt": "2026-10-28T14:00:00.000Z"
}
```

---

### 2. Add Ticket Tier (Organizer Owner)

**Request:**
```bash
curl -X POST http://localhost:3000/api/events/e4c84a2b-3129-45e6-993d-49d685fa6901/tiers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORG_TOKEN>" \
  -d '{
    "name": "General Admission",
    "priceCents": 500000,
    "capacity": 100
  }'
```

**Response (`201 Created`):**
```json
{
  "id": "787bb715-cfef-4c6e-82d2-43bbdcb06579",
  "eventId": "e4c84a2b-3129-45e6-993d-49d685fa6901",
  "name": "General Admission",
  "priceCents": 500000,
  "capacity": 100,
  "sold": 0,
  "createdAt": "2026-10-28T14:01:00.000Z"
}
```

---

### 3. Publish / Unpublish Event (Organizer Owner)

**Publish:**
```bash
curl -X POST http://localhost:3000/api/events/e4c84a2b-3129-45e6-993d-49d685fa6901/publish \
  -H "Authorization: Bearer <ORG_TOKEN>"
```

**Unpublish:**
```bash
curl -X POST http://localhost:3000/api/events/e4c84a2b-3129-45e6-993d-49d685fa6901/unpublish \
  -H "Authorization: Bearer <ORG_TOKEN>"
```

---

### 4. Search, Filter, and View Events (Public)

**Search:**
```bash
curl "http://localhost:3000/api/events?q=Lagos&city=Lagos&maxPriceCents=600000&sortBy=date"
```

**Single Event with Tiers:**
```bash
curl "http://localhost:3000/api/events/e4c84a2b-3129-45e6-993d-49d685fa6901"
```

---

### 5. Book Tickets & View Own Bookings (Attendee)

**Create Booking:**
```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>" \
  -d '{
    "tierId": "787bb715-cfef-4c6e-82d2-43bbdcb06579",
    "quantity": 2
  }'
```

**List My Own Bookings:**
```bash
curl http://localhost:3000/api/bookings \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>"
```

---

### 6. Pay for Booking (Simulated Mock Payment)

**Successful Payment:**
```bash
curl -X POST http://localhost:3000/api/bookings/8M4KF79T/pay \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>" \
  -d '{
    "shouldDecline": false
  }'
```

**Declined Payment (`402 Payment Required`):**
```bash
curl -X POST http://localhost:3000/api/bookings/8M4KF79T/pay \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>" \
  -d '{
    "shouldDecline": true,
    "declineReason": "Insufficient funds"
  }'
```

---

### 7. Cancel Unpaid Booking

```bash
curl -X POST http://localhost:3000/api/bookings/8M4KF79T/cancel \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>"
```


---

### 8. Preview Refund & Cancel Paid Booking

**Preview Refund:**
```bash
curl http://localhost:3000/api/bookings/8M4KF79T/refund-preview \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>"
```

**Cancel Paid Booking (Policy Refund):**
```bash
curl -X POST http://localhost:3000/api/bookings/8M4KF79T/cancel \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>"
```

---

### 9. Join & Accept Waitlist (Sold-Out Tiers)

**Join Waitlist:**
```bash
curl -X POST http://localhost:3000/api/waitlist \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>" \
  -d '{
    "tierId": "787bb715-cfef-4c6e-82d2-43bbdcb06579",
    "quantity": 1
  }'
```

**List My Waitlist Entries & Offers:**
```bash
curl http://localhost:3000/api/waitlist/me \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>"
```

**Accept Waitlist Offer:**
```bash
curl -X POST http://localhost:3000/api/waitlist/<ENTRY_ID>/accept \
  -H "Authorization: Bearer <ATTENDEE_TOKEN>"
```


---

### 10. Assign Door Staff & QR Check-In (Build 9)

**Assign Staff Member to Event (Organizer Owner):**
```bash
curl -X POST http://localhost:3000/api/organizer/events/<EVENT_ID>/staff \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ORG_TOKEN>" \
  -d '{
    "email": "staff.door@lagostech.com"
  }'
```

**List Assigned Events (Staff):**
```bash
curl http://localhost:3000/api/staff/events \
  -H "Authorization: Bearer <STAFF_TOKEN>"
```

**Scan Signed QR Ticket at Door (Assigned Staff):**
```bash
curl -X POST http://localhost:3000/api/checkin/scan \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <STAFF_TOKEN>" \
  -d '{
    "qrPayload": "TIXORA1.eyJ2IjoxLCJyZWYiOi..."
  }'
```
