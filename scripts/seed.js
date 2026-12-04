// Database seeding script.
// Populates SQLite with initial users (with salted scrypt password hashes),
// published events, ticket tiers, and door staff assignments for demo readiness.

import { createDatabaseConnection } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { hashPassword } from '../src/lib/password.js';

const DEMO_PASSWORD = 'Password123!';

export async function seedDatabase(db) {
  const connection = db || createDatabaseConnection();
  const repo = createSqliteRepository(connection);
  const eventService = createEventService(repo);

  const defaultHash = await hashPassword(DEMO_PASSWORD);
  const now = new Date().toISOString();

  // 1. Seed users with hashed passwords
  const users = [
    { id: 'org_001', email: 'organizer@lagostech.com', role: 'organizer', passwordHash: defaultHash, createdAt: now },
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

  // 2. Check if events already exist
  const existingEvents = await repo.listEvents();
  if (existingEvents.length > 0) {
    console.log(`Database already seeded with ${existingEvents.length} events.`);
    return { eventCount: existingEvents.length };
  }

  // 3. Seed Event 1: Lagos Tech Fest
  const evt1 = await eventService.createEvent('org_001', {
    title: 'Lagos Tech Fest 2027',
    city: 'Lagos',
    venue: 'Landmark Centre, Victoria Island',
    startsAt: '2027-06-20T18:00:00Z',
  });
  await eventService.addTier('org_001', evt1.id, {
    name: 'Early Bird (Sold Out)',
    priceCents: 250_000,
    capacity: 10,
  });
  const evt1WithTiers = await eventService.getEventById(evt1.id, { requesterId: 'org_001' });
  const earlyBirdTier = evt1WithTiers.tiers.find((t) => t.name.startsWith('Early Bird'));
  if (earlyBirdTier) {
    await repo.updateTier(earlyBirdTier.id, { sold: 10 });
  }
  await eventService.addTier('org_001', evt1.id, {
    name: 'General Admission',
    priceCents: 500_000,
    capacity: 100,
  });
  await eventService.addTier('org_001', evt1.id, {
    name: 'VIP Pass',
    priceCents: 1_500_000,
    capacity: 25,
  });
  await eventService.publishEvent('org_001', evt1.id);
  await eventService.assignStaff('org_001', evt1.id, { userId: 'staff_001' });

  // 4. Seed Event 2: Abuja Jazz Night
  const evt2 = await eventService.createEvent('org_001', {
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'Transcorp Hilton Congress Hall',
    startsAt: '2027-07-05T19:00:00Z',
  });
  await eventService.addTier('org_001', evt2.id, {
    name: 'Standard Ticket',
    priceCents: 750_000,
    capacity: 50,
  });
  await eventService.publishEvent('org_001', evt2.id);
  await eventService.assignStaff('org_001', evt2.id, { userId: 'staff_001' });

  console.log('Database seeded successfully:');
  console.log(`- 4 users seeded (organizer, attendees, staff; password: ${DEMO_PASSWORD})`);
  console.log(`- 2 events published with ticket tiers and staff assignments`);

  return { eventCount: 2 };
}

// Run directly from CLI
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seedDatabase().catch((err) => {
    console.error('Failed to seed database:', err);
    process.exit(1);
  });
}
