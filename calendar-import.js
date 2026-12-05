import ICAL from "./vendor/ical.min.js";

const minute = 60_000;
const quarter = 15 * minute;
const maxRows = 160;

function asTimestamp(time, tzid) {
  if (!time) return NaN;
  if (time.zone !== ICAL.Timezone.localTimezone || !tzid)
    return +time.toJSDate();
  if (time.zone.tzid === tzid && tzid === "floating") return +time.toJSDate();
  // Google exports can reference IANA zones without embedding a VTIMEZONE.
  const options = {
    timeZone: tzid,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  };
  const formatter = new Intl.DateTimeFormat("en", options);
  const target = Date.UTC(
    time.year,
    time.month - 1,
    time.day,
    time.hour,
    time.minute,
    time.second,
  );
  let guess = target;
  for (let count = 0; count < 3; count++) {
    const parts = Object.fromEntries(
      formatter
        .formatToParts(guess)
        .map(({ type, value }) => [type, Number(value)]),
    );
    const displayed = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    if (displayed === target) return guess;
    guess += target - displayed;
  }
  return guess;
}

export function parseCalendar(source, now = Date.now()) {
  const calendar = new ICAL.Component(
    ICAL.parse(source.replace(/^\uFEFF/, "")),
  );
  if (calendar.name !== "vcalendar") throw new Error("VCALENDAR required");
  const registered = [];
  const cutoff = Math.floor(now / minute) * minute + minute;
  const horizon = now + 84 * 24 * 60 * minute;
  const rows = [];
  let iterationBudget = 50000;
  try {
    for (const component of calendar.getAllSubcomponents("vtimezone")) {
      const zone = new ICAL.Timezone({ component });
      if (zone.tzid) {
        registered.push([zone.tzid, ICAL.TimezoneService.get(zone.tzid)]);
        ICAL.TimezoneService.register(zone);
      }
    }
    const components = calendar.getAllSubcomponents("vevent");
    const exceptions = new Map();
    for (const component of components) {
      if (!component.hasProperty("recurrence-id")) continue;
      const event = new ICAL.Event(component);
      if (!exceptions.has(event.uid)) exceptions.set(event.uid, []);
      exceptions.get(event.uid).push(event);
    }
    const unique = new Set();
    function append(event, start, end, tzid, endTzid) {
      if (
        String(
          event.component.getFirstPropertyValue("status"),
        ).toUpperCase() === "CANCELLED" ||
        !start ||
        start.isDate
      )
        return;
      const rawStart = asTimestamp(start, tzid);
      const rawEnd = asTimestamp(end, endTzid);
      const startsAt = Math.floor(rawStart / quarter) * quarter;
      if (!Number.isFinite(startsAt) || startsAt < cutoff || startsAt > horizon)
        return;
      const endsAt = Math.max(
        startsAt + quarter,
        Math.ceil(rawEnd / quarter) * quarter,
      );
      if (!Number.isFinite(endsAt) || endsAt - startsAt > 24 * 60 * minute)
        return;
      const title = (event.summary?.trim() || "제목 없는 일정").slice(0, 60);
      const id = JSON.stringify([startsAt, title]);
      if (unique.has(id)) return;
      unique.add(id);
      rows.push({ title, startsAt, endsAt });
    }
    for (const component of components) {
      const event = new ICAL.Event(component, {
        exceptions: exceptions.get(component.getFirstPropertyValue("uid")),
      });
      if (
        event.isRecurrenceException() ||
        !event.startDate ||
        event.startDate.isDate
      )
        continue;
      const timezone = component
        .getFirstProperty("dtstart")
        ?.getParameter("tzid");
      const endZone =
        component.getFirstProperty("dtend")?.getParameter("tzid") || timezone;
      try {
        if (!event.isRecurring()) {
          append(event, event.startDate, event.endDate, timezone, endZone);
          continue;
        }
        const iterator = event.iterator();
        for (
          let index = 0;
          index < 5000 && iterationBudget > 0;
          index++, iterationBudget--
        ) {
          const occurrence = iterator.next();
          if (!occurrence) break;
          const time = asTimestamp(occurrence, timezone);
          if (time > horizon) break;
          if (time < cutoff) continue;
          const detail = event.getOccurrenceDetails(occurrence);
          const actualZone =
            detail.item.component
              .getFirstProperty("dtstart")
              ?.getParameter("tzid") || timezone;
          const actualEndZone =
            detail.item.component
              .getFirstProperty("dtend")
              ?.getParameter("tzid") || actualZone;
          append(
            detail.item,
            detail.startDate,
            detail.endDate,
            actualZone,
            actualEndZone,
          );
        }
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
      }
    }
    return rows.sort((a, b) => a.startsAt - b.startsAt).slice(0, maxRows);
  } finally {
    for (const [id, previous] of registered.reverse()) {
      ICAL.TimezoneService.remove(id);
      if (previous) ICAL.TimezoneService.register(previous);
    }
  }
}
