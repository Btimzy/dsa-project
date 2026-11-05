// Mock data store for Build 6 frontend.
// Contains realistic events, tiers (including sold out, few seats left, and ample seats),
// and bookings that simulate the backend API response shapes.

export function createInitialData() {
  const events = [
    {
      id: 'evt-lagos-tech-fest',
      organizerId: 'org_001',
      title: 'Lagos Tech Fest 2026',
      city: 'Lagos',
      venue: 'Landmark Centre, Victoria Island',
      startsAt: '2026-11-20T18:00:00.000Z',
      status: 'published',
      createdAt: '2026-10-01T10:00:00.000Z',
    },
    {
      id: 'evt-afrobeats-live',
      organizerId: 'org_002',
      title: 'Afrobeats Live Arena',
      city: 'Lagos',
      venue: 'Eko Convention Centre',
      startsAt: '2026-12-05T19:30:00.000Z',
      status: 'published',
      createdAt: '2026-10-05T12:00:00.000Z',
    },
    {
      id: 'evt-abuja-ai-summit',
      organizerId: 'org_001',
      title: 'Abuja AI & Data Summit',
      city: 'Abuja',
      venue: 'International Conference Centre',
      startsAt: '2026-11-28T09:00:00.000Z',
      status: 'published',
      createdAt: '2026-10-10T08:00:00.000Z',
    },
    {
      id: 'evt-ph-dev-con',
      organizerId: 'org_003',
      title: 'Port Harcourt Developers Connect',
      city: 'Port Harcourt',
      venue: 'Golden Tulip Hotel',
      startsAt: '2026-12-12T10:00:00.000Z',
      status: 'published',
      createdAt: '2026-10-12T09:30:00.000Z',
    },
    {
      id: 'evt-ibadan-design-craft',
      organizerId: 'org_004',
      title: 'Ibadan Product & Design Craft',
      city: 'Ibadan',
      venue: 'Jogor Centre, Ibadan',
      startsAt: '2026-11-15T11:00:00.000Z',
      status: 'published',
      createdAt: '2026-10-15T14:00:00.000Z',
    },
  ];

  const tiers = [
    // Lagos Tech Fest
    {
      id: 'tier-ltf-early-bird',
      eventId: 'evt-lagos-tech-fest',
      name: 'Early Bird',
      priceCents: 250000, // ₦2,500
      capacity: 50,
      sold: 50, // SOLD OUT!
      createdAt: '2026-10-01T10:05:00.000Z',
    },
    {
      id: 'tier-ltf-general',
      eventId: 'evt-lagos-tech-fest',
      name: 'General Admission',
      priceCents: 500000, // ₦5,000
      capacity: 100,
      sold: 20, // 80 seats left
      createdAt: '2026-10-01T10:06:00.000Z',
    },
    {
      id: 'tier-ltf-vip',
      eventId: 'evt-lagos-tech-fest',
      name: 'VIP Experience',
      priceCents: 1500000, // ₦15,000
      capacity: 20,
      sold: 18, // 2 seats left! Tests max picker ceiling
      createdAt: '2026-10-01T10:07:00.000Z',
    },

    // Afrobeats Live Arena
    {
      id: 'tier-ala-regular',
      eventId: 'evt-afrobeats-live',
      name: 'Regular Standing',
      priceCents: 750000, // ₦7,500
      capacity: 200,
      sold: 45,
      createdAt: '2026-10-05T12:05:00.000Z',
    },
    {
      id: 'tier-ala-vip-table',
      eventId: 'evt-afrobeats-live',
      name: 'VIP Table for 5',
      priceCents: 5000000, // ₦50,000
      capacity: 10,
      sold: 10, // Sold out
      createdAt: '2026-10-05T12:06:00.000Z',
    },

    // Abuja AI Summit
    {
      id: 'tier-aai-student',
      eventId: 'evt-abuja-ai-summit',
      name: 'Student Pass',
      priceCents: 100000, // ₦1,000
      capacity: 40,
      sold: 15,
      createdAt: '2026-10-10T08:05:00.000Z',
    },
    {
      id: 'tier-aai-standard',
      eventId: 'evt-abuja-ai-summit',
      name: 'Delegate Pass',
      priceCents: 350000, // ₦3,500
      capacity: 80,
      sold: 10,
      createdAt: '2026-10-10T08:06:00.000Z',
    },

    // Port Harcourt Developers Connect
    {
      id: 'tier-ph-free',
      eventId: 'evt-ph-dev-con',
      name: 'Community Access (Free)',
      priceCents: 0, // ₦0
      capacity: 150,
      sold: 90,
      createdAt: '2026-10-12T09:35:00.000Z',
    },

    // Ibadan Product & Design Craft
    {
      id: 'tier-ibadan-workshop',
      eventId: 'evt-ibadan-design-craft',
      name: 'Full Day Workshop',
      priceCents: 200000, // ₦2,000
      capacity: 60,
      sold: 60, // Sold out
      createdAt: '2026-10-15T14:05:00.000Z',
    },
  ];

  const bookings = [];

  return { events, tiers, bookings };
}

let state = createInitialData();

export function getMockState() {
  return state;
}

export function resetMockData() {
  state = createInitialData();
  return state;
}
