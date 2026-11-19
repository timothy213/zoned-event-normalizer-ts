// core.js — pure logic, no I/O.
//
// Normalizing a wall-clock time in a named zone to UTC epoch milliseconds is
// harder than it looks because two DST situations make the mapping ambiguous:
//
//   1. Non-existent (spring-forward) times.  In a zone that springs forward at
//      02:00 local, the wall clock reads 02:00 -> 03:00 and the local hour
//      02:30 does not exist.  We resolve this by shifting forward by the size
//      of the gap (30 minutes), which is the behaviour most schedulers want:
//      "run at 02:30" becomes "run at the first instant that hour exists",
//      i.e. 03:30 local.
//
//   2. Ambiguous (fall-back) times.  When the clock repeats an hour, the same
//      wall time maps to two instants.  We always choose the *first* (earlier)
//      occurrence, which matches the "first chance to run" interpretation.
//
// We deliberately do not silently pick a zone offset from the host: the caller
// must supply a valid IANA identifier, and an invalid one throws.

/**
 * @param {number} ms
 * @returns {Date}
 */
function dateFromMs(ms) {
  return new Date(ms);
}

/**
 * Build a UTC epoch-millisecond value from a wall-clock reading plus a known
 * offset.  The offset is the number of minutes *east* of UTC (e.g. +120 for
 * UTC+2, -300 for UTC-5).  We keep the arithmetic explicit so the round-trip
 * through Date.UTC is obvious.
 *
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day 1-31
 * @param {number} hour 0-23
 * @param {number} minute 0-59
 * @param {number} second 0-59
 * @param {number} ms 0-999
 * @param {number} offsetMinutes minutes east of UTC
 * @returns {number}
 */
function wallToUtcMs(year, month, day, hour, minute, second, ms, offsetMinutes) {
  const utcFromWall = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  return utcFromWall - offsetMinutes * 60 * 1000;
}

/**
 * Ask the runtime for the offset that a zone had at a particular instant.
 * Intl.DateTimeFormat is the only standard-library way to do this without
 * shipping a timezone database, so we use it.  `timeZoneName: 'longOffset'`
 * yields strings like "GMT+02:00" or "GMT-05:00".
 *
 * @param {string} zone IANA identifier
 * @param {number} utcMs
 * @returns {number} offset in minutes east of UTC
 */
function offsetMinutesAt(zone, utcMs) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    timeZoneName: 'longOffset',
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const tzPart = parts.find((p) => p.type === 'timeZoneName');
  if (!tzPart) {
    throw new Error(`could not read offset for zone ${zone}`);
  }
  const text = tzPart.value; // e.g. "GMT+02:00" or "GMT"
  if (text === 'GMT' || text === 'UTC') return 0;
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(text);
  if (!m) {
    throw new Error(`unrecognised offset format: ${text}`);
  }
  const sign = m[1] === '-' ? -1 : 1;
  const hours = Number(m[2]);
  const minutes = Number(m[3]);
  return sign * (hours * 60 + minutes);
}

/**
 * Validate an IANA zone name.  Throwing here rather than producing NaN later
 * keeps the failure close to the bad input.
 *
 * @param {string} zone
 */
function assertValidZone(zone) {
  if (typeof zone !== 'string' || zone.length === 0) {
    throw new TypeError('zone must be a non-empty string');
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
  } catch (_err) {
    throw new RangeError(`invalid time zone: ${zone}`);
  }
}

/**
 * Normalize a wall-clock time in a named zone to UTC epoch milliseconds.
 *
 * @param {{year:number, month:number, day:number, hour:number, minute:number, second?:number, millisecond?:number}} wall
 * @param {string} zone IANA identifier, e.g. "America/New_York"
 * @returns {number} UTC epoch milliseconds
 */
export function normalize(wall, zone) {
  assertValidZone(zone);

  const {
    year,
    month,
    day,
    hour,
    minute,
    second = 0,
    millisecond = 0,
  } = wall;

  // First guess: treat the wall time as if it were UTC, then ask what offset
  // the zone had at that instant.  For most instants this is already correct.
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
  const offset1 = offsetMinutesAt(zone, guessUtc);
  const candidate1 = wallToUtcMs(year, month, day, hour, minute, second, millisecond, offset1);

  // The offset may have changed between the guess and the candidate (DST
  // boundary).  Re-ask and see whether we land on a stable answer.
  const offset2 = offsetMinutesAt(zone, candidate1);
  if (offset2 === offset1) {
    return candidate1;
  }

  const candidate2 = wallToUtcMs(year, month, day, hour, minute, second, millisecond, offset2);
  const offset3 = offsetMinutesAt(zone, candidate2);
  if (offset3 === offset2) {
    return candidate2;
  }

  // At this point the wall time is either non-existent (spring forward) or
  // ambiguous (fall back).  Both show up as a disagreement between the two
  // candidate offsets.  We resolve both by choosing the earlier valid instant
  // that shares the same wall-clock reading after shifting by the gap.
  //
  // Concretely: if the offset that applies *after* the transition is smaller
  // (fall back), the earlier candidate is the first occurrence.  If it is
  // larger (spring forward), the wall time does not exist and we move it
  // forward by the transition size.
  const smallerOffset = Math.min(offset1, offset2);
  const largerOffset = Math.max(offset1, offset2);
  const transitionMs = (largerOffset - smallerOffset) * 60 * 1000;

  // The instant we want is the one whose offset is the smaller of the two,
  // evaluated at the wall time shifted forward by the transition size.
  const shiftedUtc = guessUtc + transitionMs;
  const offsetAfter = offsetMinutesAt(zone, shiftedUtc);
  return wallToUtcMs(year, month, day, hour, minute, second, millisecond, offsetAfter);
}

/**
 * Convenience wrapper: returns a Date instead of a number.
 * @param {object} wall
 * @param {string} zone
 * @returns {Date}
 */
export function normalizeToDate(wall, zone) {
  return dateFromMs(normalize(wall, zone));
}
