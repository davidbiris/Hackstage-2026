import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function openDb(file: string): DatabaseSync {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar_seed TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS friend_requests (
      id TEXT PRIMARY KEY,
      from_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS friendships (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, friend_id)
    );
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      PRIMARY KEY (group_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slot_id TEXT NOT NULL,
      PRIMARY KEY (user_id, slot_id)
    );
    CREATE TABLE IF NOT EXISTS profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      json TEXT NOT NULL
    );
    -- Night-card answers per set (overlay over schedule/contracts/fixtures/attendance.json, which is never written).
    CREATE TABLE IF NOT EXISTS attendance (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      night INTEGER NOT NULL,
      slot_id TEXT NOT NULL,
      inferred INTEGER NOT NULL,
      confirmed INTEGER,
      stayed TEXT,
      confirmed_at TEXT,
      PRIMARY KEY (user_id, night, slot_id)
    );
    -- Night-level answers; a row here means the user answered that night's card.
    CREATE TABLE IF NOT EXISTS attendance_nights (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      night INTEGER NOT NULL,
      stayed_after_last_set INTEGER,
      between_sets TEXT,
      unplanned_slot_ids TEXT NOT NULL,
      answered_at TEXT NOT NULL,
      PRIMARY KEY (user_id, night)
    );
    -- STAND-IN for Marius's creators store: overrides over schedule/contracts/fixtures/content.json.
    CREATE TABLE IF NOT EXISTS content_overrides (
      content_id TEXT PRIMARY KEY,
      captions TEXT,
      status TEXT,
      updated_at TEXT NOT NULL
    );
    -- Wrapped usage (POST /api/me/wrapped/event): one row per open or share. Only counted in /api/admin/stats.
    CREATE TABLE IF NOT EXISTS wrapped_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    -- Organizer demo switches (/api/admin/demo), key -> JSON value. Missing key = default.
    CREATE TABLE IF NOT EXISTS admin_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  return db
}
