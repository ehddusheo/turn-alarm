const maxOccurrences = 730;
const daysOrder = [1, 2, 3, 4, 5, 6, 0];
const pad = (value) => String(value).padStart(2, "0");
const key = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const at = (day) => new Date(`${day}T12:00:00`);
function stepDay(day, count) {
  const date = at(day);
  date.setDate(date.getDate() + count);
  return key(date);
}

export function recurringDates(first, until, kind, weekdays, monthDay) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(until) ||
    !Number.isFinite(+at(until)) ||
    until < first
  )
    throw new Error("반복 종료일을 시작일과 같거나 이후로 선택해 주세요.");
  if (kind === "weekly" && !weekdays.length)
    throw new Error("반복할 요일을 골라 주세요.");
  const dates = [];
  const add = (date) => {
    if (dates.length >= maxOccurrences)
      throw new Error(
        "한 번에 730회까지 만들 수 있어요. 반복 종료일을 앞당겨 주세요.",
      );
    dates.push(date);
  };
  if (kind === "monthly") {
    const anchor = at(first);
    const number = monthDay || anchor.getDate();
    const month = new Date(+anchor);
    month.setDate(1);
    while (key(month) <= until) {
      const last = new Date(
        month.getFullYear(),
        month.getMonth() + 1,
        0,
      ).getDate();
      const date = key(
        new Date(
          month.getFullYear(),
          month.getMonth(),
          Math.min(number, last),
          12,
        ),
      );
      if (date >= first && date <= until) add(date);
      month.setMonth(month.getMonth() + 1);
    }
  } else {
    for (let date = first; date <= until; date = stepDay(date, 1))
      if (kind === "daily" || weekdays.includes(at(date).getDay())) add(date);
  }
  if (!dates.length) throw new Error("종료일까지 선택한 요일이 없어요.");
  return dates;
}

export function repeatLabel(rule, dayNames) {
  if (!rule) return "";
  if (rule.kind === "daily") return "매일 반복";
  if (rule.kind === "monthly") return "매월 반복";
  const names = daysOrder
    .filter((day) => rule.weekdays?.includes(day))
    .map((day) => dayNames[day]);
  return names.length ? `매주 ${names.join("·")}` : "매주 반복";
}

export function followsSeries(event, anchor) {
  return (
    Boolean(anchor?.seriesId) &&
    event.seriesId === anchor.seriesId &&
    (event.seriesAt || event.startsAt) >=
      (anchor.seriesAt || anchor.startsAt) &&
    !event.done
  );
}

export function overlappingGroups(rows, lower, upper, endsAt) {
  const groups = [];
  let group;
  for (const row of rows) {
    const start = Math.max(lower, row.startsAt);
    const end = Math.min(upper, endsAt(row));
    if (!group || start >= group.end) {
      group = { start, end, items: [] };
      groups.push(group);
    }
    group.end = Math.max(end, group.end);
    group.items.push({ row, start, end });
  }
  return groups;
}
