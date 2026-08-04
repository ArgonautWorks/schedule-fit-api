import assert from "node:assert/strict";
import test from "node:test";
import { calculateOverlap, localDateTimeToUtc, parseOverlapQuery } from "../lib/overlap.mjs";

function input(query) {
  return parseOverlapQuery(query);
}

test("finds the summer New York and Berlin business-hours overlap", () => {
  const result = calculateOverlap(input({
    zones: "America/New_York,Europe/Berlin",
    date: "2026-08-04",
    duration_minutes: "30",
  }));
  assert.equal(result.feasible, true);
  assert.equal(result.available_minutes, 120);
  assert.equal(result.non_overlapping_slot_count, 4);
  assert.equal(result.overlap.start_utc, "2026-08-04T13:00:00.000Z");
  assert.equal(result.overlap.end_utc, "2026-08-04T15:00:00.000Z");
  assert.equal(result.overlap.latest_start_utc, "2026-08-04T14:30:00.000Z");
  assert.deepEqual(result.overlap.local["Europe/Berlin"], {
    start: "2026-08-04T15:00",
    end: "2026-08-04T17:00",
  });
});

test("reports no shared window between New York and Tokyo", () => {
  const result = calculateOverlap(input({
    zones: "America/New_York,Asia/Tokyo",
    date: "2026-08-04",
    work_start: "09:00",
    work_end: "17:00",
  }));
  assert.equal(result.feasible, false);
  assert.equal(result.available_minutes, 0);
  assert.equal(result.overlap, null);
});

test("uses the IANA DST offset for winter dates", () => {
  const instant = localDateTimeToUtc(
    { year: 2026, month: 1, day: 15 },
    { hour: 9, minute: 0 },
    "America/New_York",
  );
  assert.equal(instant.toISOString(), "2026-01-15T14:00:00.000Z");
});

test("rejects malformed, duplicate, and invalid inputs before payment", () => {
  assert.throws(() => input({ zones: "UTC", date: "2026-08-04" }), /2 to 8/);
  assert.throws(() => input({ zones: "UTC,UTC", date: "2026-08-04" }), /duplicates/);
  assert.throws(() => input({ zones: "UTC,Mars\/Olympus", date: "2026-08-04" }), /invalid IANA/);
  assert.throws(() => input({ zones: "UTC,Europe/Berlin", date: "2026-02-30" }), /real calendar/);
  assert.throws(() => input({ zones: "UTC,Europe/Berlin", date: "2026-08-04", work_start: "17:00", work_end: "09:00" }), /later/);
  assert.throws(() => input({ zones: "UTC,Europe/Berlin", date: "2026-08-04", duration_minutes: "0" }), /1 to 1440/);
});
