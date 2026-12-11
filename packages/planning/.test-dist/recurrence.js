// src/recurrence.ts
var DAY_MS = 864e5;
function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function safeTimezone(timezone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone || "UTC" }).format(/* @__PURE__ */ new Date(0));
    return timezone || "UTC";
  } catch {
    return "UTC";
  }
}
function zonedParts(value, timezone) {
  const tz = safeTimezone(timezone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(value);
  const read = (type) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
    millisecond: value.getUTCMilliseconds()
  };
}
function localPartsToDate(parts, timezone) {
  const tz = safeTimezone(timezone);
  const desiredAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.millisecond
  );
  let candidate = desiredAsUtc;
  for (let pass = 0; pass < 4; pass += 1) {
    const observed = zonedParts(new Date(candidate), tz);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
      parts.millisecond
    );
    const delta = observedAsUtc - desiredAsUtc;
    if (delta === 0) break;
    candidate -= delta;
  }
  return new Date(candidate);
}
function localDayIndex(parts) {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}
function addLocalDays(anchor, days, timezone) {
  const dayDate = new Date(Date.UTC(anchor.year, anchor.month - 1, anchor.day + days));
  return localPartsToDate({
    ...anchor,
    year: dayDate.getUTCFullYear(),
    month: dayDate.getUTCMonth() + 1,
    day: dayDate.getUTCDate()
  }, timezone);
}
function addLocalMonthsClamped(anchor, months, timezone) {
  const absoluteMonth = anchor.year * 12 + (anchor.month - 1) + months;
  const targetYear = Math.floor(absoluteMonth / 12);
  const targetMonthIndex = (absoluteMonth % 12 + 12) % 12;
  const targetMonth = targetMonthIndex + 1;
  return localPartsToDate({
    ...anchor,
    year: targetYear,
    month: targetMonth,
    day: Math.min(anchor.day, lastDayOfMonth(targetYear, targetMonth))
  }, timezone);
}
function addLocalYearsClamped(anchor, years, timezone) {
  const targetYear = anchor.year + years;
  return localPartsToDate({
    ...anchor,
    year: targetYear,
    day: Math.min(anchor.day, lastDayOfMonth(targetYear, anchor.month))
  }, timezone);
}
function occurrenceFromAnchor(anchor, occurrence, recurrence, timezone) {
  const frequency = recurrence.frequency;
  if (!frequency || Number.isNaN(anchor.getTime())) return void 0;
  const interval = Math.max(1, Math.min(365, Math.trunc(recurrence.interval ?? 1)));
  const parts = zonedParts(anchor, timezone);
  if (frequency === "daily") return addLocalDays(parts, occurrence * interval, timezone);
  if (frequency === "weekly") return addLocalDays(parts, occurrence * interval * 7, timezone);
  if (frequency === "monthly") return addLocalMonthsClamped(parts, occurrence * interval, timezone);
  if (frequency === "yearly") return addLocalYearsClamped(parts, occurrence * interval, timezone);
  return void 0;
}
function addRecurrence(base, recurrence, timezone = recurrence.timezone) {
  return occurrenceFromAnchor(base, 1, recurrence, timezone);
}
function nextRecurringOccurrence(scheduledAt, completedAt, recurrence, timezone = recurrence.timezone) {
  if (Number.isNaN(scheduledAt.getTime()) || Number.isNaN(completedAt.getTime())) return void 0;
  const frequency = recurrence.frequency;
  if (!frequency) return void 0;
  const tz = safeTimezone(timezone);
  const interval = Math.max(1, Math.min(365, Math.trunc(recurrence.interval ?? 1)));
  const scheduledLocal = zonedParts(scheduledAt, tz);
  const completedLocal = zonedParts(completedAt, tz);
  let occurrence = 1;
  if (frequency === "daily" || frequency === "weekly") {
    const stepDays = frequency === "daily" ? interval : interval * 7;
    const deltaDays = localDayIndex(completedLocal) - localDayIndex(scheduledLocal);
    occurrence = Math.max(1, Math.floor(deltaDays / stepDays));
  } else if (frequency === "monthly") {
    const monthDelta = (completedLocal.year - scheduledLocal.year) * 12 + completedLocal.month - scheduledLocal.month;
    occurrence = Math.max(1, Math.floor(monthDelta / interval));
  } else {
    const yearDelta = completedLocal.year - scheduledLocal.year;
    occurrence = Math.max(1, Math.floor(yearDelta / interval));
  }
  let candidate = occurrenceFromAnchor(scheduledAt, occurrence, recurrence, tz);
  if (!candidate) return void 0;
  while (candidate.getTime() <= completedAt.getTime()) {
    occurrence += 1;
    candidate = occurrenceFromAnchor(scheduledAt, occurrence, recurrence, tz);
    if (!candidate) return void 0;
  }
  return candidate;
}
function parseAnchor(value) {
  if (!value) return void 0;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? void 0 : parsed;
}
function laterOf(a, b) {
  return b && b.getTime() > a.getTime() ? b : a;
}
function nextRecurringSchedule(schedule, completedAt, recurrence, timezoneOverride) {
  const timezone = recurrence.timezone ?? timezoneOverride ?? "UTC";
  const dueAnchor = parseAnchor(recurrence.anchorDueAt) ?? schedule.dueAt;
  const startAnchor = parseAnchor(recurrence.anchorStartsAt) ?? schedule.startsAt;
  const hasExplicitSchedule = Boolean(dueAnchor || startAnchor);
  const nextDue = dueAnchor ? nextRecurringOccurrence(dueAnchor, laterOf(completedAt, schedule.dueAt), recurrence, timezone) : !hasExplicitSchedule ? nextRecurringOccurrence(completedAt, completedAt, recurrence, timezone) : void 0;
  const nextStart = startAnchor ? nextRecurringOccurrence(startAnchor, laterOf(completedAt, schedule.startsAt), recurrence, timezone) : void 0;
  let nextEnd;
  if (nextStart && schedule.startsAt && schedule.endsAt) {
    const duration = schedule.endsAt.getTime() - schedule.startsAt.getTime();
    if (Number.isFinite(duration) && duration >= 0) {
      nextEnd = new Date(nextStart.getTime() + duration);
    }
  }
  return { dueAt: nextDue, startsAt: nextStart, endsAt: nextEnd };
}
export {
  addRecurrence,
  nextRecurringOccurrence,
  nextRecurringSchedule
};
