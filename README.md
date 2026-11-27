# zoned-event-normalizer-ts

Converts a local wall-clock time plus an IANA timezone identifier into the correct UTC epoch milliseconds, with a documented policy for DST gaps and overlaps.

```js
import { normalize, normalizeToDate } from 'zoned-event-normalizer-ts';

// 2024-03-10 02:30 does not exist in New York (spring forward).
// The library shifts forward by the gap and returns 03:30 local.
const ms = normalize(
  { year: 2024, month: 3, day: 10, hour: 2, minute: 30 },
  'America/New_York',
);
console.log(ms); // 1710055800000 (2024-03-10T07:30:00.000Z)

// 2024-11-03 01:30 happens twice in New York (fall back).
// The library returns the first occurrence (still on daylight time).
const ambiguous = normalize(
  { year: 2024, month: 11, day: 3, hour: 1, minute: 30 },
  'America/New_York',
);
console.log(ambiguous); // 1730611800000 (2024-11-03T05:30:00.000Z)

const date = normalizeToDate(
  { year: 2024, month: 1, day: 15, hour: 12, minute: 0 },
  'America/New_York',
);
console.log(date.toISOString()); // 2024-01-15T17:00:00.000Z
```

## Why this exists

JavaScript's `Date` constructor only understands the host's local zone or UTC. If you accept a wall-clock time and a zone name from user input, you have to translate it yourself. The standard library gives you `Intl.DateTimeFormat`, which can tell you the offset a zone had at a given instant, but it does not directly answer the inverse question: given a wall-clock reading, what instant was that?

This library does the inverse by iterating: guess an instant, read the zone's offset there, recompute, and check for stability. The trade-off is that we do not ship a timezone database. We rely on the runtime's IANA data via `Intl`, which is present in Node.js and modern browsers. That keeps the library dependency-free and small, at the cost of requiring a runtime with full ICU data.

## Policy for gaps and overlaps

Two DST situations are ambiguous and we pick one interpretation for each:

- **Non-existent (spring-forward) times.** If the wall time falls in the skipped hour, we shift it forward by the size of the gap. A request for 02:30 in a zone that jumps 02:00 -> 03:00 becomes 03:30 local. This matches the common scheduler expectation that a job set for a missing minute runs at the first instant that minute's number exists.
- **Ambiguous (fall-back) times.** If the wall time occurs twice, we return the first (earlier) occurrence. A request for 01:30 in a zone that repeats 01:00 -> 02:00 returns the instance still on the pre-transition offset.

## API

### `normalize(wall, zone)`

- `wall`: `{ year, month, day, hour, minute, second?, millisecond? }` with `month` as 1-12.
- `zone`: an IANA identifier such as `"America/New_York"` or `"UTC"`.
- Returns: UTC epoch milliseconds as a `number`.
- Throws `TypeError` if `zone` is not a non-empty string, and `RangeError` if the runtime does not recognise the identifier.

### `normalizeToDate(wall, zone)`

Same arguments and policy, but returns a `Date` object instead of a number.

## The awkward edge

The one that surprises people is the spring-forward gap. A wall time like 02:30 on the transition day is not an error in most calendaring systems — it is a time that simply never happens. We chose to move it forward rather than throw, because throwing forces every caller to write the same retry logic. If your application needs to reject such times instead, check the returned instant's local hour against the requested hour and handle the mismatch yourself.

## Performance

The window keeps a bounded buffer, so `push` is constant time and memory does not
grow with the length of the stream. `peak` and `trough` are linear in the window
size, which is the trade that keeps `push` cheap.

