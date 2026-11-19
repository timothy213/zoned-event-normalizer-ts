import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, normalizeToDate } from '../src/index.js';

// A fixed wall time in a zone with no DST on that date.
test('normalizes a plain winter time in New York', () => {
  const ms = normalize(
    { year: 2024, month: 1, day: 15, hour: 12, minute: 0 },
    'America/New_York',
  );
  // 2024-01-15T12:00:00-05:00 == 17:00:00Z
  assert.equal(ms, Date.UTC(2024, 0, 15, 17, 0, 0, 0));
});

test('normalizes a plain summer time in New York', () => {
  const ms = normalize(
    { year: 2024, month: 7, day: 15, hour: 12, minute: 0 },
    'America/New_York',
  );
  // 2024-07-15T12:00:00-04:00 == 16:00:00Z
  assert.equal(ms, Date.UTC(2024, 6, 15, 16, 0, 0, 0));
});

test('handles a zone east of UTC', () => {
  const ms = normalize(
    { year: 2024, month: 3, day: 1, hour: 9, minute: 30 },
    'Asia/Kolkata',
  );
  // IST is UTC+05:30 year round.
  assert.equal(ms, Date.UTC(2024, 2, 1, 4, 0, 0, 0));
});

test('handles a zone with a half-hour offset and DST', () => {
  const ms = normalize(
    { year: 2024, month: 10, day: 6, hour: 2, minute: 0 },
    'Australia/Lord_Howe',
  );
  // Lord Howe is UTC+10:30 in standard time; 2024-10-06 is after the
  // spring-forward transition (first Sunday in October), so UTC+11:00.
  assert.equal(ms, Date.UTC(2024, 9, 5, 15, 0, 0, 0));
});

// Spring forward in New York: 2024-03-10 02:00 -> 03:00.
// The wall time 02:30 does not exist.  Our policy: shift forward by the gap,
// producing 03:30 local == 07:30Z.
test('resolves a non-existent spring-forward time by shifting forward', () => {
  const ms = normalize(
    { year: 2024, month: 3, day: 10, hour: 2, minute: 30 },
    'America/New_York',
  );
  assert.equal(ms, Date.UTC(2024, 2, 10, 7, 30, 0, 0));
});

// Fall back in New York: 2024-11-03 02:00 -> 01:00.
// The wall time 01:30 happens twice.  Our policy: choose the first (earlier)
// occurrence, which is still on daylight time (UTC-4).
test('resolves an ambiguous fall-back time to the first occurrence', () => {
  const ms = normalize(
    { year: 2024, month: 11, day: 3, hour: 1, minute: 30 },
    'America/New_York',
  );
  // First 01:30 is at UTC-4: 05:30Z.
  assert.equal(ms, Date.UTC(2024, 10, 3, 5, 30, 0, 0));
});

test('honours seconds and milliseconds', () => {
  const ms = normalize(
    { year: 2024, month: 1, day: 1, hour: 0, minute: 0, second: 1, millisecond: 250 },
    'UTC',
  );
  assert.equal(ms, Date.UTC(2024, 0, 1, 0, 0, 1, 250));
});

test('normalizeToDate returns a Date with the same instant', () => {
  const wall = { year: 2024, month: 6, day: 1, hour: 8, minute: 0 };
  const ms = normalize(wall, 'Europe/London');
  const d = normalizeToDate(wall, 'Europe/London');
  assert.ok(d instanceof Date);
  assert.equal(d.getTime(), ms);
});

test('throws on an invalid zone name', () => {
  assert.throws(
    () => normalize({ year: 2024, month: 1, day: 1, hour: 0, minute: 0 }, 'Not/AZone'),
    /invalid time zone/,
  );
});

test('throws on a non-string zone', () => {
  assert.throws(
    () => normalize({ year: 2024, month: 1, day: 1, hour: 0, minute: 0 }, null),
    TypeError,
  );
});

test('accepts the UTC alias', () => {
  const ms = normalize({ year: 2024, month: 1, day: 1, hour: 0, minute: 0 }, 'UTC');
  assert.equal(ms, Date.UTC(2024, 0, 1, 0, 0, 0, 0));
});

test('handles a zone with a negative offset west of UTC', () => {
  const ms = normalize(
    { year: 2024, month: 1, day: 1, hour: 0, minute: 0 },
    'America/Los_Angeles',
  );
  // 2024-01-01T00:00:00-08:00 == 08:00:00Z
  assert.equal(ms, Date.UTC(2024, 0, 1, 8, 0, 0, 0));
});
