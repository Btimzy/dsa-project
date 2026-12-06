// SQLite database connection manager using built-in node:sqlite.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url));

function ensureEventColumns(db) {
  const columns = db.prepare('PRAGMA table_info(events)').all();
  if (columns.length === 0) {
    return;
  }
  const names = new Set(columns.map((c) => c.name));
  const migrations = [
    ['category', "TEXT NOT NULL DEFAULT ''"],
    ['description', "TEXT NOT NULL DEFAULT ''"],
    ['image_url', "TEXT NOT NULL DEFAULT ''"],
    ['ends_at', 'TEXT'],
  ];

  for (const [colName, colType] of migrations) {
    if (!names.has(colName)) {
      db.exec(`ALTER TABLE events ADD COLUMN ${colName} ${colType};`);
    }
  }
}

function ensureBookingColumns(db) {
  const columns = db.prepare('PRAGMA table_info(bookings)').all();
  if (columns.length === 0) {
    return;
  }
  const names = new Set(columns.map((c) => c.name));
  const migrations = [
    ['expires_at', 'TEXT'],
    ['expired_at', 'TEXT'],
    ['refund_cents', 'INTEGER'],
    ['refund_id', 'TEXT'],
    ['refunded_at', 'TEXT'],
    ['checked_in_at', 'TEXT'],
    ['checked_in_by', 'TEXT'],
  ];

  for (const [colName, colType] of migrations) {
    if (!names.has(colName)) {
      db.exec(`ALTER TABLE bookings ADD COLUMN ${colName} ${colType};`);
    }
  }
}

export function createDatabaseConnection(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  ensureEventColumns(db);
  ensureBookingColumns(db);
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf-8');
  db.exec(schemaSql);

  return db;
}
