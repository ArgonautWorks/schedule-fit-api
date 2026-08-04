const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})$/;
const formatterCache = new Map();

function one(value, name) {
  if (Array.isArray(value)) throw new Error(`${name} must appear once`);
  return value;
}

function parseDate(value) {
  const match = String(value ?? "").match(DATE_RE);
  if (!match) throw new Error("date must use YYYY-MM-DD");
  const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  const normalized = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (normalized.getUTCFullYear() !== parts.year
      || normalized.getUTCMonth() !== parts.month - 1
      || normalized.getUTCDate() !== parts.day) {
    throw new Error("date must be a real calendar date");
  }
  return parts;
}

function parseTime(value, name) {
  const match = String(value ?? "").match(TIME_RE);
  if (!match) throw new Error(`${name} must use 24-hour HH:MM`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error(`${name} must be a valid wall time`);
  return { hour, minute, totalMinutes: hour * 60 + minute };
}

function formatter(timeZone) {
  if (!formatterCache.has(timeZone)) {
    formatterCache.set(timeZone, new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }));
  }
  return formatterCache.get(timeZone);
}

function zonedParts(instant, timeZone) {
  const values = Object.fromEntries(
    formatter(timeZone).formatToParts(instant)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

function wallEpoch(parts) {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second ?? 0);
}

export function localDateTimeToUtc(date, time, timeZone) {
  formatter(timeZone);
  const target = { ...date, ...time, second: 0 };
  const targetEpoch = wallEpoch(target);
  let guess = targetEpoch;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const observed = zonedParts(new Date(guess), timeZone);
    const delta = targetEpoch - wallEpoch(observed);
    if (delta === 0) return new Date(guess);
    guess += delta;
  }
  const observed = zonedParts(new Date(guess), timeZone);
  if (wallEpoch(observed) !== targetEpoch) {
    throw new Error(`wall time does not exist in ${timeZone} because of a clock transition`);
  }
  return new Date(guess);
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatLocal(instant, timeZone) {
  const parts = zonedParts(instant, timeZone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function parseOverlapQuery(query) {
  const zonesValue = one(query.zones, "zones");
  const zones = String(zonesValue ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (zones.length < 2 || zones.length > 8) throw new Error("zones must contain 2 to 8 comma-separated IANA time zones");
  if (new Set(zones).size !== zones.length) throw new Error("zones must not contain duplicates");
  for (const zone of zones) {
    try {
      formatter(zone);
    } catch {
      throw new Error(`invalid IANA time zone: ${zone}`);
    }
  }

  const dateText = String(one(query.date, "date") ?? "");
  const date = parseDate(dateText);
  const startText = String(one(query.work_start, "work_start") ?? "09:00");
  const endText = String(one(query.work_end, "work_end") ?? "17:00");
  const start = parseTime(startText, "work_start");
  const end = parseTime(endText, "work_end");
  if (end.totalMinutes <= start.totalMinutes) throw new Error("work_end must be later than work_start on the same local date");

  const durationText = String(one(query.duration_minutes, "duration_minutes") ?? "30");
  if (!/^\d+$/.test(durationText)) throw new Error("duration_minutes must be an integer from 1 to 1440");
  const durationMinutes = Number(durationText);
  if (durationMinutes < 1 || durationMinutes > 1440) throw new Error("duration_minutes must be an integer from 1 to 1440");

  return {
    zones,
    date,
    dateText,
    start,
    startText,
    end,
    endText,
    durationMinutes,
  };
}

export function calculateOverlap(input) {
  const windows = input.zones.map((timeZone) => {
    const start = localDateTimeToUtc(input.date, input.start, timeZone);
    const end = localDateTimeToUtc(input.date, input.end, timeZone);
    return { timeZone, start, end };
  });
  const overlapStartMs = Math.max(...windows.map((window) => window.start.getTime()));
  const overlapEndMs = Math.min(...windows.map((window) => window.end.getTime()));
  const availableMinutes = Math.max(0, Math.floor((overlapEndMs - overlapStartMs) / 60_000));
  const feasible = availableMinutes >= input.durationMinutes;
  const overlapStart = new Date(overlapStartMs);
  const overlapEnd = new Date(overlapEndMs);
  const latestStart = feasible
    ? new Date(overlapEndMs - input.durationMinutes * 60_000)
    : null;

  return {
    feasible,
    requested_duration_minutes: input.durationMinutes,
    available_minutes: availableMinutes,
    non_overlapping_slot_count: Math.floor(availableMinutes / input.durationMinutes),
    query: {
      date: input.dateText,
      zones: input.zones,
      work_start: input.startText,
      work_end: input.endText,
    },
    overlap: availableMinutes > 0 ? {
      start_utc: overlapStart.toISOString(),
      end_utc: overlapEnd.toISOString(),
      earliest_start_utc: feasible ? overlapStart.toISOString() : null,
      latest_start_utc: latestStart?.toISOString() ?? null,
      local: Object.fromEntries(input.zones.map((timeZone) => [timeZone, {
        start: formatLocal(overlapStart, timeZone),
        end: formatLocal(overlapEnd, timeZone),
      }])),
    } : null,
    work_windows: Object.fromEntries(windows.map((window) => [window.timeZone, {
      start_utc: window.start.toISOString(),
      end_utc: window.end.toISOString(),
    }])),
    assumptions: [
      "The supplied date and work hours are interpreted independently in every requested time zone.",
      "Public holidays and participant-specific exceptions are not applied.",
      "The work window must begin and end on the same local date.",
    ],
  };
}
