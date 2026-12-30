// Optional ticket working hours. Times are "HH:MM" in an IANA time zone.

export const DEFAULT_TIMEZONE = "UTC";

export function isValidTimezone(tz) {
  const value = String(tz ?? "").trim();
  if (!value) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

// "9:30" or "09:30" -> minutes after midnight, or null when invalid.
export function parseTime(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function formatTime(value) {
  const mins = parseTime(value);
  if (mins === null) return null;
  const h = String(Math.floor(mins / 60)).padStart(2, "0");
  const m = String(mins % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export function normalizeWorkingHours(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const start = formatTime(src.start) ?? "09:00";
  const end = formatTime(src.end) ?? "17:00";
  const timezone = isValidTimezone(src.timezone) ? String(src.timezone).trim() : DEFAULT_TIMEZONE;
  return { enabled: Boolean(src.enabled), start, end, timezone };
}

// Minutes after midnight for `date` in the given time zone.
export function minutesInZone(date, timeZone) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
  }
  const pick = (type) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const hour = pick("hour") % 24;
  return hour * 60 + pick("minute");
}

// Returns { open, nextOpenAt }. nextOpenAt is a Date when the next opening is known.
export function workingHoursState(hours, now = new Date()) {
  const cfg = normalizeWorkingHours(hours);
  if (!cfg.enabled) return { open: true, nextOpenAt: null };
  const start = parseTime(cfg.start);
  const end = parseTime(cfg.end);
  if (start === null || end === null || start === end) return { open: true, nextOpenAt: null };
  const mins = minutesInZone(now, cfg.timezone);
  let open;
  if (start < end) open = mins >= start && mins < end;
  else open = mins >= start || mins < end;
  if (open) return { open: true, nextOpenAt: null };
  const diff = (start - mins + 1440) % 1440 || 1440;
  return { open: false, nextOpenAt: new Date(now.getTime() + diff * 60_000) };
}
