// Database seeding script.
// Populates SQLite idempotently with demo users, 18 published Nigerian events across 7 categories,
// varied ticket tiers (whole kobo/cents), cover artwork paths, and door staff assignments.

import { createDatabaseConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { hashPassword } from '../src/lib/password.js';

const DEMO_PASSWORD = 'Password123!';

export const CATALOG_EVENTS = [
  // --- Music & Entertainment ---
  {
    organizerId: 'org_001',
    title: 'Abuja Jazz Night',
    category: 'Music & Entertainment',
    city: 'Abuja',
    venue: 'Transcorp Hilton Congress Hall',
    startsAt: '2027-03-19T19:00:00Z',
    endsAt: '2027-03-19T23:00:00Z',
    imageUrl: 'images/events/abuja-jazz.svg',
    description:
      'An intimate candlelit evening of contemporary Nigerian jazz, brass ensembles, and soulful acoustic sets curated in the heart of Maitama.',
    tiers: [
      { name: 'Standard Ticket', priceCents: 750_000, capacity: 80 },
      { name: 'VIP Table Seat', priceCents: 2_000_000, capacity: 25 },
    ],
  },
  {
    organizerId: 'org_002',
    title: 'Lagos Live Music Festival',
    category: 'Music & Entertainment',
    city: 'Lagos',
    venue: 'Tafawa Balewa Square, Lagos Island',
    startsAt: '2027-04-17T16:00:00Z',
    endsAt: '2027-04-17T23:30:00Z',
    imageUrl: 'images/events/lagos-music-fest.svg',
    description:
      'An open-air live concert featuring multi-band performances, festival sound stages, and sunset sets celebrating West African live musicianship.',
    tiers: [
      { name: 'Early Bird (Sold Out)', priceCents: 800_000, capacity: 20, initialSold: 20 },
      { name: 'Regular Admission', priceCents: 1_500_000, capacity: 300 },
      { name: 'VIP Lounge Deck', priceCents: 4_500_000, capacity: 50 },
    ],
  },
  {
    organizerId: 'org_002',
    title: 'Afrobeats Night Experience',
    category: 'Music & Entertainment',
    city: 'Port Harcourt',
    venue: 'Aztech Arcum Arena, Stadium Road',
    startsAt: '2027-05-08T20:00:00Z',
    endsAt: '2027-05-09T02:00:00Z',
    imageUrl: 'images/events/afrobeats-night.svg',
    description:
      'A high-energy showcase of live Afrobeats rhythms, guest DJs, choreographed percussion sets, and late-night Garden City sound culture.',
    tiers: [
      { name: 'Regular', priceCents: 1_000_000, capacity: 200 },
      { name: 'Premium Balcony', priceCents: 3_500_000, capacity: 40 },
    ],
  },

  // --- Technology & Innovation ---
  {
    organizerId: 'org_001',
    title: 'Lagos Tech Fest 2027',
    category: 'Technology & Innovation',
    city: 'Lagos',
    venue: 'Landmark Centre, Victoria Island',
    startsAt: '2027-02-20T09:00:00Z',
    endsAt: '2027-02-20T18:00:00Z',
    imageUrl: 'images/events/lagos-tech-fest.svg',
    description:
      'West Africa’s flagship engineering, fintech, and product conference featuring technical keynotes, live product demos, and founder roundtables.',
    tiers: [
      { name: 'Early Bird (Sold Out)', priceCents: 250_000, capacity: 10, initialSold: 10 },
      { name: 'General Admission', priceCents: 500_000, capacity: 150 },
      { name: 'VIP Pass', priceCents: 1_500_000, capacity: 30 },
    ],
  },
  {
    organizerId: 'org_001',
    title: 'Nigeria AI and Innovation Summit',
    category: 'Technology & Innovation',
    city: 'Abuja',
    venue: 'International Conference Centre, Garki',
    startsAt: '2027-03-27T09:30:00Z',
    endsAt: '2027-03-27T17:30:00Z',
    imageUrl: 'images/events/nigeria-ai-summit.svg',
    description:
      'Applied machine learning talks, policy panels, and real-world engineering tracks exploring AI infrastructure, local language models, and civic tech.',
    tiers: [
      { name: 'Student Pass', priceCents: 300_000, capacity: 80 },
      { name: 'Standard Delegate', priceCents: 1_200_000, capacity: 140 },
      { name: 'Executive VIP', priceCents: 3_000_000, capacity: 35 },
    ],
  },
  {
    organizerId: 'org_001',
    title: 'Developers Connect Nigeria',
    category: 'Technology & Innovation',
    city: 'Enugu',
    venue: 'The Dome Event Centre, New Haven',
    startsAt: '2027-04-24T10:00:00Z',
    endsAt: '2027-04-24T17:00:00Z',
    imageUrl: 'images/events/developers-connect.svg',
    description:
      'Hands-on software architecture sessions, open-source lightning talks, and live debugging clinics bringing eastern Nigeria builders together.',
    tiers: [
      { name: 'Community Pass', priceCents: 0, capacity: 60 },
      { name: 'Builder Pro Pass', priceCents: 400_000, capacity: 100 },
    ],
  },

  // --- Business & Entrepreneurship ---
  {
    organizerId: 'org_001',
    title: 'African Startup and Entrepreneurship Summit',
    category: 'Business & Entrepreneurship',
    city: 'Lagos',
    venue: 'Eko Convention Centre, Victoria Island',
    startsAt: '2027-05-15T09:00:00Z',
    endsAt: '2027-05-15T18:00:00Z',
    imageUrl: 'images/events/african-startup-summit.svg',
    description:
      'Venture pitch stages, operator playbooks, and cross-border expansion panels connecting growth-stage founders with institutional investors.',
    tiers: [
      { name: 'Early Bird Founder', priceCents: 1_000_000, capacity: 40 },
      { name: 'Regular Delegate', priceCents: 1_800_000, capacity: 160 },
      { name: 'Investor VIP', priceCents: 5_000_000, capacity: 30 },
    ],
  },
  {
    organizerId: 'org_001',
    title: 'Business Growth Masterclass',
    category: 'Business & Entrepreneurship',
    city: 'Kaduna',
    venue: 'Barnawa Innovation Hub, Kaduna South',
    startsAt: '2027-04-03T10:00:00Z',
    endsAt: '2027-04-03T16:00:00Z',
    imageUrl: 'images/events/business-masterclass.svg',
    description:
      'Practical financial modelling, supply-chain scaling, and customer retention strategies designed for SME owners across northern Nigeria.',
    tiers: [
      { name: 'Regular', priceCents: 600_000, capacity: 70 },
      { name: 'Premium Workbook Pass', priceCents: 1_400_000, capacity: 20 },
    ],
  },
  {
    organizerId: 'org_002',
    title: 'Young Entrepreneurs Networking Night',
    category: 'Business & Entrepreneurship',
    city: 'Ibadan',
    venue: 'Premier Hotel Ballroom, Mokola Hill',
    startsAt: '2027-03-12T18:00:00Z',
    endsAt: '2027-03-12T22:00:00Z',
    imageUrl: 'images/events/entrepreneurs-night.svg',
    description:
      'Structured speed-networking rounds, fireside founder chats, and mentor office hours over dinner in a relaxed hillside setting.',
    tiers: [
      { name: 'Standard Entry', priceCents: 550_000, capacity: 90 },
      { name: 'VIP Mixer Table', priceCents: 1_500_000, capacity: 25 },
    ],
  },

  // --- Education & Learning ---
  {
    organizerId: 'org_001',
    title: 'Digital Skills Bootcamp',
    category: 'Education & Learning',
    city: 'Ibadan',
    venue: 'Lead City Innovation Hall, Challenge',
    startsAt: '2027-02-28T09:30:00Z',
    endsAt: '2027-02-28T16:30:00Z',
    imageUrl: 'images/events/digital-skills.svg',
    description:
      'Full-day guided labs covering data literacy, modern web fundamentals, and cloud productivity tools for students and career switchers.',
    tiers: [
      { name: 'Community Free Seat', priceCents: 0, capacity: 40 },
      { name: 'Certificate Track', priceCents: 350_000, capacity: 80 },
    ],
  },
  {
    organizerId: 'org_002',
    title: 'UI/UX Design Masterclass',
    category: 'Education & Learning',
    city: 'Lagos',
    venue: 'Zone Tech Park, Gbagada',
    startsAt: '2027-03-21T10:00:00Z',
    endsAt: '2027-03-21T17:00:00Z',
    imageUrl: 'images/events/uiux-masterclass.svg',
    description:
      'Interactive product design studio covering design systems, accessibility audits, usability testing, and live portfolio critiques.',
    tiers: [
      { name: 'Early Bird', priceCents: 750_000, capacity: 25 },
      { name: 'Regular', priceCents: 1_250_000, capacity: 65 },
      { name: 'Portfolio Review Premium', priceCents: 2_200_000, capacity: 15 },
    ],
  },
  {
    organizerId: 'org_001',
    title: 'Career Development Workshop',
    category: 'Education & Learning',
    city: 'Kaduna',
    venue: 'Ahmadu Bello Auditorium, Ungwan Rimi',
    startsAt: '2027-05-22T10:00:00Z',
    endsAt: '2027-05-22T15:30:00Z',
    imageUrl: 'images/events/career-workshop.svg',
    description:
      'Mock technical and executive interviews, CV clinics, and negotiation seminars led by hiring managers and talent partners.',
    tiers: [
      { name: 'General Seat', priceCents: 250_000, capacity: 120 },
      { name: '1-on-1 Coaching VIP', priceCents: 800_000, capacity: 30 },
    ],
  },

  // --- Sports & Fitness ---
  {
    organizerId: 'org_002',
    title: 'Abuja Football Tournament',
    category: 'Sports & Fitness',
    city: 'Abuja',
    venue: 'Moshood Abiola National Stadium Pitch B',
    startsAt: '2027-04-10T08:00:00Z',
    endsAt: '2027-04-10T18:00:00Z',
    imageUrl: 'images/events/abuja-football.svg',
    description:
      'Sixteen regional amateur clubs compete in an all-day knockout cup complete with stadium commentary, fan zones, and youth skills clinics.',
    tiers: [
      { name: 'Terrace Pass', priceCents: 200_000, capacity: 400 },
      { name: 'Covered Stand', priceCents: 500_000, capacity: 150 },
      { name: 'Pitchside VIP', priceCents: 1_500_000, capacity: 40 },
    ],
  },
  {
    organizerId: 'org_002',
    title: 'Lagos Fitness and Wellness Festival',
    category: 'Sports & Fitness',
    city: 'Lagos',
    venue: 'Muri Okunola Park, Victoria Island',
    startsAt: '2027-06-05T07:00:00Z',
    endsAt: '2027-06-05T15:00:00Z',
    imageUrl: 'images/events/lagos-fitness.svg',
    description:
      'Sunrise group HIIT sessions, outdoor yoga lawns, endurance challenges, and sports nutrition booths curated by certified fitness coaches.',
    tiers: [
      { name: 'Morning Session', priceCents: 450_000, capacity: 120 },
      { name: 'All-Day Wellness VIP', priceCents: 1_200_000, capacity: 45 },
    ],
  },

  // --- Food & Lifestyle ---
  {
    organizerId: 'org_002',
    title: 'Lagos Food and Culture Festival',
    category: 'Food & Lifestyle',
    city: 'Lagos',
    venue: 'Muri Okunola Park, Victoria Island',
    startsAt: '2027-06-19T12:00:00Z',
    endsAt: '2027-06-19T21:00:00Z',
    imageUrl: 'images/events/lagos-food-fest.svg',
    description:
      'Open-flame culinary pavilions, regional tasting trails, live chef cook-offs, and artisanal beverage pairings in Victoria Island.',
    tiers: [
      { name: 'Regular Tasting Pass', priceCents: 600_000, capacity: 220 },
      { name: 'Chef Table VIP', priceCents: 2_000_000, capacity: 35 },
    ],
  },
  {
    organizerId: 'org_002',
    title: 'Nigerian Street Food Experience',
    category: 'Food & Lifestyle',
    city: 'Port Harcourt',
    venue: 'Pleasure Park Arena, Aba Road',
    startsAt: '2027-05-29T13:00:00Z',
    endsAt: '2027-05-29T22:00:00Z',
    imageUrl: 'images/events/street-food-ph.svg',
    description:
      'Celebrate authentic Bole and grilled fish, suya craft pits, palm-wine lounges, and live acoustic sets across the evening bazaar.',
    tiers: [
      { name: 'General Admission', priceCents: 400_000, capacity: 200 },
      { name: 'Tasting VIP', priceCents: 1_100_000, capacity: 40 },
    ],
  },

  // --- Arts & Culture ---
  {
    organizerId: 'org_002',
    title: 'African Art and Creativity Exhibition',
    category: 'Arts & Culture',
    city: 'Enugu',
    venue: 'National Museum of Unity Courtyard',
    startsAt: '2027-04-18T11:00:00Z',
    endsAt: '2027-04-18T19:00:00Z',
    imageUrl: 'images/events/african-art-expo.svg',
    description:
      'Contemporary paintings, bronze sculptures, textile installations, and live curator walkthroughs showcasing emerging Nigerian visual artists.',
    tiers: [
      { name: 'Gallery Day Pass', priceCents: 350_000, capacity: 100 },
      { name: 'Collector Preview VIP', priceCents: 1_200_000, capacity: 25 },
    ],
  },
  {
    organizerId: 'org_002',
    title: 'Cultural Heritage Celebration',
    category: 'Arts & Culture',
    city: 'Jos',
    venue: 'Jos Wildlife Park Amphitheatre',
    startsAt: '2027-06-12T10:00:00Z',
    endsAt: '2027-06-12T18:00:00Z',
    imageUrl: 'images/events/cultural-heritage-jos.svg',
    description:
      'Traditional Plateau dance troupes, woven craft showcases, storytelling circles, and cultural ensemble performances in the cool highlands.',
    tiers: [
      { name: 'Regular Entry', priceCents: 300_000, capacity: 180 },
      { name: 'Royal Patron Pass', priceCents: 1_000_000, capacity: 35 },
    ],
  },
];

export async function seedDatabase(db) {
  const connection = db || createDatabaseConnection();
  const repo = createSqliteRepository(connection);
  const eventService = createEventService(repo);

  const defaultHash = await hashPassword(DEMO_PASSWORD);
  const now = new Date().toISOString();

  // 1. Seed users with hashed passwords (preserving existing accounts)
  const users = [
    { id: 'org_001', email: 'organizer@lagostech.com', role: 'organizer', passwordHash: defaultHash, createdAt: now },
    { id: 'org_002', email: 'events@naijacreative.ng', role: 'organizer', passwordHash: defaultHash, createdAt: now },
    { id: 'att_001', email: 'attendee.ada@gmail.com', role: 'attendee', passwordHash: defaultHash, createdAt: now },
    { id: 'att_002', email: 'attendee.bayo@gmail.com', role: 'attendee', passwordHash: defaultHash, createdAt: now },
    { id: 'staff_001', email: 'staff.door@lagostech.com', role: 'staff', passwordHash: defaultHash, createdAt: now },
  ];

  const insertUserStmt = connection.prepare(`
    INSERT INTO users (id, email, role, password_hash, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET password_hash = COALESCE(users.password_hash, excluded.password_hash)
  `);

  for (const user of users) {
    insertUserStmt.run(user.id, user.email, user.role, user.passwordHash, user.createdAt);
  }

  // 2. Idempotently synchronize catalog events (never create duplicate titles)
  const existingEvents = await repo.listEvents();
  const existingByTitle = new Map(
    existingEvents.map((evt) => [evt.title.trim().toLowerCase(), evt])
  );

  let createdCount = 0;
  let updatedCount = 0;

  for (const spec of CATALOG_EVENTS) {
    const key = spec.title.trim().toLowerCase();
    const existing = existingByTitle.get(key);

    if (existing) {
      const needsMetadataBackfill =
        !existing.category || !existing.description || !existing.imageUrl || !existing.endsAt;

      if (needsMetadataBackfill) {
        await eventService.updateEvent(existing.organizerId, existing.id, {
          category: existing.category || spec.category,
          description: existing.description || spec.description,
          imageUrl: existing.imageUrl || spec.imageUrl,
          endsAt: existing.endsAt || spec.endsAt,
        });
        updatedCount += 1;
      }
      continue;
    }

    const created = await eventService.createEvent(spec.organizerId, {
      title: spec.title,
      city: spec.city,
      venue: spec.venue,
      category: spec.category,
      description: spec.description,
      imageUrl: spec.imageUrl,
      startsAt: spec.startsAt,
      endsAt: spec.endsAt,
    });

    for (const tierSpec of spec.tiers) {
      const tier = await eventService.addTier(spec.organizerId, created.id, {
        name: tierSpec.name,
        priceCents: tierSpec.priceCents,
        capacity: tierSpec.capacity,
      });
      if (tierSpec.initialSold && tierSpec.initialSold > 0) {
        await repo.updateTier(tier.id, {
          sold: Math.min(tierSpec.capacity, tierSpec.initialSold),
        });
      }
    }

    await eventService.publishEvent(spec.organizerId, created.id);
    await eventService.assignStaff(spec.organizerId, created.id, { userId: 'staff_001' });
    existingByTitle.set(key, created);
    createdCount += 1;
  }

  const allEvents = await repo.listEvents();
  console.log(
    `Seed complete: ${allEvents.length} total events (${createdCount} created, ${updatedCount} backfilled).`
  );

  return { eventCount: allEvents.length, createdCount, updatedCount };
}

// Run directly from CLI
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seedDatabase().catch((err) => {
    console.error('Failed to seed database:', err);
    process.exit(1);
  });
}
