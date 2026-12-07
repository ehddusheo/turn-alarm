import {
  followsSeries,
  overlappingGroups,
  recurringDates,
  repeatLabel,
} from "./schedule-pattern.js";
import { missionFromTitle } from "./mission-guide.js";
import { createWebReminders } from "./web-reminders.js";

const app = document.querySelector("#app");
const calendarInput = document.querySelector("#calendar-input");
const notice = document.querySelector("#notice");
const photoInput = document.querySelector("#photo-input");
const android = globalThis.TurnAndroid;
const key = "turn-calendar-v2";
const brandMark = '<img src="hankan.svg?v=1.12.0" alt="" width="32" height="32">';
const dayNames = ["일", "월", "화", "수", "목", "금", "토"];
const presets = {
  book: [
    "펼친 책",
    "책을 펴고 위에서 두 페이지를 찍어 주세요.",
    "An open book, with two facing pages visible. A closed book, a cover, stacked page edges, or a notebook without an open book does not count.",
  ],
  mat: [
    "펼친 운동 매트",
    "바닥에 펼쳐진 운동 매트를 찍어 주세요.",
    "An exercise or yoga mat lying flat and unrolled on the floor. A rolled mat or an ordinary rug does not count.",
  ],
  notebook: [
    "글을 쓴 노트",
    "쓴 글이 보이게 노트를 찍어 주세요.",
    "An open notebook or desk notebook with handwriting visible on at least one page. A blank page or printed book does not count.",
  ],
};
const timeLabel = new Intl.DateTimeFormat("ko-KR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const pad = (num) => String(num).padStart(2, "0");
const dayKey = (value) => {
  const day = new Date(value);
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
};
const atDay = (day) => new Date(`${day}T00:00:00`);
const dayLabel = (key) => {
  const day = atDay(key);
  return `${day.getMonth() + 1}월 ${day.getDate()}일 ${dayNames[day.getDay()]}요일`;
};
const today = () => dayKey(Date.now());
const localTime = (value) => {
  const date = new Date(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

let browserEvents = [];

function loadBrowserState(saved) {
  const state = JSON.parse(saved);
  browserEvents = Array.isArray(state) ? state : state?.events || [];
}
function browserState() {
  return JSON.stringify({
    events: browserEvents,
  });
}
if (!android) {
  try {
    const saved = localStorage.getItem(key);
    if (saved) loadBrowserState(saved);
    else {
      const prior = JSON.parse(
        localStorage.getItem("turn-location-calendar-v1"),
      );
      browserEvents = (prior?.events || [])
        .filter((event) => event.kind === "photo" && !event.demo)
        .map((old) => {
          const preset =
            old.photoCondition in presets ? old.photoCondition : "custom";
          const [, instruction, question] = presets[preset] || [
            "",
            old.photoInstruction,
            old.photoMatch,
          ];
          const start = Date.parse(`${old.date}T${old.start}:00+09:00`);
          return {
            id: old.id,
            title: old.title,
            preset,
            instruction,
            question,
            startsAt: start,
            dueAt: old.snooze || start,
            snoozes: 0,
            done: old.status !== "ready",
          };
        });
      localStorage.setItem(key, browserState());
    }
  } catch {
    browserEvents = [];
  }
}
const minute = 60_000;
const quarter = 15 * minute;
const defaultDuration = 45 * minute;
const timeScales = [
  { height: 64, minutes: 60 },
  { height: 96, minutes: 30 },
  { height: 144, minutes: 15 },
];
const dateSpans = [1, 3, 7, 30];
const spanLabels = { 1: "1일", 3: "3일", 7: "1주", 30: "1개월" };
let timeScale = 0;
let hourHeight = timeScales[0].height;
let timelineSpan = 7;
const modes = { day: "오늘 할 일", week: "주간", month: "월간" };
const getEnd = (event) => event.endsAt || event.startsAt + defaultDuration;
const addDays = (key, days) => {
  const date = atDay(key);
  date.setDate(date.getDate() + days);
  return dayKey(date);
};
const weekday = (key) => atDay(key).getDay();
const monthDay = (key) => {
  const date = atDay(key);
  return `${date.getMonth() + 1}.${date.getDate()}`;
};
const minuteOfDay = (value) => {
  const date = new Date(value);
  return 60 * date.getHours() + date.getMinutes();
};
const dayAtMinute = (key, minutes) => {
  const date = atDay(key);
  date.setHours(0, minutes);
  return +date;
};
const iconPaths = {
  previous: "M14 6l-6 6 6 6",
  next: "M10 6l6 6-6 6",
  plus: "M12 5v14M5 12h14",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  close: "M6 6l12 12M18 6L6 18",
  edit: "m4 16-1 5 5-1L20 8l-4-4L4 16Zm10-10 4 4",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  settings: "M4 7h16M4 17h16M8 4v6M16 14v6",
  book: "M12 6v14M3 5c3-1 6-.7 9 1 3-1.7 6-2 9-1v13c-3-1-6-.7-9 1-3-1.7-6-2-9-1V5Z",
  mat: "M3 12h3l3-7 4 14 3-7h5",
  notebook:
    "M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8M8 12h8M8 16h5",
  check: "m5 12 4 4L19 6",
  clock: "M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  calendar:
    "M6 3v4m12-4v4M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  repeat: "M20 8H5l3-3M4 16h15l-3 3M20 8v4M4 16v-4",
  copy: "M8 7V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2M6 7h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z",
  move: "M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  layers: "m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  spark:
    "M12 3c.8 5.1 3.9 8.2 9 9-5.1.8-8.2 3.9-9 9-.8-5.1-3.9-8.2-9-9 5.1-.8 8.2-3.9 9-9Z",
  paint: "m14 5 5 5M4 20l4-1 12-12-3-3L5 16l-1 4Z",
  camera: "M3 8h4l2-3h6l2 3h4v11H3zM15 13a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  shutter: "M9 4H6a2 2 0 0 0-2 2v3m11-5h3a2 2 0 0 1 2 2v3m0 6v3a2 2 0 0 1-2 2h-3m-6 0H6a2 2 0 0 1-2-2v-3m11-3a3 3 0 1 0-6 0 3 3 0 0 0 6 0",
  lock: "M6 10h12v10H6zM8 10V7a4 4 0 0 1 8 0v3",
  import: "M12 3v11m-4-4 4 4 4-4M5 15v5h14v-5",
};
const icon = (name) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === "more" ? 3.2 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${iconPaths[name]}"/></svg>`;
const missionIcon = (preset) =>
  icon(Object.hasOwn(presets, preset) ? preset : "camera");
const presetClass = (preset) =>
  Object.hasOwn(presets, preset) ? preset : "custom";
const iconButton = (name, action, label, cls = "", id = "") =>
  `<button type="button" class="icon ${cls}" data-action="${action}"${id ? ` data-id="${esc(id)}"` : ""} aria-label="${esc(label)}">${icon(name)}</button>`;
const backButton = () => {
  const parent = pageTrail.at(-1);
  const returnsToCalendar = !parent || (parent.screen === "calendar" && !parent.sheet);
  return iconButton("previous", "back", returnsToCalendar ? "캘린더로 돌아가기" : "뒤로 가기");
};
const button = (label, action, cls = "", id = "") =>
  `<button type="button" class="button ${cls}" data-action="${action}"${id ? ` data-id="${esc(id)}"` : ""}>${label}</button>`;
const calendarMode = () => {
  try {
    return localStorage.getItem("hankan-calendar-view");
  } catch {
    return null;
  }
};
let mode = calendarMode();
if (!Object.hasOwn(modes, mode)) mode = "day";
let events = [];
let selected = today();
let screen = "calendar";
const pageTrail = [];
let restoringPage = false;
let eventId = "";
let captureDay;
let photoJob;
let busy = "";
let photoPreview = "";
let outcome = "";
let noticeTimer;
let refreshHandle;
let importRows = [];
let placement;
let painting;
let layoutPending = false;
const calendarPositions = new Map();
const dayCardPositions = new Map();
const shownWebReminders = new Set();
let webReminder;
const movable = (event) => event && !event.done && event.startsAt > Date.now();

function refreshEvents() {
  events = android ? JSON.parse(android.snapshot()) : browserEvents;
}
function eventFor(id = eventId) {
  return events.find((event) => event.id === id);
}
function activeGate() {
  return android?.activeGateId?.() || "";
}
function toast(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => {
    notice.hidden = true;
  }, 3600);
}
async function mutate(method, payload) {
  if (android)
    return android[method](
      method === "save" ? JSON.stringify(payload) : payload,
    );
  const save = () => {
    loadBrowserState(localStorage.getItem(key));
    refreshEvents();
    return mutateBrowser(method, payload);
  };
  try {
    const error = navigator.locks
      ? await navigator.locks.request("hankan-calendar", save)
      : save();
    if (!error) void webReminders.sync();
    return error;
  } catch {
    return "일정을 저장하지 못했어요.";
  }
}
function mutateBrowser(method, payload) {
  const previous = browserState();
  if (method === "save" && payload.placement && !["shape", "paint"].includes(payload.placement)) {
    const source = eventFor(payload.id);
    const { placement, startsAt } = payload;
    if (!source) return "일정을 찾을 수 없어요.";
    if (!["copy", "move", "resize"].includes(placement)) return "일정 상태를 확인해 주세요.";
    if (placement !== "copy" && !movable(source)) return "아직 시작하지 않은 일정만 옮길 수 있어요.";
    const { title, instruction, question, preset, autoMission } = source;
    const start = placement === "resize" ? source.startsAt : startsAt;
    const end = placement === "resize" ? payload.endsAt : startsAt + getEnd(source) - source.startsAt;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 24 * 60 * minute)
      return "일정 시간은 24시간 이내로 설정해 주세요.";
    payload = { id: placement === "copy" ? "" : source.id, title, instruction, question, preset, autoMission, startsAt: start, endsAt: end };
  }
  const event = eventFor(method === "save" || method === "complete" ? payload.id : payload);
  if (method === "save" && ["shape", "paint"].includes(payload.placement)) {
    const error = reshapeBrowser(payload);
    if (error) return error;
  } else if (method === "save") {
    if (payload.id && (!event || event.done)) return "일정을 수정할 수 없어요.";
    const {
      occurrences,
      repeat,
      following,
      title,
      instruction,
      question,
      preset,
      autoMission,
    } = payload;
    const slots = occurrences || [
      { startsAt: payload.startsAt, endsAt: payload.endsAt },
    ];
    const seriesId = repeat ? event?.seriesId || crypto.randomUUID() : "";
    if (following)
      browserEvents = browserEvents.filter(
        (item) => item === event || !followsSeries(item, event),
      );
    slots.forEach(({ startsAt, endsAt }, index) => {
      const existing = index === 0 && event;
      const row = existing || { id: crypto.randomUUID(), snoozes: 0 };
      if (!existing) browserEvents.push(row);
      if (row.startsAt !== startsAt)
        Object.assign(row, { dueAt: startsAt, snoozes: 0 });
      Object.assign(row, {
        title,
        instruction,
        question,
        preset,
        startsAt,
        endsAt,
      });
      if (autoMission !== undefined) row.autoMission = autoMission;
      if (repeat) Object.assign(row, { seriesId, seriesAt: startsAt, repeat });
      else if (following) {
        delete row.seriesId;
        delete row.seriesAt;
        delete row.repeat;
      }
    });
  } else if (method === "remove" || method === "removeFuture") {
    if (!event) return "일정을 찾을 수 없어요.";
    browserEvents = browserEvents.filter(
      (item) =>
        item.id !== payload &&
        !(method === "removeFuture" && followsSeries(item, event)),
    );
  } else if (method === "complete" && event && !event.done) {
    event.done = true;
    event.photoResult = payload.photoResult;
  } else return "일정 상태를 확인해 주세요.";
  try {
    localStorage.setItem(key, browserState());
  } catch {
    loadBrowserState(previous);
    refreshEvents();
    return "일정을 저장하지 못했어요.";
  }
  return "";
}

function reshapeBrowser({ members, slots, placement, mission }) {
  const painted = placement === "paint";
  const originals = new Map();
  for (const item of members) {
    const row = eventFor(item.id);
    if (originals.has(item.id) || !row || (!painted && !movable(row)) ||
        (row.done && slots.length) || row.startsAt !== item.startsAt || getEnd(row) !== item.endsAt)
      return "일정이 달라졌어요. 다시 선택해 주세요.";
    originals.set(item.id, row);
  }
  const first = originals.values().next().value;
  const limit = painted ? 7 * 48 : 7;
  if (members.length > limit || slots.length > limit ||
      (!first && (!painted || !mission || !slots.length)) || (!painted && !slots.length))
    return "일정을 확인해 주세요.";
  const shapeId = first?.shapeId || (painted || slots.length > 1 ? first?.id || crypto.randomUUID() : undefined);
  if ([...originals.values()].slice(1).some((row) => !shapeId || row.shapeId !== shapeId))
    return "일정을 다시 선택해 주세요.";
  const source = mission || first;
  if (mission && (!mission.title?.trim() || mission.title.length > 60 || !mission.instruction?.trim() ||
      mission.instruction.length > 160 || !mission.question?.trim() || mission.question.length > 240))
    return "일정과 사진 조건을 확인해 주세요.";
  const { title, preset, instruction, question, autoMission } = source;
  const next = [];
  const used = new Set();
  let previousStart = 0;
  for (const { id, startsAt, endsAt } of slots) {
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) ||
        startsAt <= previousStart || endsAt <= startsAt || endsAt - startsAt > 24 * 60 * minute)
      return "일정 시간을 확인해 주세요.";
    previousStart = startsAt;
    const row = id ? originals.get(id) : { id: crypto.randomUUID() };
    if (!row || used.has(row.id)) return "일정을 다시 선택해 주세요.";
    used.add(row.id);
    next.push({
      ...row, title, preset, instruction, question, autoMission, startsAt, endsAt, shapeId,
      ...(painted ? { painted: true } : {}),
      ...(row.startsAt !== startsAt ? { dueAt: startsAt, snoozes: 0, notifiedAt: 0 } : {}),
    });
  }
  browserEvents = browserEvents.filter((row) => !originals.has(row.id)).concat(next);
  return "";
}

function timelineDays() {
  if (timelineSpan === 7) return visibleWeek(selected);
  return Array.from({ length: timelineSpan }, (_, index) => addDays(selected, index));
}
function visibleWeek(key) {
  const monday = addDays(key, -((weekday(key) + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}
const dateClass = (day) =>
  `day${day === selected ? " selected" : ""}${day === today() ? " current" : ""}`;
function eventsOn(day) {
  const start = +atDay(day);
  const end = +atDay(addDays(day, 1));
  return events
    .filter((row) => row.startsAt < end && getEnd(row) > start)
    .sort((a, b) => a.startsAt - b.startsAt || getEnd(b) - getEnd(a));
}
function heading() {
  const date = atDay(selected);
  if (mode === "day") return monthDay(selected);
  if (mode === "month") return `${date.getFullYear()}.${date.getMonth() + 1}`;
  const days = timelineDays();
  const from = days[0];
  const to = days.at(-1);
  if (from === to) return monthDay(from);
  const last = from.slice(0, 7) === to.slice(0, 7) ? atDay(to).getDate() : monthDay(to);
  return `${monthDay(from)}–${last}`;
}
function dayButton(day) {
  const weekend = weekday(day) === 0 || weekday(day) === 6;
  const marks = eventsOn(day)
    .slice(0, 3)
    .map((row) => `<i class="${presetClass(row.preset)}"></i>`)
    .join("");
  return `<button type="button" class="${dateClass(day)}${weekend ? " weekend" : ""}" data-action="select-day" data-id="${day}"
    aria-pressed="${day === selected}"${day === today() ? ' aria-current="date"' : ""}
    aria-label="${dayLabel(day)}"><span class="weekday">${dayNames[weekday(day)]}</span>
    <b>${atDay(day).getDate()}</b><span class="dots" aria-hidden="true">${marks}</span></button>`;
}
function groupsFor(day) {
  return overlappingGroups(
    eventsOn(day),
    +atDay(day),
    +atDay(addDays(day, 1)),
    getEnd,
  );
}
function blockDimensions(start, end, dayEnd) {
  const startMin = minuteOfDay(start);
  const endMin = end === dayEnd ? 1440 : minuteOfDay(end);
  return {
    top: (startMin * hourHeight) / 60,
    height: Math.max(13, ((endMin - startMin) * hourHeight) / 60 - 1),
  };
}
function weekShapes(days, groups) {
  const shapes = new Map();
  const runs = new Map();
  for (const [index, day] of days.entries()) {
    const midnight = +atDay(addDays(day, 1));
    for (const group of groups.get(day)) {
      const { row, start, end } = group.items[0];
      if (!row.shapeId || row.painted || group.items.length !== 1 || start !== row.startsAt || end !== getEnd(row)) continue;
      const signature = JSON.stringify([
        row.shapeId, row.title, row.preset, row.instruction, row.question,
        minuteOfDay(start), end === midnight ? 1440 : minuteOfDay(end), movable(row),
      ]);
      let run = runs.get(signature);
      if (run?.index !== index - 1) run = { members: [] };
      run.index = index;
      run.members.push(row.id);
      runs.set(signature, run);
      shapes.set(row.id, run.members);
    }
  }
  return shapes;
}

function blockHandles(row, start, end) {
  if (!movable(row) || row.painted) return "";
  const north = start === row.startsAt;
  const south = end === getEnd(row);
  const sides = mode === "week" && north && south;
  const directions = [
    [north, "n", "시작 시각 조정"], [south, "s", "종료 시각 조정"],
    [sides, "w", "왼쪽 날짜 조정"], [sides, "e", "오른쪽 날짜 조정"],
    [sides, "nw", "왼쪽 위 모서리 조정"], [sides, "ne", "오른쪽 위 모서리 조정"],
    [sides, "sw", "왼쪽 아래 모서리 조정"], [sides, "se", "오른쪽 아래 모서리 조정"],
  ];
  return directions.filter(([visible]) => visible).map(([, direction, label]) =>
    `<span class="block-handle ${direction}" data-drag="${direction}" title="${label}" aria-hidden="true"></span>`,
  ).join("");
}

function blockMarkup(day, groups, shapes) {
  const dayEnd = +atDay(addDays(day, 1));
  return groups
    .map((group) => {
      if (group.items.length > (mode === "week" ? 1 : 2)) {
        const { row } = group.items[0];
        const { top, height } = blockDimensions(group.start, group.end, dayEnd);
        return `<button class="overlap-block ${presetClass(row.preset)}${height < 30 ? " short" : ""}" type="button" data-action="overlap"
        data-id="${esc(row.id)}" data-day="${day}" aria-label="${localTime(group.start)} 겹친 일정 ${group.items.length}개"
        style="--top:${top}px;--height:${height}px"><span class="overlap-mark">${icon("layers")}</span>
        <span class="overlap-label">겹친 일정</span><strong>${group.items.length}<span>개</span></strong></button>`;
      }
      return group.items
        .map(({ row, start, end }, index) => {
          const members = shapes.get(row.id) || [row.id];
          if (members[0] !== row.id) return "";
          const { top, height } = blockDimensions(start, end, dayEnd);
          const inset =
            mode === "day" && height >= 34
              ? `<span class="block-icon">${row.done ? icon("check") : missionIcon(row.preset)}</span>`
              : "";
          return `<div class="block ${presetClass(row.preset)}${row.done ? " done" : ""}${row.painted ? " painted-block" : ""}${height < 29 ? " short" : ""}" data-block="${esc(row.id)}" data-members="${esc(JSON.stringify(members))}"${row.painted ? ` data-painted="${esc(row.shapeId)}"` : ""}
          style="--top:${top}px;--height:${height}px;--left:${(100 * index) / group.items.length}%;--width:${(100 * members.length) / group.items.length}%">
        <button type="button" class="block-open" data-action="open" data-id="${esc(row.id)}" aria-label="${esc(row.title)} ${localTime(start)}${members.length > 1 ? ` ${members.length}일` : ""}">
        ${inset}<span class="block-text"><strong>${esc(row.title)}</strong><small>${localTime(start)}${mode === "day" || members.length > 1 ? `–${localTime(end)}` : ""}${row.repeat && mode === "day" ? icon("repeat") : ""}</small></span></button>${blockHandles(row, start, end)}</div>`;
        })
        .join("");
    })
    .join("");
}
function overlapSheet(id, day) {
  const group = groupsFor(day).find((item) =>
    item.items.some(({ row }) => row.id === id),
  );
  if (!group) return;
  showScheduleList(day, group);
}
function showDialog(dialog) {
  dialog.showModal();
  syncWebNavigation();
}

function schedulePanel(dialog) {
  return { view: dialog.dataset.view, html: dialog.innerHTML };
}

function restoreSchedulePanel(dialog, panel) {
  dialog.dataset.view = panel.view;
  dialog.innerHTML = panel.html;
  if (!dialog.open) showDialog(dialog);
  else dialog.querySelector(".sheet-head button")?.focus({ preventScroll: true });
}

function showSchedulePanel(dialog, view, html) {
  if (!dialog.open) dialog.previousPanels = [];
  else dialog.previousPanels.push(schedulePanel(dialog));
  restoreSchedulePanel(dialog, { view, html });
  syncWebNavigation();
}

function showCalendarMenu() {
  const dialog = app.querySelector("#schedule-sheet");
  showSchedulePanel(dialog, "menu", `<header class="sheet-head"><h2 id="schedule-sheet-title">캘린더 메뉴</h2>${iconButton("close", "close-sheet", "닫기")}</header>
    <div class="sheet-rows calendar-menu">
      ${button(`${icon("calendar")} 오늘로 이동`, "today")}
      ${mode === "month" || placement ? "" : button(`${icon("list")} 선택한 날짜의 일정 목록`, "day-list")}
      ${mode === "month" || placement ? "" : button(`${icon("calendar")} 월간 달력`, "calendar-mode", "", "month")}
      ${button(`${icon("settings")} 설정`, "settings")}
    </div>`);
}
function showScheduleList(day, group, completedOnly = false) {
  const dialog = app.querySelector("#schedule-sheet");
  const rows = group ? group.items.map(({ row }) => row) : eventsOn(day).filter((row) => !completedOnly || row.done);
  showSchedulePanel(dialog, "list", `<header class="sheet-head"><h2 id="schedule-sheet-title">${group ? "겹친 일정" : completedOnly ? "완료한 일정" : dayLabel(day)}</h2>${iconButton("close", "close-sheet", "닫기")}</header>
    ${group ? `<p class="sheet-caption">${dayLabel(day)} · ${localTime(group.start)}</p>` : ""}
    <div class="sheet-rows">${rows.length ? rows.map((row) => `<div class="quick-row">${scheduleRow(row, "open")}${row.done ? "" : iconButton("edit", "edit", `${row.title} 일정 수정`, "", row.id)}${iconButton("more", "schedule-actions", `${row.title} 일정 동작`, "", row.id)}</div>`).join("") : "<p>예정된 일정이 없어요.</p>"}</div>
    ${group ? button(`${icon("plus")} 같은 시간에 추가`, "add-at", "secondary", String(group.start)) : ""}`);
}
function photoResultText(result) {
  if (!result?.model) return "";
  const model = result.model === "gpt-6.1-terra" ? "GPT-6.1 Terra" : result.model;
  return [
    model,
    Number.isInteger(result.tokens) ? `${result.tokens}토큰` : "",
    Number.isFinite(result.ms) ? `${(result.ms / 1000).toFixed(1)}초` : "",
  ].filter(Boolean).join(" · ");
}

function openSchedule(id) {
  const row = eventFor(id);
  const dialog = app.querySelector("#schedule-sheet");
  if (!row || !dialog) return;
  const active = canTakePhoto(row);
  showSchedulePanel(dialog, "event", `<header class="sheet-head event-sheet-head">
      ${dialog.open ? iconButton("previous", "sheet-back", "이전 일정 화면으로 돌아가기") : ""}
      <span class="tone-icon ${presetClass(row.preset)}">${row.done ? icon("check") : missionIcon(row.preset)}</span>
      <h2 id="schedule-sheet-title">${esc(row.title)}</h2>
      ${iconButton("more", "schedule-actions", "일정 동작", "", row.id)}
      ${iconButton("close", "close-sheet", "닫기")}
    </header>
    <p class="sheet-caption">${dayLabel(dayKey(row.startsAt))} · ${localTime(row.startsAt)}–${dayKey(getEnd(row)) !== dayKey(row.startsAt) ? "다음 날 " : ""}${localTime(getEnd(row))}${row.repeat ? ` · ${esc(repeatLabel(row.repeat, dayNames))}` : ""}</p>
    <p class="sheet-condition" dir="auto">${row.done ? "사진 미션 완료" : esc(row.instruction)}</p>
    ${row.photoResult ? `<p class="sheet-caption">${esc(photoResultText(row.photoResult))}</p>` : ""}
    <div class="sheet-actions">
      ${iconButton("copy", "duplicate", "일정 복사", "sheet-copy", row.id)}
      ${row.done ? "" : button(`${icon("edit")} 일정 수정`, "edit", active ? "secondary" : "primary", row.id)}
      ${row.done ? "" : button(`${icon("camera")} 사진 미션`, "open-mission", active ? "primary" : "secondary", row.id)}
    </div>`);
}
function showScheduleActions(id) {
  const row = eventFor(id);
  const dialog = app.querySelector("#schedule-sheet");
  if (!row || !dialog) return;
  showSchedulePanel(dialog, "actions", `<header class="sheet-head event-sheet-head">
    ${dialog.open ? iconButton("previous", "sheet-back", "이전 일정 화면으로 돌아가기") : ""}
    <span class="tone-icon ${presetClass(row.preset)}">${missionIcon(row.preset)}</span>
    <h2 id="schedule-sheet-title">${esc(row.title)}</h2>${iconButton("close", "close-sheet", "닫기")}</header>
    <p class="sheet-caption">${dayLabel(dayKey(row.startsAt))} · ${localTime(row.startsAt)}</p>
    <div class="quick-actions">
      ${!row.done && mode === "week" ? button(`${icon("paint")} 범위 편집`, "paint-edit", "secondary", id) : ""}
      ${movable(row) ? button(`${icon("move")} 이동`, "place-move", "secondary", id) : ""}
      ${button(`${icon("copy")} 복사`, "place-copy", "secondary", id)}
      ${row.done ? "" : button(`${icon("edit")} 수정`, "edit", "secondary", id)}
      ${button(`${icon("trash")} 삭제`, "remove", "secondary danger", id)}
    </div>`);
}
function confirmScheduleRemoval(id, editorScope) {
  const row = eventFor(id);
  const dialog = app.querySelector("#schedule-sheet");
  if (!row || !dialog) return;
  const series = Boolean(row.seriesId) && editorScope == null;
  const following = editorScope === "future";
  showSchedulePanel(dialog, "remove", `<header class="sheet-head"><h2 id="schedule-sheet-title">${row.painted ? "칠한 일정 전체를 삭제할까요?" : following ? "이후 반복 일정까지 삭제할까요?" : "일정을 삭제할까요?"}</h2>${iconButton("close", "sheet-back", "취소")}</header>
    <p class="sheet-caption">${esc(row.title)} · ${dayLabel(dayKey(row.startsAt))} ${localTime(row.startsAt)}</p>
    <div class="quick-actions remove-actions">
      ${button(series ? "이 일정만 삭제" : "삭제", following ? "remove-future" : "remove-one", "secondary danger", id)}
      ${series ? button("이후 일정도 삭제", "remove-future", "secondary danger", id) : ""}
    </div>`);
}
function scheduleRow(event, action) {
  const caption =
    action === "use-template"
      ? `${localTime(event.startsAt)}–${localTime(getEnd(event))}${event.repeat ? ` · ${repeatLabel(event.repeat, dayNames)}` : ""}`
      : localTime(event.startsAt);
  return `<button type="button" class="agenda-item schedule-row" data-action="${action}" data-id="${esc(event.id)}">
    <span class="tone-icon ${presetClass(event.preset)}">${action === "open" && event.done ? icon("check") : missionIcon(event.preset)}</span>
    <span><strong>${esc(event.title)}</strong><small>${esc(caption)}</small></span>
    <span class="row-arrow">${icon("next")}</span></button>`;
}
function timeGrid() {
  const days = mode === "day" ? [selected] : timelineDays();
  const groups = new Map(days.map((day) => [day, groupsFor(day)]));
  const shapes = mode === "week" ? weekShapes(days, groups) : new Map();
  const heads =
    mode === "week"
      ? `<div class="time-days"><span></span>${days.map(dayButton).join("")}</div>`
      : "";
  const columns = days
    .map((day) => {
      const now =
        day === today()
          ? `<span class="now-line" style="top:${(minuteOfDay(Date.now()) * hourHeight) / 60}px"></span>`
          : "";
      return `<div class="time-column${day === today() ? " today-column" : ""}" data-column="${day}">${now}${blockMarkup(day, groups.get(day), shapes)}<div class="paint-layer" aria-hidden="true"></div></div>`;
    })
    .join("");
  const tick = timeScales[timeScale].minutes;
  const times = Array.from({ length: 1440 / tick }, (_, index) => {
    const value = index * tick;
    return `<span>${pad(Math.floor(value / 60))}:${pad(value % 60)}</span>`;
  }).join("");
  return `<section class="timeline ${mode}" style="--cols:${days.length};--hour:${hourHeight}px;--tick:${hourHeight * tick / 60}px" aria-label="${modes[mode]} 시간표">
    ${mode === "week" ? rangeToolbar() : ""}
    ${heads}
    <div class="time-scroll"><div class="time-body"><div class="hours">${times}</div>${columns}</div></div><p class="drag-readout" aria-hidden="true" hidden></p>
  </section>`;
}
function monthGrid() {
  const date = atDay(selected);
  date.setDate(1);
  const first = visibleWeek(dayKey(date))[0];
  const length = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const count = Math.ceil((((date.getDay() + 6) % 7) + length) / 7) * 7;
  const cells = Array.from({ length: count }, (_, index) => {
    const day = addDays(first, index);
    const rows = eventsOn(day);
    return `<button type="button" class="${dateClass(day)}${day.slice(0, 7) !== selected.slice(0, 7) ? " outside" : ""}" data-action="select-day" data-id="${day}" aria-pressed="${day === selected}" aria-label="${dayLabel(day)} 일정 ${rows.length}개"><b>${atDay(day).getDate()}</b>
      <span class="dots">${rows
        .slice(0, 3)
        .map((row) => `<i class="${esc(row.preset)}"></i>`)
        .join("")}</span></button>`;
  }).join("");
  const rows = eventsOn(selected)
    .map(
      (event) =>
        `<button type="button" class="agenda-item" data-action="open" data-id="${esc(event.id)}"><span class="tone-icon ${presetClass(event.preset)}">${event.done ? icon("check") : missionIcon(event.preset)}</span><strong>${esc(event.title)}</strong><time>${localTime(event.startsAt)}</time>${event.done ? "<small>완료</small>" : ""}</button>`,
    )
    .join("");
  return `<div class="month-scroll">${rangeToolbar()}<section class="month-grid" aria-label="월간 달력"><div class="month-weekdays">${["월", "화", "수", "목", "금", "토", "일"].map((name) => `<span>${name}</span>`).join("")}</div><div class="month-cells">${cells}</div></section>
    <section class="agenda"><h2>${dayLabel(selected)}</h2>${rows || "<p>예정된 일정이 없어요.</p>"}</section></div>`;
}
function focusAvailable() {
  return android?.focusAvailable?.() ?? Boolean(android?.focusEnabled);
}
function permissionsBanner() {
  if (!android) return "";
  if (!android.exactAllowed() || !android.notificationsAllowed())
    return button("알림 권한 설정", "permissions", "permission");
  if (focusAvailable() && !android.focusEnabled?.())
    return button("집중 잠금 설정", "settings", "permission");
  return "";
}
function rememberCalendarPosition() {
  const content = app.querySelector(".time-scroll, .month-scroll");
  if (content?.dataset.calendarView)
    calendarPositions.set(content.dataset.calendarView, content.scrollTop);
}
function dayOverview(rows) {
  return `<section class="day-overview" aria-label="일정 한눈에">
    <div class="overview-heading"><button type="button" class="overview-header" data-action="day-list" aria-label="일정 한눈에, 전체 ${rows.length}개 보기">
      <strong>일정 한눈에</strong><span>전체 ${rows.length}개 ${icon("next")}</span></button>${iconButton("plus", "add", "일정 추가", "overview-control")}</div>
    <div class="overview-rows">${rows.slice(0, 3).map((row) => `<div class="overview-line"><button type="button" class="overview-row ${presetClass(row.preset)}${row.done ? " is-done" : ""}" data-action="overview-event" data-id="${esc(row.id)}">
      <span class="overview-marker" aria-hidden="true"></span><time>${localTime(row.startsAt)}</time><strong dir="auto">${esc(row.title)}</strong>${row.done ? icon("check") : ""}</button>
      ${iconButton("more", "schedule-actions", `${row.title} 수정 및 이동`, "overview-control", row.id)}</div>`).join("")}</div>
    </section>`;
}
function isCurrentCard(row, now) {
  return canTakePhoto(row, now) && now < getEnd(row);
}
function dayDeck() {
  const rows = eventsOn(selected);
  const cards = rows.filter((row) => !row.done);
  const done = rows.length - cards.length;
  const completed = done ? button(`${icon("check")} 완료 ${done}개`, "day-completed", "deck-completed") : "";
  return `<section class="day-deck" aria-label="사진 미션 카드">
    <div class="capture-track">${cards.map((row) => `<article class="capture-card ${presetClass(row.preset)}">
      <button type="button" class="capture-card-face" data-action="day-photo" data-id="${esc(row.id)}">
        <span class="capture-time"><time datetime="${new Date(row.startsAt).toISOString()}">${localTime(row.startsAt)}</time><span class="capture-current" hidden>지금</span></span>
        <strong dir="auto">${esc(row.title)}</strong>
        <span class="capture-viewfinder"><span class="card-shutter">${icon("shutter")}</span></span>
      </button>
    </article>`).join("")}
    <article class="capture-card add-mission-card"><button type="button" class="capture-card-face" data-action="add" aria-label="미션 추가">
      <span class="add-card-icon">${icon("plus")}</span><strong>새 미션</strong></button></article></div>
    <div class="deck-footer">
      ${cards.length ? `<div class="deck-pagination" role="group" aria-label="카드 넘기기">
        <button type="button" class="icon" data-card-step="-1" aria-label="이전 카드">${icon("previous")}</button>
        <span class="deck-position" role="status"></span>
        <button type="button" class="icon" data-card-step="1" aria-label="다음 카드">${icon("next")}</button>
      </div>` : ""}${completed}
    </div>${dayOverview(rows)}</section>`;
}
function renderWebReminder(now) {
  const slot = app.querySelector("#web-reminder");
  if (!slot || android || document.hidden) return Infinity;
  const push = webReminders.status();
  if (push.enabled && push.allowed && push.synced) {
    if (slot.dataset.reminder) {
      slot.dataset.reminder = "";
      slot.replaceChildren();
    }
    webReminder = undefined;
    return Infinity;
  }
  const current = eventFor(webReminder?.id);
  if (webReminder && (!current || current.done || current.dueAt !== webReminder.dueAt || now >= webReminder.expires)) webReminder = undefined;
  if (!webReminder) {
    const row = events.find((event) => !event.done && event.dueAt <= now && now - event.dueAt < 75_000
      && !shownWebReminders.has(`${event.id}:${event.dueAt}`));
    if (row) {
      const key = `${row.id}:${row.dueAt}`;
      shownWebReminders.add(key);
      webReminder = { id: row.id, key, dueAt: row.dueAt, expires: now + 75_000 };
    }
  }
  if (slot.dataset.reminder !== (webReminder?.key || "")) {
    slot.dataset.reminder = webReminder?.key || "";
    slot.innerHTML = webReminder ? `<div class="web-reminder"><button type="button" data-action="reminder-photo" data-id="${esc(webReminder.id)}">
      ${icon("shutter")}<strong dir="auto">${esc(eventFor(webReminder.id).title)}</strong><span>사진 찍기</span></button>${iconButton("close", "dismiss-reminder", "알림 닫기")}</div>` : "";
  }
  let next = webReminder?.expires ?? Infinity;
  for (const row of events) if (!row.done && row.dueAt > now) next = Math.min(next, row.dueAt);
  return next;
}
function updateCalendarTiming() {
  clearTimeout(refreshHandle);
  const now = Date.now();
  let next = renderWebReminder(now);
  for (const card of app.querySelectorAll('[data-action="day-photo"]')) {
    const row = eventFor(card.dataset.id);
    if (!row) continue;
    const ready = canTakePhoto(row, now);
    const label = ready ? "사진 찍기" : `${localTime(row.startsAt)}부터 촬영`;
    const current = isCurrentCard(row, now);
    card.classList.toggle("capture-pending", !ready);
    card.parentElement.classList.toggle("is-current", current);
    card.querySelector(".capture-current").hidden = !current;
    card.setAttribute("aria-label", `${row.title}, ${current ? "지금 진행 중, " : ""}${label}`);
    if (row.startsAt > now) next = Math.min(next, row.startsAt);
    if (current) next = Math.min(next, getEnd(row));
  }
  if (next > now && next - now < 2_147_000_000)
    refreshHandle = setTimeout(updateCalendarTiming, next - now + 40);
}
function moveDeckTo(track, card) {
  track.scrollTo({
    left: card.offsetLeft - track.firstElementChild.offsetLeft,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}
function setupDayDeck() {
  updateCalendarTiming();
  const track = app.querySelector(".capture-track");
  if (!track) return;
  const cards = [...track.children];
  const ids = cards.map((card) => card.querySelector(".capture-card-face").dataset.id || "");
  const day = selected;
  const pager = app.querySelector(".deck-pagination");
  if (!pager) {
    dayCardPositions.set(day, { id: ids[0], index: 0 });
    return;
  }
  const step = () => cards[1].offsetLeft - cards[0].offsetLeft;
  const last = cards.length - 1;
  const indexAtScroll = () => Math.min(last, Math.max(0, Math.round(track.scrollLeft / step())));
  const position = pager.querySelector(".deck-position");
  const previous = pager.querySelector('[data-card-step="-1"]');
  const next = pager.querySelector('[data-card-step="1"]');
  const overviewRows = [...app.querySelectorAll(".overview-row")];
  const update = () => {
    const index = indexAtScroll();
    dayCardPositions.set(day, { id: ids[index], index });
    const label = `${index + 1} / ${cards.length}`;
    if (position.textContent !== label) position.textContent = label;
    previous.disabled = index === 0;
    next.disabled = index === last;
    for (const row of overviewRows) row.setAttribute("aria-current", String(row.dataset.id === ids[index]));
  };
  const stored = dayCardPositions.get(day);
  const savedIndex = ids.indexOf(stored?.id);
  const now = Date.now();
  const current = ids.findIndex((id) => id && isCurrentCard(eventFor(id), now));
  const upcoming = ids.findIndex((id) => id && getEnd(eventFor(id)) > now);
  const first = savedIndex >= 0 ? savedIndex : stored ? Math.min(stored.index, last - 1) : Math.max(0, current >= 0 ? current : upcoming);
  track.scrollLeft = first * step();
  update();
  track.addEventListener("scroll", update, { passive: true });
  pager.addEventListener("click", (event) => {
    const direction = Number(event.target.closest("[data-card-step]")?.dataset.cardStep);
    if (!direction) return;
    const index = Math.max(0, Math.min(last, indexAtScroll() + direction));
    moveDeckTo(track, cards[index]);
  });
}
function renderCalendar(keepScroll = false) {
  clearTimeout(refreshHandle);
  clearGesture();
  rememberCalendarPosition();
  const views = ["day", "week"]
    .map(
      (id) => `<button type="button" data-action="calendar-mode" data-id="${id}" aria-pressed="${mode === id || (mode === "month" && id === "week")}">${modes[id]}</button>`,
    )
    .join("");
  const title = heading();
  const date = atDay(selected);
  const dayMode = mode === "day";
  const cards = dayMode && !placement && !painting;
  app.dataset.screen = "calendar";
  app.classList.toggle("is-placing", Boolean(placement));
  app.classList.toggle("is-painting", Boolean(painting));
  app.innerHTML = `<div class="calendar-start"><div class="brand-lockup">${brandMark}<span><strong>첫컷</strong><small>시작은 사진 한 장</small></span></div><div class="calendar-tabs" role="group" aria-label="보기 전환">${views}</div></div>
    <header class="calendar-bar" aria-label="첫컷 캘린더">
    <div class="period-nav">${iconButton("previous", "previous", "이전 기간")}<h1${dayMode ? ` aria-label="${date.getFullYear()}년 ${dayLabel(selected)}"` : ""}>${title}${dayMode ? ` <small>${dayNames[date.getDay()]}</small>` : ""}</h1>${iconButton("next", "next", "다음 기간")}</div>
    <div class="calendar-tools">${iconButton("more", "calendar-menu", "캘린더 메뉴")}${placement || cards ? "" : iconButton("plus", "add", "새 일정", "add-schedule")}</div></header>
    <div id="permissions">${permissionsBanner()}</div>
    ${android ? "" : '<div id="web-reminder" aria-live="polite" data-reminder=""></div>'}
    ${dayMode ? `<div class="day-strip" role="group" aria-label="이번 주 날짜">${visibleWeek(selected).map(dayButton).join("")}</div>` : ""}
    ${cards ? dayDeck() : mode === "month" ? monthGrid() : timeGrid()}
    ${placement ? `<div class="calendar-action"><div class="placement-bar" role="status"><span>${icon(placement.kind)}<span><strong>${esc(eventFor(placement.id)?.title)}</strong><small>${placement.kind === "copy" ? "복사할 시간 칸을 눌러 주세요" : "옮길 시간 칸을 눌러 주세요"}</small></span></span>${button("취소", "cancel-placement", "secondary")}</div></div>` : ""}
    ${painting ? paintBar() : ""}
    <dialog class="template-sheet schedule-sheet" id="schedule-sheet" aria-labelledby="schedule-sheet-title"></dialog>`;
  syncWebNavigation();
  if (cards) return setupDayDeck();
  if (painting) {
    const originals = new Set(painting.members.map(({ id }) => id));
    for (const block of app.querySelectorAll("[data-block]")) {
      if (originals.has(block.dataset.block)) block.classList.add("paint-original");
    }
    renderPaint();
  }
  updateCalendarTiming();
  const scroller = app.querySelector(".time-scroll, .month-scroll");
  const view = mode === "week" ? `${timelineSpan}-${timelineDays()[0]}` : mode === "month" ? selected.slice(0, 7) : selected;
  scroller.dataset.calendarView = `${mode}-${view}`;
  const savedScroll = calendarPositions.get(scroller.dataset.calendarView);
  if (keepScroll && savedScroll != null) scroller.scrollTop = savedScroll;
  else if (mode !== "month") {
    const ordered = (
      mode === "day"
        ? eventsOn(selected)
        : timelineDays().flatMap(eventsOn)
    )
      .map((row) => minuteOfDay(row.startsAt))
      .sort((a, b) => a - b);
    const defaultStart =
      ordered[0] ??
      (selected === today() ? Math.max(540, minuteOfDay(Date.now())) : 540);
    scroller.scrollTop = Math.max(0, Math.floor(defaultStart / 60 - 1) * hourHeight);
  }
}
function openCalendar(day = selected, keepScroll = false) {
  clearTimeout(refreshHandle);
  if (routeGate()) return;
  if (!restoringPage) {
    pageTrail.length = 0;
    painting = undefined;
  }
  selected = day;
  screen = "calendar";
  eventId = "";
  captureDay = undefined;
  renderCalendar(keepScroll);
}
function switchCalendarMode(id) {
  if (!Object.hasOwn(modes, id) || mode === id) return;
  painting = undefined;
  if (id === "week" && mode === "month") timelineSpan = 7;
  mode = id;
  if (id === "day" && !placement) selected = today();
  try {
    localStorage.setItem("hankan-calendar-view", mode);
  } catch {
    /* View preference is optional. */
  }
  renderCalendar();
  app.querySelector('[data-action="calendar-mode"][aria-pressed="true"]')?.focus({ preventScroll: true });
}
function movePeriod(amount) {
  if (painting) return movePaintPeriod(amount);
  if (mode === "month") {
    const date = atDay(selected);
    date.setDate(1);
    date.setMonth(date.getMonth() + amount);
    selected = dayKey(date);
  } else selected = addDays(selected, amount * (mode === "week" ? timelineSpan : 1));
  renderCalendar();
}
function showPage(title, body, name, tools = "") {
  clearTimeout(refreshHandle);
  clearGesture();
  rememberCalendarPosition();
  placement = undefined;
  app.classList.remove("is-placing");
  enterPage(name);
  painting = undefined;
  app.classList.remove("is-painting");
  app.dataset.screen = name;
  app.innerHTML = `<header class="page-head">${backButton()}<h1>${title}</h1>${tools}</header><div class="page-content">${body}</div>`;
  syncWebNavigation();
}
function settingsPage() {
  const active = betaConnected();
  const cloud = `<section class="card settings"><h2>사진 판독</h2><p>${active ? "첫컷 AI 이용 중" : "기기 내 사진 판독 사용 중"}</p>
    <div class="settings-actions">${button(active ? "AI 이용 설정" : "초대 코드 입력", "openai", "secondary")}
    ${android?.openAiUsage ? button("모델별 비용", "cost", "secondary") : ""}</div></section>`;
  const content = android
    ? `<section class="card settings">${
        focusAvailable()
          ? `<h2>집중 잠금</h2><p>일정 중 다른 앱을 열면 사진 미션으로 돌아와요. 전화와 설정은 사용할 수 있어요.</p>
        ${button(android.focusEnabled?.() ? "접근성 설정 열기" : "집중 잠금 켜기", "focus", "secondary")}`
          : ""
      }
        <h2>예약 알림</h2><p>${android.exactAllowed() && android.notificationsAllowed() ? "예약 알림이 켜져 있어요." : "정확한 시간에 알림을 받으려면 권한을 켜 주세요."}</p>
        ${android.exactAllowed() && android.notificationsAllowed() ? "" : button("알림 권한 설정", "permissions", "secondary")}</section>`
    : matchMedia("(display-mode: standalone)").matches
      ? ""
      : `<section class="card settings"><h2>웹앱 설치</h2><p>Chrome에서 이 페이지를 열고 메뉴(⋮)에서 <strong>홈 화면에 추가</strong>를 선택하세요.</p></section>`;
  showPage(
    "설정",
    `${cloud}${content}${android ? "" : webReminderSettings()}<section class="card settings"><h2>캘린더 가져오기</h2><p>.ics 파일의 일정에 사진 미션을 붙일 수 있어요.</p>${button("파일 선택", "import", "secondary")}</section>`,
    "settings",
  );
}
function webReminderSettings() {
  const state = webReminders.status();
  const description = state.blocked
    ? "Chrome에서 첫컷 사이트의 알림을 허용해 주세요."
    : state.pending ? "일정을 알림 서버에 저장하고 있어요."
    : state.enabled && state.synced && state.allowed
      ? "화면을 잠그거나 앱을 닫아도 일정 시작 시간에 알려드려요."
      : state.enabled ? "예약 알림을 다시 연결해 주세요."
      : "일정 시작 시간에 화면 밖에서도 알림을 받아요.";
  const connected = state.enabled && state.synced && state.allowed;
  return `<section class="card settings" id="web-reminder-settings"><h2>예약 알림</h2><p>${state.supported ? description : "갤럭시 Chrome에서 첫컷을 열어 설정할 수 있어요."}</p>
    ${state.supported ? `<div class="settings-actions">
      ${!connected ? button(state.enabled ? "알림 다시 연결" : "화면 밖 알림 켜기", "enable-web-reminders", "secondary") : ""}
      ${connected ? button(state.testing ? "보내는 중…" : "테스트 알림 보내기", "test-web-reminders", "secondary") : ""}
      ${state.enabled ? button("알림 끄기", "disable-web-reminders", "text") : ""}
    </div>` : ""}</section>`;
}

async function changeWebReminders(action) {
  try {
    if (action === "enable-web-reminders") {
      if (await webReminders.enable()) toast("예약 알림을 켰어요.");
      else toast("일정 알림 연결을 확인해 주세요.");
    } else if (action === "test-web-reminders") {
      await webReminders.test();
      toast("테스트 알림을 보냈어요.");
    } else {
      await webReminders.disable();
      toast("화면 밖 알림을 껐어요.");
    }
  } catch (error) {
    toast(webReminders.message(error));
  } finally {
    refreshWebReminderSettings();
  }
}

function refreshWebReminderSettings() {
  const section = app.querySelector("#web-reminder-settings");
  if (section) section.outerHTML = webReminderSettings();
  else if (screen === "calendar") updateCalendarTiming();
}

function openWebReminder(id, test) {
  if (test) return toast("테스트 알림이 도착했어요.");
  try { loadBrowserState(localStorage.getItem(key)); } catch { /* Keep the loaded calendar. */ }
  refreshEvents();
  if (eventFor(id)) openMission(id);
  else toast("이 브라우저에 저장된 일정을 찾을 수 없어요.");
}

const photoFeedback = {
  one_page: "책의 양쪽 페이지와 가운데 접힌 부분이 보이게 찍어 주세요.",
  closed_book: "책을 펼친 뒤 속 페이지가 보이게 찍어 주세요.",
  unclear: "빛이 있는 곳에서 초점을 맞춰 다시 찍어 주세요.",
  missing: "미션에 적힌 장면이 잘 보이게 다시 찍어 주세요.",
};

class PhotoProviderError extends Error {}
function openAiError(code) {
  const messages = {
    invalid_server: "서버의 HTTPS 주소를 확인해 주세요.",
    directory:
      "첫컷 판독 서버 정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    invalid_invite: "첫컷 베타 초대 코드를 확인해 주세요.",
    invalid_connect_link: "첫컷 개인 연결 링크가 만료되었거나 올바르지 않아요.",
    provider_auth: "현재 첫컷 AI를 준비 중이에요. 잠시 뒤 다시 시도해 주세요.",
    rate_limit: "첫컷 AI 사용량이 몰렸어요. 잠시 뒤 다시 찍어 주세요.",
    billing_required: "운영자 API 잔액이 부족해요.",
    unconfigured: "현재 첫컷 AI를 준비 중이에요. 잠시 뒤 다시 시도해 주세요.",
    unauthorized: "설정에서 유효한 첫컷 초대 코드를 입력해 주세요.",
    beta_limit: "오늘 또는 이번 달의 AI 판독 횟수를 모두 사용했어요.",
    provider_output: "사진 판정이 완료되지 않았어요. 다시 시도해 주세요.",
    invalid_event: "현재 일정에서 사진을 다시 찍어 주세요.",
    invalid_photo: "사진을 다시 찍어 주세요.",
    storage: "OpenAI 연결을 저장하지 못했어요.",
  };
  return (
    messages[code] ||
    "OpenAI에 연결하지 못했어요. 인터넷을 확인하고 다시 시도해 주세요."
  );
}
let openAiSequence = 0;
const openAiJobs = new Map();
function openAiRequest(action, ...args) {
  const request = ++openAiSequence;
  return new Promise((resolve) => {
    const finish = (result) => {
      clearTimeout(timeout);
      openAiJobs.delete(request);
      resolve(result);
    };
    const timeout = setTimeout(() => finish({ error: "network" }), 31_000);
    openAiJobs.set(request, finish);
    try {
      android[action](request, ...args);
    } catch {
      finish({ error: "network" });
    }
  });
}
window.turnOpenAiResult = (request, result) => {
  openAiJobs.get(request)?.(JSON.parse(result));
};
const webBetaKey = "hankan-beta-access";
const webBetaStorage = ["localStorage", "sessionStorage"];

function loadWebBeta() {
  for (const type of webBetaStorage) {
    try {
      const state = JSON.parse(window[type].getItem(webBetaKey));
      if (state?.code) return state;
    } catch {
      // Another storage area may be available in the embedded browser.
    }
  }
}

let webBeta = !android ? loadWebBeta() : undefined;
function setWebBeta(state) {
  webBeta = state;
  for (const type of webBetaStorage) {
    try {
      if (state) window[type].setItem(webBetaKey, JSON.stringify(state));
      else window[type].removeItem(webBetaKey);
    } catch {
      // The active tab retains its in-memory connection if storage is blocked.
    }
  }
}

function betaConnected() {
  return android ? Boolean(android.openAiServer()) : Boolean(webBeta?.code);
}
function openAiPage() {
  showPage(
    "첫컷 AI 이용",
    `<form id="openai-form" class="card settings form">
    <p>초대 코드를 한 번 입력하면 첫컷 AI가 미션 사진을 판독해요.</p>
    <label>초대 코드<input name="invite" type="password" autocomplete="off" spellcheck="false" maxlength="68" required></label>
    <div class="form-actions">${betaConnected() ? button("연결 해제", "clear-openai", "text") : ""}<button type="submit" class="button primary">이용 시작</button></div>
    </form>`,
    "openai",
  );
}
async function betaFetch(origin, path, code, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(`${origin}/beta/${path}`, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: {
        ...(code ? { Authorization: `Bearer ${code}` } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function webBetaAddress() {
  const { origin } = await (
    await fetch("./server/provider.json", { cache: "no-store" })
  ).json();
  if (typeof origin !== "string") return "";
  return /^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(origin) ||
    origin === "https://oliqosufwcubqaqugodf.supabase.co/functions/v1/hankan-photo"
    ? origin
    : "";
}

async function activateWebBeta(code) {
  if (!/^hc1\.[A-Za-z0-9_-]{24,64}$/.test(code))
    return { error: "invalid_invite" };
  try {
    const origin = await webBetaAddress();
    if (!origin) return { error: "directory" };
    const result = await betaFetch(origin, "status", code, {});
    if (result.active) setWebBeta({ origin, code });
    return result;
  } catch {
    return { error: "network" };
  }
}

async function useWebBetaLink(link) {
  try {
    const origin = await webBetaAddress();
    if (!origin) return { error: "directory" };
    const result = await betaFetch(origin, "connect", "", { link });
    if (result.active && /^hc1\.[A-Za-z0-9_-]{24,64}$/.test(result.access)) {
      setWebBeta({ origin, code: result.access });
      return { active: true };
    }
    return { error: result.error || "invalid_connect_link" };
  } catch {
    return { error: "network" };
  }
}

async function connectWebBetaFromLink() {
  if (android) return;
  const url = new URL(location.href);
  const link = url.searchParams.get("connect");
  const code = url.hash.startsWith("#ai=") ? url.hash.slice(4) : "";
  if (!link && !code) return;
  showPage(
    "첫컷 AI",
    '<section class="card settings" role="status">AI 연결 중…</section>',
    "openai",
  );
  const result = link ? await useWebBetaLink(link) : await activateWebBeta(code);
  if (result.active) {
    url.searchParams.delete("connect");
    if (code) url.hash = "";
    history.replaceState(history.state, "", url);
    if (screen === "openai") openCalendar();
    toast("첫컷 AI를 연결했어요.");
  } else {
    if (screen === "openai")
      showPage(
        "첫컷 AI",
        `<section class="card settings"><p role="status">${esc(openAiError(result.error))}</p>${button("다시 연결", "retry-ai-link", "primary")}</section>`,
        "openai",
      );
  }
}

async function verifyWebBeta(blob, preset, condition) {
  const source = await createImageBitmap(blob);
  const scale = Math.min(1, 1180 / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  source.close();
  const image = canvas.toDataURL("image/jpeg", 0.88).split(",")[1];
  try {
    const origin = await webBetaAddress();
    if (!origin) return { error: "directory" };
    return await betaFetch(origin, "verify", webBeta.code, {
      image,
      preset,
      condition,
    });
  } catch {
    return { error: "network" };
  }
}

async function registerOpenAi(form) {
  const control = form.querySelector('button[type="submit"]');
  if (control.disabled) return;
  const input = form.elements.invite;
  const code = input.value.trim();
  input.value = "";
  control.disabled = true;
  control.textContent = "연결 중…";
  const result = android
    ? await openAiRequest("activateBeta", code)
    : await activateWebBeta(code);
  if (result.active) {
    if (screen === "openai") settingsPage();
    toast("첫컷 AI를 연결했어요.");
  } else {
    control.disabled = false;
    control.textContent = "이용 시작";
    toast(openAiError(result.error));
  }
}

const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 5,
  maximumFractionDigits: 7,
});
const tokenCount = new Intl.NumberFormat("ko-KR");
function formatCost(nanos) {
  return dollars.format(nanos / 1_000_000_000);
}

function costPage(month) {
  const { currentMonth, months } = JSON.parse(android.openAiUsage());
  const periods = [...new Set([currentMonth, ...Object.keys(months)])]
    .sort()
    .reverse();
  if (!periods.includes(month)) month = currentMonth;
  const models = Object.entries(months[month] || {}).sort(
    ([, a], [, b]) => (b.usdNanos || 0) - (a.usdNanos || 0),
  );
  const total = models.reduce((sum, [, row]) => sum + (row.usdNanos || 0), 0);
  const unpriced = models.reduce(
    (sum, [, row]) => sum + (row.unpriced || 0),
    0,
  );
  const rows = models
    .map(
      ([model, row]) =>
        `<article class="cost-row"><h2>${esc(model)}</h2><strong>${formatCost(row.usdNanos || 0)}</strong>
      <p>사진 ${row.photos || 0}회 · 키 확인 ${row.registrations || 0}회<br>입력 ${tokenCount.format(row.input || 0)} · 출력 ${tokenCount.format(row.output || 0)} 토큰</p></article>`,
    )
    .join("");
  showPage(
    "모델별 비용",
    `<section class="card settings form">
    <label>기록 기간<select id="cost-month">${periods.map((period) => `<option value="${esc(period)}"${month === period ? " selected" : ""}>${esc(period)}</option>`).join("")}</select></label>
    <div class="cost-total"><span>예상 비용</span><strong>${formatCost(total)}</strong></div>
    <p>OpenAI 공개 단가 기준 · 이 기기의 요청${unpriced ? ` · 비용 미확인 ${unpriced}회` : ""}</p>
    ${rows || "<p>이 기간에는 OpenAI 사용 기록이 없어요.</p>"}
    </section>`,
    "cost",
  );
}

const timeLabels = { start: "시작", end: "종료" };
const timeMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clockTime = (minutes) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;

function timeField(field, time) {
  return `<button type="button" class="time-field" data-action="pick-time" data-id="${field}"><span>${timeLabels[field]}</span><strong data-time-value>${time}</strong>${icon("clock")}</button><input type="hidden" name="${field}" value="${time}">`;
}
function showTimePicker(form, field) {
  const dialog = app.querySelector("#time-sheet");
  const [hour, minute] = form.elements[field].value.split(":");
  dialog.timeChoice = { field, hour, minute };
  const minuteChoices = [...new Set(["00", "15", "30", "45", minute])].sort();
  const pick = (value, part, selected) => `<button type="button" data-action="choose-time" data-part="${part}" data-id="${value}" aria-pressed="${selected}">${value}</button>`;
  dialog.innerHTML = `<header class="sheet-head"><h2 id="time-sheet-title">${timeLabels[field]} 시각</h2>${iconButton("close", "close-time", "닫기")}</header>
    <div class="time-options" role="group" aria-label="시">${Array.from({ length: 24 }, (_, i) => pick(pad(i), "hour", i === Number(hour))).join("")}</div>
    <div class="time-options minute-options" role="group" aria-label="분">${minuteChoices.map((value) => pick(value, "minute", value === minute)).join("")}</div>
    ${button(`${hour}:${minute} 적용`, "apply-time", "primary time-apply")}`;
  showDialog(dialog);
}
function renderEditorTimes(form) {
  for (const field of Object.keys(timeLabels)) {
    const trigger = form.querySelector(`[data-action=pick-time][data-id=${field}]`);
    const value = form.elements[field].value;
    const label = field === "end" && form.elements.overnight.checked ? `다음 날 ${value}` : value;
    trigger.querySelector("strong").textContent = label;
    trigger.setAttribute("aria-label", `${timeLabels[field]} 시각 ${label}`);
  }
}
function applyTimeChoice(dialog) {
  const form = app.querySelector("#event-form");
  const { field, hour, minute } = dialog.timeChoice;
  const { start, end, overnight } = form.elements;
  const next = Number(hour) * 60 + Number(minute);
  if (field === "start") {
    const duration = timeMinutes(end.value) - timeMinutes(start.value) + (overnight.checked ? 1440 : 0);
    const nextEnd = next + (duration > 0 && duration <= 1440 ? duration : 45);
    start.value = clockTime(next);
    end.value = clockTime(nextEnd);
    overnight.checked = nextEnd >= 1440;
  } else {
    end.value = clockTime(next);
    overnight.checked = next < timeMinutes(start.value) || (next === timeMinutes(start.value) && overnight.checked);
  }
  renderEditorTimes(form);
  dialog.close();
}
const repeatChoices = {
  once: "한 번만",
  daily: "매일",
  weekly: "매주",
  monthly: "매월",
};
const weekOrder = [1, 2, 3, 4, 5, 6, 0];

function repeatFields(event, start) {
  const rule = event?.repeat;
  const date = dayKey(start);
  const days = rule?.weekdays?.length ? rule.weekdays : [weekday(date)];
  return `
    ${event?.seriesId ? `<label>수정할 일정<select name="scope"><option value="single">이 일정만</option><option value="future">이 일정과 이후 일정</option></select></label>` : ""}
    <div class="repeat-fields" data-repeat-fields${event?.seriesId ? " hidden" : ""}>
      <label>반복<select name="repeatKind">${Object.entries(repeatChoices)
        .map(
          ([kind, label]) =>
            `<option value="${kind}"${(rule?.kind || "once") === kind ? " selected" : ""}>${label}</option>`,
        )
        .join("")}</select></label>
      <fieldset class="weekday-picker" data-repeat-days hidden><legend>반복 요일</legend>
        <div>${weekOrder.map((day) => `<label><input type="checkbox" name="repeatDay" value="${day}"${days.includes(day) ? " checked" : ""}><span>${dayNames[day]}</span></label>`).join("")}</div>
      </fieldset>
      <label data-repeat-end hidden>반복 종료일<input name="repeatUntil" type="date" min="${date}" value="${esc(rule?.until >= date ? rule.until : addDays(date, 27))}"></label>
      <p class="repeat-preview" data-repeat-preview hidden></p>
    </div>`;
}
function readRepeat(form) {
  const fields = new FormData(form);
  const kind = fields.get("repeatKind");
  if (!kind || kind === "once" || fields.get("scope") === "single") return null;
  const rule = {
    kind,
    until: fields.get("repeatUntil"),
    weekdays: kind === "weekly" ? fields.getAll("repeatDay").map(Number) : [],
  };
  if (kind === "monthly" && fields.get("date")) {
    const existing = eventFor();
    const date = fields.get("date");
    rule.monthDay =
      existing?.repeat?.monthDay && dayKey(existing.startsAt) === date
        ? existing.repeat.monthDay
        : atDay(date).getDate();
  }
  return rule;
}
function updateRepeatFields(form) {
  const group = form.querySelector("[data-repeat-fields]");
  const date = form.elements.date.value;
  group.hidden = form.elements.scope?.value === "single";
  const rule = readRepeat(form);
  form.querySelector("[data-repeat-days]").hidden = rule?.kind !== "weekly";
  form.querySelector("[data-repeat-end]").hidden = !rule;
  const end = form.elements.repeatUntil;
  end.required = Boolean(rule);
  end.min = date;
  if (date && (!end.value || end.value < date)) end.value = addDays(date, 27);
  const preview = form.querySelector("[data-repeat-preview]");
  preview.hidden = true;
  if (rule && date) {
    try {
      const total = recurringDates(
        date,
        end.value,
        rule.kind,
        rule.weekdays,
        rule.monthDay,
      ).length;
      preview.textContent = `${repeatLabel(rule, dayNames)} · ${total}회`;
      preview.hidden = false;
    } catch {
      /* Show the validation message when the user saves. */
    }
  }
}

function editForm(event, override, template, range) {
  if (event?.done) return;
  const nearest = Math.ceil((Date.now() + minute) / quarter) * quarter;
  const defaultStart =
    selected === today() ? nearest : dayAtMinute(selected, 540);
  if (!range && event?.painted) {
    const members = shapeMembers(event);
    if (members.some((row) => row.done)) return toast("완료한 미션이 있는 일정이에요.");
    range = { members, slots: members.map(scheduleSlot) };
  }
  const start = range?.slots[0].startsAt || event?.startsAt || override || defaultStart;
  const end = event ? getEnd(event) : start + defaultDuration;
  showPage(
    event ? "일정 수정" : "새 일정",
    `<form id="event-form" class="card form">
    ${range ? `<div class="range-summary">${icon("calendar")} <span>${esc(rangeLabel(range.slots))}</span></div>` : ""}
    ${!event && events.length ? button(`${icon("copy")} 기존 일정 불러오기 ${icon("next")}`, "choose-template", "template-entry") : ""}
    <label>일정 이름<input name="title" placeholder="예: 저녁 독서" required maxlength="60" value="${esc(event?.title)}" autocomplete="off"></label>
    <section class="condition-card" aria-label="사진 미션">
      <div class="condition-heading"><label for="condition">${icon("spark")} 사진 조건</label><button type="button" class="button text recommend-reset" data-action="recommend-reset" hidden>다시 추천</button></div>
      <textarea id="condition" name="condition" rows="2" maxlength="160" dir="auto" placeholder="일정 이름을 입력하면 추천돼요" required></textarea>
      <small data-recommend-status role="status" hidden></small>
    </section>
    ${range ? "" : `<label>날짜<input name="date" type="date" required value="${dayKey(start)}"></label>
    <div class="fields">${timeField("start", localTime(start))}${timeField("end", localTime(end))}</div>
    <details class="editor-options"${event?.seriesId ? " open" : ""}><summary>${icon("repeat")} 반복 및 기타${icon("next")}</summary>
      <div class="editor-options-body"><label class="check"><input type="checkbox" name="overnight"${dayKey(start) !== dayKey(end) ? " checked" : ""}> 종료가 다음 날</label>
      ${repeatFields(event, start)}</div>
    </details>`}
    ${event ? button("일정 삭제", "remove", "text danger delete-event") : ""}
    </form><dialog class="template-sheet" id="template-sheet" aria-labelledby="template-title"></dialog>
    <dialog class="template-sheet time-sheet" id="time-sheet" aria-labelledby="time-sheet-title"></dialog>
    <dialog class="template-sheet schedule-sheet" id="schedule-sheet" aria-labelledby="schedule-sheet-title"></dialog>`,
    "editor",
    `<button class="button primary editor-save" type="submit" form="event-form">저장</button>`,
  );
  eventId = event?.id || "";
  const form = app.querySelector("#event-form");
  form.paintedRange = range;
  if (template) applyTemplate(form, template);
  else setMissionSource(form, event);
  if (!range) {
    renderEditorTimes(form);
    updateRepeatFields(form);
  }
}

function formMission(form) {
  const instruction = form.elements.condition.value.trim();
  if (!instruction) return null;
  const { current, manual } = form.missionDraft;
  if (current?.instruction === instruction) {
    const { preset, question } = current;
    return { preset, instruction, question, autoMission: !manual };
  }
  return { preset: "custom", instruction, question: instruction, autoMission: false };
}

function setMissionSource(form, source) {
  clearTimeout(form.missionDraft?.timer);
  form.missionDraft = {
    source,
    manual: Boolean(source?.instruction && !source.autoMission),
    current: source?.instruction && source.question ? source : null,
    ticket: 0,
  };
  form.elements.condition.value = form.missionDraft.current?.instruction || "";
  updateRecommendation(form);
}

function recommendationStatus(form, text = "") {
  const status = form.querySelector("[data-recommend-status]");
  status.textContent = text;
  status.hidden = !text;
}

function updateRecommendation(form) {
  const draft = form.missionDraft;
  clearTimeout(draft.timer);
  const ticket = ++draft.ticket;
  form.querySelector("[data-action=recommend-reset]").hidden = !draft.manual;
  recommendationStatus(form);
  if (draft.manual) return;
  const title = form.elements.title.value.trim();
  if (
    draft.source?.title === title &&
    draft.source.instruction &&
    draft.source.question &&
    draft.source.question !== title
  ) {
    draft.current = draft.source;
    form.elements.condition.value = draft.current.instruction;
    return;
  }
  draft.current = missionFromTitle(title);
  form.elements.condition.value = draft.current?.instruction || "";
  if (!draft.current?.general || title.length < 2) return;
  recommendationStatus(form, "사진 조건 추천 중…");
  draft.timer = setTimeout(async () => {
    let scene;
    try {
      const { recommendScene } = await import("./vision.js?v=1.11.0");
      if (!form.isConnected || draft !== form.missionDraft || ticket !== draft.ticket) return;
      scene = await recommendScene(title);
    } catch {
      /* The locally written condition is still available. */
    }
    if (
      !form.isConnected ||
      draft !== form.missionDraft ||
      ticket !== draft.ticket ||
      title !== form.elements.title.value.trim()
    ) return;
    recommendationStatus(form);
    if (!scene || draft.manual || document.activeElement === form.elements.condition) return;
    draft.current = missionFromTitle(title, scene);
    form.elements.condition.value = draft.current.instruction;
  }, 550);
}

function applyTemplate(form, event) {
  if (form.paintedRange) {
    form.elements.title.value = event.title;
    setMissionSource(form, event);
    return;
  }
  for (const [field, value] of [
    ["start", localTime(event.startsAt)],
    ["end", localTime(getEnd(event))],
  ]) {
    form.elements[field].value = value;
  }
  form.elements.title.value = event.title;
  form.elements.overnight.checked =
    dayKey(getEnd(event)) !== dayKey(event.startsAt);
  setMissionSource(form, event);
  renderEditorTimes(form);
}
function chooseTemplate() {
  const seen = new Set();
  const now = Date.now();
  // Prefer previously used schedules; a series appears once even if it has many future slots.
  const recent = [...events]
    .sort((a, b) => {
      const usedA = a.startsAt <= now;
      const usedB = b.startsAt <= now;
      if (usedA !== usedB) return usedA ? -1 : 1;
      return usedA ? b.startsAt - a.startsAt : a.startsAt - b.startsAt;
    })
    .filter((event) => {
      const signature = JSON.stringify([
        event.title,
        localTime(event.startsAt),
        localTime(getEnd(event)),
        event.preset,
        event.instruction,
        event.question,
      ]);
      if (seen.has(signature)) return false;
      seen.add(signature);
      return true;
    });
  const dialog = app.querySelector("#template-sheet");
  dialog.innerHTML = `<header class="sheet-head"><h2 id="template-title">기존 일정 불러오기</h2>${iconButton("close", "close-template", "닫기")}</header>
    <label class="sheet-search">일정 검색<input id="template-search" type="search" placeholder="일정 이름" autocomplete="off"></label>
    <div class="sheet-rows">${recent.map((event) => scheduleRow(event, "use-template")).join("")}<p id="template-empty" hidden>찾는 일정이 없어요.</p></div>`;
  showDialog(dialog);
}
function duplicateEvent(event) {
  if (!event) return;
  const now = Date.now();
  const baseDay = dayKey(event.startsAt);
  const todayAt = dayAtMinute(today(), minuteOfDay(event.startsAt));
  const start =
    event.startsAt > now
      ? event.startsAt
      : todayAt > now && baseDay !== today()
        ? todayAt
        : dayAtMinute(addDays(today(), 1), minuteOfDay(event.startsAt));
  if (!event.painted) return editForm(null, start, event);
  const group = shapeMembers(event);
  const cells = shiftPaint(cellsFor(group), dayDifference(baseDay, dayKey(start)), 0);
  editForm(null, start, event, { members: [], slots: slotsForPaint(cells, []) });
}
async function saveForm(form) {
  const submit = app.querySelector(".editor-save");
  if (submit.disabled) return;
  const fields = new FormData(form);
  const title = fields.get("title").trim();
  if (form.paintedRange) {
    const mission = formMission(form);
    if (!title || !mission) return toast("일정 이름과 사진 조건을 확인해 주세요.");
    return savePaintedRange(form.paintedRange, { ...mission, title }, form);
  }
  const date = fields.get("date");
  let startsAt = Date.parse(`${date}T${fields.get("start")}`);
  const endDate = fields.has("overnight") && date ? addDays(date, 1) : date;
  let endsAt = Date.parse(`${endDate}T${fields.get("end")}`);
  const mission = formMission(form);
  const previous = eventFor();
  if (
    previous &&
    dayKey(previous.startsAt) === date &&
    localTime(previous.startsAt) === fields.get("start")
  )
    startsAt = previous.startsAt;
  if (
    previous &&
    dayKey(getEnd(previous)) === endDate &&
    localTime(getEnd(previous)) === fields.get("end")
  )
    endsAt = getEnd(previous);
  if (!title || !Number.isFinite(startsAt))
    return toast("일정 이름과 시각을 확인해 주세요.");
  if (!mission) return toast("사진에 보일 장면을 적어 주세요.");
  if (
    !Number.isFinite(endsAt) ||
    endsAt <= startsAt ||
    endsAt - startsAt > 24 * 60 * minute
  )
    return toast("종료는 시작보다 늦게, 24시간 안으로 설정해 주세요.");
  const repeat = readRepeat(form);
  let occurrences;
  if (repeat) {
    try {
      occurrences = recurringDates(
        date,
        repeat.until,
        repeat.kind,
        repeat.weekdays,
        repeat.monthDay,
      ).map((day) => ({
        startsAt: Date.parse(`${day}T${fields.get("start")}`),
        endsAt: Date.parse(
          `${fields.has("overnight") ? addDays(day, 1) : day}T${fields.get("end")}`,
        ),
      }));
    } catch (error) {
      return toast(error.message);
    }
    if (
      occurrences.some(
        (row) =>
          !Number.isFinite(row.startsAt) ||
          !Number.isFinite(row.endsAt) ||
          row.endsAt <= row.startsAt ||
          row.endsAt - row.startsAt > 24 * 60 * minute,
      )
    )
      return toast("반복 일정의 시작과 종료 시각을 확인해 주세요.");
    startsAt = occurrences[0].startsAt;
    endsAt = occurrences[0].endsAt;
  }
  const existingIds = !eventId && mode === "day" ? new Set(events.map((row) => row.id)) : null;
  submit.disabled = true;
  const error = await mutate("save", {
    id: eventId,
    title,
    startsAt,
    endsAt,
    ...mission,
    repeat,
    occurrences,
    following: fields.get("scope") === "future",
  });
  submit.disabled = false;
  if (error) return toast(error);
  refreshEvents();
  if (existingIds) {
    const added = events.find((row) => !existingIds.has(row.id) && row.startsAt === startsAt && row.title === title);
    if (added) dayCardPositions.set(dayKey(startsAt), { id: added.id, index: 0 });
  }
  if (form.isConnected) openCalendar(dayKey(startsAt), true);
  if (repeat) toast(`반복 일정 ${occurrences.length}회를 저장했어요.`);
}

function canTakePhoto(event, now = Date.now()) {
  return event && !event.done && event.startsAt <= now;
}
function clearPhoto() {
  photoJob = undefined;
  busy = "";
  outcome = "";
  if (photoPreview) URL.revokeObjectURL(photoPreview);
  photoPreview = "";
}
function routeGate() {
  const id = activeGate();
  if (!id) return false;
  if (screen !== "mission" || eventId !== id) {
    refreshEvents();
    if (eventFor(id)) openMission(id);
  } else if (!app.querySelector(".mission.active") && !busy) renderMission();
  return true;
}
function openMission(id, fromDay) {
  const event = eventFor(id);
  if (!event) return;
  clearGesture();
  placement = undefined;
  app.classList.remove("is-placing");
  rememberCalendarPosition();
  const entering = eventId !== id || screen !== "mission";
  enterPage("mission");
  painting = undefined;
  app.classList.remove("is-painting");
  if (entering) {
    clearPhoto();
    captureDay = fromDay;
  }
  eventId = id;
  selected = dayKey(event.startsAt);
  renderMission();
  syncWebNavigation();
}
function renderMission() {
  clearTimeout(refreshHandle);
  const event = eventFor();
  if (!event) return openCalendar();
  const locked = activeGate() === event.id;
  const now = Date.now();
  const pending = event.startsAt > now;
  const status =
    busy ||
    outcome ||
    (event.done
      ? photoResultText(event.photoResult)
      : pending
        ? `${localTime(event.startsAt)}부터 촬영할 수 있어요.`
        : !android
          ? betaConnected() ? "첫컷 AI로 판독" : "기기 내 판독"
          : "");
  const tools =
    !locked && !busy
      ? `<div class="mission-tools">${iconButton("copy", "duplicate", "일정 복사")}${event.done ? "" : iconButton("edit", "edit", "일정 수정")}</div>`
      : "";
  const controls = event.done
    ? ""
    : `<div class="mission-actions">
    <button type="button" class="button primary" data-action="photo"${busy || !canTakePhoto(event, now) ? " disabled" : ""}>${icon("shutter")}${outcome ? "다시 찍기" : "한 컷 찍고 시작"}</button></div>`;
  app.dataset.screen = "mission";
  app.innerHTML = `<header class="page-head mission-head">${locked ? "<span></span>" : backButton()}<div class="brand-lockup mission-brand">${brandMark}<strong>첫컷</strong></div>${tools}</header>
    <section class="mission ${presetClass(event.preset)} ${locked ? "active" : ""}${event.done ? " mission-done" : ""}" aria-label="사진 미션">
      <div class="mission-content">
        <div class="mission-inner">
          <div class="mission-time">${icon("clock")}${localTime(event.startsAt)} – ${localTime(getEnd(event))}</div>
          <h1>${esc(event.title)}</h1><p class="instruction">${event.done ? "사진을 확인했어요. 이제 시작해요." : esc(event.instruction)}</p>
          ${event.repeat ? `<p class="mission-repeat">${icon("repeat")}${repeatLabel(event.repeat, dayNames)}</p>` : ""}
        </div>
        <div class="mission-art${photoPreview ? " has-photo" : ""}">${
          photoPreview
            ? `<img class="photo-preview" alt="촬영한 사진" src="${esc(photoPreview)}">`
            : `<span class="mission-emblem">${icon(event.done ? "check" : "shutter")}</span>`
        }</div>
        <p class="status${outcome && !busy ? " error" : ""}" role="status"${status ? "" : " hidden"}>${esc(status)}</p>
      </div>${controls}</section>`;
  const tomorrow = +atDay(addDays(today(), 1));
  const next = Math.min(
    tomorrow,
    locked ? getEnd(event) : pending ? event.startsAt : tomorrow,
  );
  if (!event.done && next > now && next - now < 2_147_000_000) {
    refreshHandle = setTimeout(
      () => {
        if (screen === "mission" && eventId === event.id) renderMission();
      },
      next - now + 80,
    );
  }
}
function showPhotoAchievement({ id, title, url, day }) {
  const dialog = document.createElement("dialog");
  dialog.className = "photo-achievement";
  dialog.setAttribute("aria-labelledby", "achievement-title");
  dialog.innerHTML = `<div class="achievement-ticket">
    <div class="achievement-print"><img src="${esc(url)}" alt="미션을 통과한 사진"></div>
    <span class="achievement-stamp">${icon("check")}</span>
    <div class="achievement-sparks" aria-hidden="true">${icon("spark")}${icon("spark")}${icon("spark")}</div>
    <h2 id="achievement-title">시작했어요!</h2><p dir="auto">${esc(title)}</p>
    <button type="button" class="button text">${day ? "카드로 돌아가기" : "닫기"}</button>
  </div>`;
  const close = () => dialog.close();
  const timer = setTimeout(close, 2360);
  dialog.querySelector("button").addEventListener("click", close);
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    URL.revokeObjectURL(url);
    dialog.remove();
    if (day && screen === "mission" && eventId === id) openCalendar(day, true);
  }, { once: true });
  document.body.append(dialog);
  showDialog(dialog);
}
async function readPhoto(blob, id, jpeg) {
  if (screen !== "mission" || id !== eventId || !canTakePhoto(eventFor())) return;
  const startedAt = performance.now();
  const { question, preset, title } = eventFor();
  let achievement;
  clearPhoto();
  const job = {};
  photoJob = job;
  photoPreview = URL.createObjectURL(blob);
  busy = "사진 확인 중…";
  renderMission();
  try {
    let verified;
    let feedback;
    let cloudUsage;
    let usingFallback = false;
    if (betaConnected() && (jpeg || !android)) {
      const result = android
        ? await openAiRequest("verifyOpenAi", id, jpeg)
        : await verifyWebBeta(blob, preset, question);
      if (!result.error) {
        verified = result.decision === "pass";
        feedback = photoFeedback[result.decision];
        cloudUsage = result.usage || { model: "첫컷 AI" };
      } else {
        usingFallback = android && [
          "billing_required",
          "rate_limit",
          "beta_limit",
          "unconfigured",
          "network",
        ].includes(result.error);
        if (!usingFallback)
          throw new PhotoProviderError(openAiError(result.error));
      }
    }
    if (verified === undefined) {
      const { verifyPhoto } = await import("./vision.js?v=1.11.0");
      verified = await verifyPhoto(blob, question, preset, (message) => {
        if (photoJob === job) {
          busy = usingFallback ? "기기에서 사진 확인 중…" : message;
          renderMission();
        }
      });
    }
    if (photoJob !== job || eventId !== id || screen !== "mission") return;
    if (verified) {
      const { model, input, output } = cloudUsage || {};
      const photoResult = {
        model: model || "기기 내 판독",
        tokens: cloudUsage
          ? Number.isInteger(input) && Number.isInteger(output) ? input + output : null
          : 0,
        ms: Math.round(performance.now() - startedAt),
      };
      const error = await mutate("complete", android ? id : { id, photoResult });
      if (error) throw new Error(error);
      if (photoJob !== job || eventId !== id || screen !== "mission") return;
      achievement = { id, title, url: photoPreview, day: captureDay };
      photoPreview = "";
      clearPhoto();
      refreshEvents();
      if (usingFallback) toast("기기에서 사진을 확인했어요.");
    } else
      outcome =
        feedback ||
        (preset === "book" ? photoFeedback.one_page : "") ||
        (usingFallback
          ? "기기에서 조건을 확인하지 못했어요. 안내에 맞춰 다시 찍어 주세요."
          : "조건이 사진에 잘 보이게 다시 찍어 주세요.");
  } catch (error) {
    if (photoJob === job)
      outcome =
        error instanceof PhotoProviderError
          ? error.message
          : "연결을 확인하고 다시 시도해 주세요.";
  } finally {
    if (
      photoJob === job ||
      (photoJob === undefined && screen === "mission" && eventId === id)
    ) {
      busy = "";
      photoJob = undefined;
      if (achievement) {
        renderMission();
        showPhotoAchievement(achievement);
      } else if (!routeGate() || (screen === "mission" && eventId === id))
        renderMission();
    }
  }
}
let cameraId;
function takePhoto() {
  const event = eventFor();
  if (busy || !canTakePhoto(event)) return;
  cameraId = event.id;
  if (android) android.takePhoto(event.id);
  else {
    photoInput.value = "";
    photoInput.click();
  }
}
photoInput.addEventListener("change", () => {
  const file = photoInput.files[0];
  if (file) readPhoto(file, cameraId);
});
window.turnReadCamera = () => {
  const raw = android?.takePhotoResult();
  if (!raw) return;
  const { id, jpeg, error } = JSON.parse(raw);
  if (
    !eventFor(id) ||
    eventFor(id).done ||
    (activeGate() && activeGate() !== id)
  )
    return;
  if (id !== eventId || screen !== "mission") openMission(id);
  if (error) return toast(error);
  if (!jpeg) return;
  const bytes = Uint8Array.from(atob(jpeg), (character) =>
    character.charCodeAt(0),
  );
  readPhoto(new Blob([bytes], { type: "image/jpeg" }), id, jpeg);
};
window.turnReadLaunch = () => {
  const launch = android?.takeLaunch?.();
  const { id, camera } = launch ? JSON.parse(launch) : {};
  if (id) refreshEvents();
  if (routeGate()) {
    if (id === eventId && !busy) renderMission();
  } else if (id) openMission(id);
  if (camera && screen === "mission" && eventId === id) takePhoto();
};
window.turnRefreshPermissions = () => {
  if (routeGate()) return;
  const banner = document.querySelector("#permissions");
  if (banner) banner.innerHTML = permissionsBanner();
  if (screen === "mission" && !busy) renderMission();
  if (screen === "settings") settingsPage();
};
const initialHistory = !android && history.state?.firstcutNavigation;
const historySession = initialHistory?.session || (!android && crypto.randomUUID());
let historyDepth = initialHistory?.depth || 0;
let changingHistory = false;

function enterPage(name) {
  if (screen !== name && !restoringPage) {
    const dialog = app.querySelector("#schedule-sheet[open]:not([data-view=menu])");
    const sheet = dialog && { panel: schedulePanel(dialog), previous: dialog.previousPanels };
    pageTrail.push({ screen, selected, eventId, captureDay, sheet, placement, painting });
  }
  screen = name;
}

function navigationDepth() {
  const dialog = document.querySelector("dialog[open]");
  const previousPages = pageTrail.reduce((depth, page) =>
    depth + 1 + (page.sheet ? 1 + page.sheet.previous.length : 0) +
    Number(Boolean(page.placement || page.painting)), 0);
  return previousPages + (dialog ? 1 + (dialog.previousPanels?.length || 0) : 0) +
    Number(Boolean(placement || painting));
}

function syncWebNavigation() {
  if (android || changingHistory || restoringPage) return;
  const depth = navigationDepth();
  if (depth < historyDepth) {
    changingHistory = true;
    history.go(depth - historyDepth);
    return;
  }
  // Keep invitation links out of duplicate browser history entries.
  if (location.hash.startsWith("#ai=") || new URL(location.href).searchParams.has("connect")) return;
  while (historyDepth < depth) {
    const firstcutNavigation = { session: historySession, depth: ++historyDepth };
    history.pushState({ ...history.state, firstcutNavigation }, "");
  }
}

function restorePage(parent) {
  restoringPage = true;
  try {
    if (parent.screen === "settings") settingsPage();
    else if (parent.screen === "mission") openMission(parent.eventId, parent.captureDay);
    else if (parent.screen === "editor") editForm(eventFor(parent.eventId));
    else {
      placement = parent.placement;
      painting = parent.painting;
      openCalendar(parent.selected, true);
    }
    const dialog = parent.sheet && app.querySelector("#schedule-sheet");
    if (dialog) {
      dialog.previousPanels = parent.sheet.previous;
      restoreSchedulePanel(dialog, parent.sheet.panel);
    }
  } finally {
    restoringPage = false;
  }
}

window.turnBack = () => {
  const achievement = document.querySelector(".photo-achievement[open]");
  if (achievement) {
    achievement.close();
    return true;
  }
  if (routeGate()) return true;
  const dialog = app.querySelector("dialog[open]");
  if (dialog) {
    const panel = dialog.previousPanels?.pop();
    if (panel) restoreSchedulePanel(dialog, panel);
    else dialog.close();
  } else if (painting) {
    cancelPainting();
  } else if (placement) {
    cancelPlacement();
  } else if (screen !== "calendar") {
    const parent = pageTrail.pop();
    const day = screen === "mission" ? captureDay || selected : selected;
    clearPhoto();
    if (parent) restorePage(parent);
    else openCalendar(day, true);
  } else return false;
  syncWebNavigation();
  return true;
};
document.addEventListener("cancel", (event) => {
  if (!event.target.matches("dialog[open]")) return;
  event.preventDefault();
  window.turnBack();
}, true);
document.addEventListener("close", syncWebNavigation, true);
if (!android) window.addEventListener("popstate", ({ state }) => {
  const entry = state?.firstcutNavigation;
  const wasChangingHistory = changingHistory;
  const previousDepth = historyDepth;
  historyDepth = entry?.session === historySession ? entry.depth : 0;
  changingHistory = true;
  if (!wasChangingHistory && historyDepth < previousDepth) {
    let depth = navigationDepth();
    while (depth > historyDepth && window.turnBack()) {
      const next = navigationDepth();
      if (next >= depth) break;
      depth = next;
    }
  }
  changingHistory = false;
  syncWebNavigation();
});
if (android)
  setInterval(() => {
    if (!document.hidden) routeGate();
  }, 1000);

async function previewCalendar(data) {
  try {
    const { parseCalendar } = await import("./calendar-import.js");
    importRows = parseCalendar(data).filter(
      (row) =>
        !events.some(
          (event) =>
            event.startsAt === row.startsAt && event.title === row.title,
        ),
    );
    if (routeGate()) return;
    if (!importRows.length) return toast("가져올 새 일정이 없어요.");
    showPage(
      "일정 가져오기",
      `<form id="import-form" class="card form import-form">
      <fieldset><legend>가져올 일정 · 앞으로 12주</legend>
      ${importRows
        .map(
          (
            row,
            index,
          ) => `<label class="import-row"><input type="checkbox" name="row" value="${index}"><span><strong>${esc(row.title)}</strong>
      <small>${dayLabel(dayKey(row.startsAt))} ${localTime(row.startsAt)}–${localTime(row.endsAt)}</small></span></label>`,
        )
        .join("")}
      </fieldset><button class="button primary" type="submit">선택한 일정 추가</button>
      </form>`,
      "import",
    );
  } catch {
    toast(".ics 캘린더 파일을 확인해 주세요.");
  }
}
async function saveImport(form) {
  const submit = form.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  const fields = new FormData(form);
  const rows = fields
    .getAll("row")
    .map((index) => importRows[Number(index)])
    .filter(Boolean);
  if (!rows.length) return toast("가져올 일정을 선택해 주세요.");
  let count = 0;
  let error = "";
  submit.disabled = true;
  for (const row of rows) {
    const { preset, instruction, question } = missionFromTitle(row.title);
    error = await mutate("save", {
      ...row,
      id: "",
      preset,
      instruction,
      question,
      autoMission: true,
    });
    if (error) break;
    count++;
  }
  submit.disabled = false;
  refreshEvents();
  if (count && form.isConnected) openCalendar(dayKey(rows[0].startsAt));
  if (error) return toast(count ? `${count}개 추가했어요. ${error}` : error);
  toast(`${count}개 일정을 추가했어요.`);
}
window.turnReadCalendar = () => {
  const raw = android?.takeCalendarResult?.();
  if (!raw) return;
  const { data, error } = JSON.parse(raw);
  if (error) toast(error);
  else previewCalendar(data);
};
calendarInput.addEventListener("change", async () => {
  const [file] = calendarInput.files;
  if (!file) return;
  if (file.size > 2_000_000)
    return toast("2 MB 이하의 캘린더 파일을 선택해 주세요.");
  try {
    await previewCalendar(await file.text());
  } catch {
    toast("캘린더 파일을 읽을 수 없어요.");
  }
});

const holdDelay = 420;
const motionThreshold = 8;
let gesture;
let suppressedPressUntil = 0;

function pressTarget(target) {
  return target.closest('[data-action="open"], [data-action="overlap"]') ||
    target.closest("[data-block]")?.querySelector(".block-open");
}

function pressedEventId(target, x) {
  const block = target.closest("[data-block]");
  if (!block) return target.dataset.id;
  const ids = JSON.parse(block.dataset.members);
  const rect = block.getBoundingClientRect();
  const index = clamp(Math.floor((x - rect.left) * ids.length / rect.width), 0, ids.length - 1);
  return ids[index];
}

function openPressActions(target, x) {
  if (target.dataset.action === "overlap") overlapSheet(target.dataset.id, target.dataset.day);
  else showScheduleActions(pressedEventId(target, x));
}

function beginPlacement(kind, id) {
  const row = eventFor(id);
  if (!row || (kind === "move" && !movable(row))) return;
  placement = { kind, id };
  if (mode === "month") mode = "day";
  selected = dayKey(row.startsAt);
  renderCalendar(true);
}

function cancelPlacement() {
  placement = undefined;
  renderCalendar(true);
}

async function savePlacement(kind, id, startsAt) {
  if (layoutPending || routeGate()) return;
  if (kind === "move" && startsAt === eventFor(id)?.startsAt) return cancelPlacement();
  layoutPending = true;
  const source = eventFor(id);
  let board;
  if (source?.painted) {
    const members = shapeMembers(source);
    if (kind === "move" && members.some((row) => row.done)) {
      layoutPending = false;
      return toast("완료한 미션이 있는 일정이에요.");
    }
    const cells = shiftPaint(cellsFor(members), dayDifference(dayKey(source.startsAt), dayKey(startsAt)),
      Math.floor((minuteOfDay(startsAt) - minuteOfDay(source.startsAt)) / 15));
    board = { members: kind === "copy" ? [] : members, slots: slotsForPaint(cells, kind === "copy" ? [] : members) };
  }
  const error = await mutate("save", board ? paintPayload(board, kind === "copy" ? source : undefined) : { placement: kind, id, startsAt });
  layoutPending = false;
  if (error) return toast(error);
  placement = undefined;
  refreshEvents();
  if (screen === "calendar") {
    selected = dayKey(startsAt);
    renderCalendar(true);
  }
  toast(kind === "copy" ? "일정을 복사했어요." : "일정을 옮겼어요.");
}

function slotFromPoint(column, clientY) {
  const position = (clientY - column.getBoundingClientRect().top) / hourHeight;
  return dayAtMinute(column.dataset.column, Math.max(0, Math.min(1425, Math.floor(position * 4) * 15)));
}

function clearGesture() {
  if (!gesture) return;
  const state = gesture;
  gesture = undefined;
  clearTimeout(state.timer);
  cancelAnimationFrame(state.frame);
  state.ghost?.remove();
  state.target.classList.remove("held-event");
  state.block?.classList.remove("drag-source");
  const readout = app.querySelector(".drag-readout");
  if (readout) readout.hidden = true;
}

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const snapMinute = (original, delta) => Math.abs(delta) < 7.5 ? original : Math.round((original + delta) / 15) * 15;

function columnAt(columns, x) {
  const index = columns.findIndex((column) => x < column.getBoundingClientRect().right);
  return index < 0 ? columns.length - 1 : index;
}

function resizeBox(state, delta) {
  const { edge, columns, original, members } = state;
  const horizon = columns.length - 1;
  const shift = columnAt(columns, state.x) - columnAt(columns, state.originX);
  const width = original.right - original.left;
  const duration = original.bottom - original.top;
  let { left, right, top, bottom } = original;
  if (edge === "move") {
    left = clamp(left + shift, 0, horizon - width);
    right = left + width;
    top = clamp(snapMinute(top, delta), 0, 1440 - duration);
    bottom = top + duration;
  } else {
    if (edge.includes("w")) left = clamp(left + shift, 0, right);
    if (edge.includes("e")) right = clamp(right + shift, left, horizon);
    if (edge.includes("n") && Math.abs(delta) >= 7.5) top = clamp(snapMinute(top, delta), 0, bottom - 15);
    if (edge.includes("s") && Math.abs(delta) >= 7.5) bottom = clamp(snapMinute(bottom, delta), top + 15, 1440);
  }
  const slots = columns.slice(left, right + 1).map((column, index) => {
    const day = column.dataset.column;
    const id = edge === "move" ? members[index].id : members.find((row) => dayKey(row.startsAt) === day)?.id;
    return { id: id || "", startsAt: dayAtMinute(day, top), endsAt: dayAtMinute(day, bottom) };
  });
  return { slots, column: columns[left] };
}

function resizeOvernight(state, delta) {
  const { row, column, columns, edge } = state;
  let { startsAt } = row;
  let endsAt = getEnd(row);
  let destination = column;
  const shift = Math.round(delta / 15) * quarter;
  if (edge === "move") {
    destination = columns[columnAt(columns, state.x)];
    const duration = endsAt - startsAt;
    startsAt = dayAtMinute(destination.dataset.column, clamp(snapMinute(minuteOfDay(startsAt), delta), 0, 1425));
    endsAt = startsAt + duration;
  } else if (shift && edge === "n") {
    const startDay = dayKey(startsAt);
    startsAt = dayAtMinute(startDay, clamp(snapMinute(minuteOfDay(startsAt), delta), 0, 1425));
    startsAt = Math.max(endsAt - 24 * 60 * minute, Math.min(endsAt - quarter, startsAt));
  } else if (shift && edge === "s") {
    const midnight = +atDay(addDays(column.dataset.column, 1));
    const latest = Math.min(midnight, startsAt + 24 * 60 * minute);
    endsAt = clamp(Math.round(endsAt / quarter) * quarter + shift, startsAt + quarter, latest);
  }
  return { slots: [{ id: row.id, startsAt, endsAt }], column: destination };
}

function previewDrag(state) {
  const delta = (state.y - state.originY + state.scroll.scrollTop - state.scrollTop) * 60 / hourHeight;
  const { slots, column } = state.original ? resizeBox(state, delta) : resizeOvernight(state, delta);
  state.slots = slots;
  const { startsAt, endsAt } = slots[0];
  const day = column.dataset.column;
  const dayStart = +atDay(day);
  const dayEnd = +atDay(addDays(day, 1));
  if (!state.ghost) {
    state.ghost = document.createElement("div");
    state.ghost.className = `placement-ghost ${presetClass(state.row.preset)}`;
    state.ghost.textContent = state.row.title;
    state.ghost.setAttribute("aria-hidden", "true");
    state.block.classList.add("drag-source");
  }
  const visibleStart = Math.max(dayStart, startsAt);
  const visibleEnd = Math.min(dayEnd, endsAt);
  state.ghost.hidden = visibleEnd <= visibleStart;
  if (!state.ghost.hidden) {
    const { top, height } = blockDimensions(visibleStart, visibleEnd, dayEnd);
    state.ghost.style.top = `${top}px`;
    state.ghost.style.height = `${height}px`;
    state.ghost.style.setProperty("--span", slots.length);
    if (state.ghost.parentElement !== column) column.append(state.ghost);
  }
  const readout = app.querySelector(".drag-readout");
  const firstDay = dayKey(startsAt);
  const lastDay = dayKey(slots.at(-1).startsAt);
  const dateText = slots.length > 1 ? `${monthDay(firstDay)}–${monthDay(lastDay)}` : `${monthDay(firstDay)} ${dayNames[weekday(firstDay)]}`;
  const isMidnight = endsAt === +atDay(addDays(firstDay, 1));
  const endLabel = isMidnight ? "24:00" : `${dayKey(endsAt) !== firstDay ? "다음 날 " : ""}${localTime(endsAt)}`;
  readout.textContent = `${dateText} · ${localTime(startsAt)}–${endLabel}`;
  readout.hidden = false;
}

async function saveShape(state) {
  const { slots, members, edge } = state;
  if (layoutPending || routeGate() || !slots?.length) return;
  if (slots.length === members.length && slots.every((slot, i) =>
    slot.startsAt === members[i].startsAt && slot.endsAt === getEnd(members[i]),
  )) return;
  layoutPending = true;
  const error = await mutate("save", {
    placement: "shape", slots,
    members: members.map((row) => ({ id: row.id, startsAt: row.startsAt, endsAt: getEnd(row) })),
  });
  layoutPending = false;
  if (error) return toast(error);
  refreshEvents();
  if (screen === "calendar") {
    selected = dayKey(slots[0].startsAt);
    renderCalendar(true);
  }
  toast(edge === "move" ? "일정을 옮겼어요." : "일정 범위를 바꿨어요.");
}

function autoScrollDrag(state) {
  const rect = state.scroll.getBoundingClientRect();
  const edge = Math.min(30, rect.height / 4);
  const above = Math.min(0, state.y - rect.top - edge);
  const below = Math.max(0, state.y - rect.bottom + edge);
  const speed = Math.max(-10, Math.min(10, (above + below) / 4));
  const previous = state.scroll.scrollTop;
  state.scroll.scrollTop += speed;
  if (state.scroll.scrollTop !== previous) previewDrag(state);
  state.frame = requestAnimationFrame(() => autoScrollDrag(state));
}

function rangeToolbar() {
  const span = mode === "month" ? 30 : timelineSpan;
  return `<div class="range-toolbar">
    <button type="button" class="range-control" data-action="cycle-span" aria-label="날짜 범위 바꾸기" ${painting ? "disabled" : ""}>${spanLabels[span]} ${icon("next")}</button>
    ${mode === "month" ? "" : `<button type="button" class="range-control" data-action="cycle-clock" aria-label="시간 눈금 바꾸기">${timeScales[timeScale].minutes}분</button>
    <button type="button" class="range-draw" data-action="paint-start" ${painting ? "hidden" : ""}>${icon("paint")} 범위 그리기</button>`}
  </div>`;
}

function changeRange(direction, wrap = false) {
  const index = dateSpans.indexOf(mode === "month" ? 30 : timelineSpan);
  const next = wrap ? (index + direction + dateSpans.length) % dateSpans.length :
    clamp(index + direction, 0, dateSpans.length - 1);
  if (index === next || painting) return;
  const span = dateSpans[next];
  mode = span === 30 ? "month" : "week";
  if (span !== 30) timelineSpan = span;
  renderCalendar(true);
}

function changeTimeScale(direction, center, wrap = false) {
  const next = wrap ? (timeScale + direction + timeScales.length) % timeScales.length :
    clamp(timeScale + direction, 0, timeScales.length - 1);
  if (next === timeScale || mode === "month") return;
  const scroll = app.querySelector(".time-scroll");
  if (!scroll) return;
  const local = center == null ? scroll.clientHeight / 2 : center - scroll.getBoundingClientRect().top;
  const hour = (scroll.scrollTop + local) / hourHeight;
  timeScale = next;
  hourHeight = timeScales[next].height;
  renderCalendar(true);
  app.querySelector(".time-scroll").scrollTop = hour * hourHeight - local;
}

const cellId = (day, part) => `${day}:${pad(part)}`;
const cellDay = (cell) => cell.slice(0, 10);
const cellPart = (cell) => Number(cell.slice(11));
const dayDifference = (from, to) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (24 * 60 * minute);

function scheduleSlot(row) {
  return { id: row.id, startsAt: row.startsAt, endsAt: getEnd(row) };
}

function shapeMembers(row) {
  return row.shapeId
    ? events.filter((event) => event.shapeId === row.shapeId).sort((a, b) => a.startsAt - b.startsAt)
    : [row];
}

function cellsFor(rows) {
  const cells = new Set();
  for (const row of rows) {
    const endsAt = getEnd(row);
    for (let day = dayKey(row.startsAt); +atDay(day) < endsAt; day = addDays(day, 1)) {
      const dayEnd = +atDay(addDays(day, 1));
      const start = row.startsAt <= +atDay(day) ? 0 : Math.floor(minuteOfDay(row.startsAt) / 15);
      const end = endsAt >= dayEnd ? 96 : Math.ceil(minuteOfDay(endsAt) / 15);
      for (let part = start; part < end; part++) cells.add(cellId(day, part));
    }
  }
  return cells;
}

function paintedRuns(cells) {
  const runs = [];
  for (const cell of [...cells].sort()) {
    const day = cellDay(cell);
    const part = cellPart(cell);
    const last = runs.at(-1);
    if (last?.day === day && last.end === part) last.end++;
    else runs.push({ day, start: part, end: part + 1 });
  }
  return runs;
}

function slotsForPaint(cells, members) {
  const used = new Set();
  return paintedRuns(cells).map(({ day, start, end }) => {
    const startsAt = dayAtMinute(day, start * 15);
    const endsAt = dayAtMinute(day, end * 15);
    const existing = members.find((row) => !used.has(row.id) && row.startsAt === startsAt) ||
      members.find((row) => !used.has(row.id) && row.startsAt < endsAt && getEnd(row) > startsAt);
    if (existing) used.add(existing.id);
    return { id: existing?.id || "", startsAt, endsAt };
  });
}

function rangeLabel(slots) {
  const first = slots[0];
  const last = slots.at(-1);
  if (first === last) {
    const day = dayKey(first.startsAt);
    return `${monthDay(day)} · ${localTime(first.startsAt)}–${first.endsAt === +atDay(addDays(day, 1)) ? "24:00" : localTime(first.endsAt)}`;
  }
  const days = new Set(slots.map(({ startsAt }) => dayKey(startsAt)));
  const dayRange = days.size === 1 ? monthDay(dayKey(first.startsAt)) :
    `${monthDay(dayKey(first.startsAt))}–${monthDay(dayKey(last.startsAt))}`;
  return `${dayRange} · ${slots.length}개 시간 구간`;
}

function shiftPaint(cells, days, parts) {
  const positions = [...cells].map(cellPart);
  const shift = clamp(parts, -Math.min(...positions), 95 - Math.max(...positions));
  return new Set([...cells].map((cell) => cellId(addDays(cellDay(cell), days), cellPart(cell) + shift)));
}

function paintPayload({ members, slots }, mission) {
  return { placement: "paint", members: members.map(scheduleSlot), slots, mission };
}

function currentPaintRange() {
  return { members: painting.members, slots: slotsForPaint(painting.cells, painting.members) };
}

function paintBar() {
  const { members, tool } = painting;
  const tools = [["fill", "채우기"], ["erase", "지우기"], ["move", "이동"]];
  return `<div class="calendar-action paint-action">
    <div class="paint-tools" role="group" aria-label="일정 범위 편집">
      ${tools.map(([id, label]) => `<button type="button" data-action="paint-tool" data-id="${id}" aria-pressed="${tool === id}">${label}</button>`).join("")}
      ${members.length ? iconButton("trash", "remove", "칠한 일정 삭제", "paint-delete", members[0].id) : ""}
    </div>
    <div class="paint-footer"><div class="paint-summary" aria-live="polite"></div>
      ${button("취소", "paint-cancel", "text")}${button(members.length ? "범위 저장" : "내용 입력", "paint-confirm", "primary")}
    </div>
  </div>`;
}

function renderPaint() {
  const runs = paintedRuns(painting.cells);
  for (const column of app.querySelectorAll("[data-column]")) {
    column.querySelector(".paint-layer").innerHTML = runs
      .filter(({ day }) => day === column.dataset.column)
      .map(({ start, end }) => `<i style="--paint-top:${start * hourHeight / 4}px;--paint-height:${(end - start) * hourHeight / 4}px"></i>`).join("");
  }
  const summary = app.querySelector(".paint-summary");
  if (!summary) return;
  const first = runs[0];
  const last = runs.at(-1);
  summary.textContent = !first ? "시간 칸을 드래그하세요" : runs.length === 1
    ? rangeLabel([{ startsAt: dayAtMinute(first.day, first.start * 15), endsAt: dayAtMinute(first.day, first.end * 15) }])
    : `${monthDay(first.day)}${first.day === last.day ? "" : `–${monthDay(last.day)}`} · ${runs.length}개 시간 구간`;
  app.querySelector('[data-action="paint-confirm"]').disabled = !runs.length;
}

function setPaintTool(tool) {
  painting.tool = tool;
  for (const control of app.querySelectorAll('[data-action="paint-tool"]'))
    control.setAttribute("aria-pressed", String(control.dataset.id === tool));
}

function startPainting(row, cell) {
  if (painting || placement || layoutPending || routeGate()) return false;
  const members = row ? shapeMembers(row) : [];
  if (members.some((item) => item.done)) {
    toast("완료한 미션이 있는 일정이에요.");
    return false;
  }
  const range = cellsFor(members);
  if (cell) range.add(cell);
  painting = { members, cells: range, tool: "fill" };
  if (mode !== "week") {
    mode = "week";
    timelineSpan = 7;
  }
  renderCalendar(true);
  return true;
}

function cancelPainting() {
  painting = undefined;
  renderCalendar(true);
}

function movePaintPeriod(amount) {
  selected = addDays(selected, amount * timelineSpan);
  renderCalendar(true);
}

async function savePaintedRange(range, mission, form) {
  if (layoutPending || routeGate()) return;
  layoutPending = true;
  const draft = painting;
  const submit = form ? app.querySelector(".editor-save") : app.querySelector('[data-action="paint-confirm"]');
  if (submit) submit.disabled = true;
  const error = await mutate("save", paintPayload(range, mission));
  layoutPending = false;
  if (submit) submit.disabled = false;
  if (error) return toast(error);
  refreshEvents();
  if (form ? form.isConnected : painting === draft && screen === "calendar")
    openCalendar(dayKey(range.slots[0].startsAt), true);
  toast(mission ? "일정을 저장했어요." : "일정 범위를 바꿨어요.");
}

function cellAtPoint(x, y) {
  const columns = [...app.querySelectorAll("[data-column]")];
  if (!columns.length || x < columns[0].getBoundingClientRect().left ||
      x >= columns.at(-1).getBoundingClientRect().right) return "";
  const column = columns[columnAt(columns, x)];
  const top = column.getBoundingClientRect().top;
  const part = clamp(Math.floor((y - top) / (hourHeight / 4)), 0, 95);
  return cellId(column.dataset.column, part);
}

function strokeBetween(from, to, tool) {
  const day = cellDay(from);
  const part = cellPart(from);
  const across = dayDifference(day, cellDay(to));
  const down = cellPart(to) - part;
  const steps = Math.max(1, Math.abs(across), Math.abs(down));
  for (let i = 0; i <= steps; i++) {
    const cell = cellId(addDays(day, Math.round(i * across / steps)), part + Math.round(i * down / steps));
    if (tool === "erase") painting.cells.delete(cell);
    else painting.cells.add(cell);
  }
}

let gridPointer;
let pinch;
let paintedTap;
function openPaintedSchedule(id) {
  const row = eventFor(id);
  if (!row) return;
  const prior = paintedTap;
  clearTimeout(prior?.timer);
  if (prior?.shapeId === row.shapeId) {
    paintedTap = undefined;
    if (!startPainting(row)) openSchedule(id);
    return;
  }
  const target = app.querySelector(`[data-block="${CSS.escape(id)}"]`);
  paintedTap = { shapeId: row.shapeId, timer: setTimeout(() => {
    paintedTap = undefined;
    if (target?.isConnected && !painting && !routeGate()) openSchedule(id);
  }, 260) };
}

function startStroke(state, cell) {
  state.kind = "stroke";
  state.last = cell;
  state.baseline ||= new Set(painting.cells);
  if (painting.tool !== "move") strokeBetween(cell, cell, painting.tool);
  app.setPointerCapture(state.pointer);
  renderPaint();
  state.frame = requestAnimationFrame(() => scrollPaintStroke(state));
}

function updateStroke(state, x, y) {
  const cell = cellAtPoint(x, y);
  if (!cell || cell === state.last) return;
  if (painting.tool === "move") {
    painting.cells = shiftPaint(state.baseline, dayDifference(cellDay(state.cell), cellDay(cell)),
      cellPart(cell) - cellPart(state.cell));
  } else strokeBetween(state.last, cell, painting.tool);
  state.last = cell;
  renderPaint();
}

function scrollPaintStroke(state) {
  if (gridPointer !== state || !painting) return;
  const area = app.querySelector(".time-scroll");
  if (!area) return;
  const { top, bottom } = area.getBoundingClientRect();
  const speed = clamp((Math.min(0, state.y - top - 32) + Math.max(0, state.y - bottom + 32)) / 3, -13, 13);
  if (speed) {
    const offset = area.scrollTop;
    area.scrollTop += speed;
    if (offset !== area.scrollTop) updateStroke(state, state.x, state.y);
  }
  state.frame = requestAnimationFrame(() => scrollPaintStroke(state));
}

function stopGridPointer() {
  const state = gridPointer;
  if (!state) return;
  clearTimeout(state.timer);
  cancelAnimationFrame(state.frame);
  gridPointer = undefined;
}

app.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0 || placement || layoutPending || screen !== "calendar" ||
      !event.target.closest(".timeline.week, .month-scroll") ||
      event.target.closest(".range-toolbar") || app.querySelector("dialog[open]")) return;
  if (!painting && event.target.closest(".block:not(.painted-block), .overlap-block")) return;
  const cell = cellAtPoint(event.clientX, event.clientY);
  const block = event.target.closest(".painted-block");
  const row = block && eventFor(block.dataset.block);
  const state = { pointer: event.pointerId, x: event.clientX, y: event.clientY, cell,
    startX: event.clientX, startY: event.clientY, row, kind: "pending" };
  gridPointer = state;
  if (!cell) return;
  if (painting) {
    if (painting.tool !== "move" || painting.cells.has(cell)) startStroke(state, cell);
    return;
  }
  state.timer = setTimeout(() => {
    if (gridPointer !== state || pinch || routeGate()) return;
    if (row) {
      state.kind = "held";
      block.querySelector(".block-open").classList.add("held-event");
    } else if (startPainting(undefined, cell)) startStroke(state, cell);
  }, holdDelay);
});

app.addEventListener("pointermove", (event) => {
  const state = gridPointer;
  if (!state || state.pointer !== event.pointerId || pinch) return;
  state.x = event.clientX;
  state.y = event.clientY;
  const dx = state.x - state.startX;
  const dy = state.y - state.startY;
  if (state.kind === "stroke") return updateStroke(state, state.x, state.y);
  if (Math.hypot(dx, dy) < motionThreshold) return;
  clearTimeout(state.timer);
  if (state.kind === "held" && startPainting(state.row)) {
    setPaintTool("move");
    startStroke(state, state.cell);
    updateStroke(state, state.x, state.y);
  } else if (state.kind === "pending" && !painting && Math.abs(dx) > Math.abs(dy) * 1.4) {
    state.kind = "swipe";
    app.setPointerCapture(state.pointer);
  } else if (state.kind === "pending") stopGridPointer();
});

function finishGridPointer(event) {
  const state = gridPointer;
  if (!state || state.pointer !== event.pointerId) return;
  stopGridPointer();
  if (event.type !== "pointerup" || pinch) return;
  const dx = state.x - state.startX;
  if (state.kind === "swipe" || state.kind === "stroke" || state.kind === "held")
    suppressedPressUntil = performance.now() + 450;
  if (state.kind === "swipe" && Math.abs(dx) >= 48) movePeriod(dx < 0 ? 1 : -1);
  if (state.kind === "held") {
    if (state.row) showScheduleActions(state.row.id);
    app.querySelector(".held-event")?.classList.remove("held-event");
  }
}
app.addEventListener("pointerup", finishGridPointer);
app.addEventListener("pointercancel", finishGridPointer);
app.addEventListener("lostpointercapture", (event) => {
  if (event.target === app && gridPointer?.pointer === event.pointerId) stopGridPointer();
});

function pinchAxes(touches) {
  const [first, second] = touches;
  return {
    x: Math.abs(first.clientX - second.clientX),
    y: Math.abs(first.clientY - second.clientY),
    center: (first.clientY + second.clientY) / 2,
  };
}

app.addEventListener("touchstart", (event) => {
  if (event.touches.length !== 2 || placement || screen !== "calendar" ||
      !event.target.closest(".timeline.week, .month-scroll")) return;
  if (painting && gridPointer?.baseline) {
    painting.cells = gridPointer.baseline;
    renderPaint();
  }
  stopGridPointer();
  clearGesture();
  pinch = { start: pinchAxes(event.touches), current: pinchAxes(event.touches) };
  if (event.cancelable) event.preventDefault();
}, { passive: false });

app.addEventListener("touchmove", (event) => {
  if ((pinch || gridPointer?.kind === "held" || gridPointer?.kind === "stroke") && event.cancelable)
    event.preventDefault();
  if (pinch && event.touches.length === 2) pinch.current = pinchAxes(event.touches);
}, { passive: false });

function finishPinch(event) {
  if (!pinch || event.touches.length >= 2) return;
  const { start, current } = pinch;
  pinch = undefined;
  if (event.type === "touchcancel") return;
  suppressedPressUntil = performance.now() + 450;
  const horizontal = current.x - start.x;
  const vertical = current.y - start.y;
  if (Math.max(Math.abs(horizontal), Math.abs(vertical)) < 32) return;
  if (Math.abs(vertical) > Math.abs(horizontal) * 1.25 && mode !== "month")
    changeTimeScale(vertical > 0 ? 1 : -1, current.center);
  else changeRange(horizontal + vertical > 0 ? -1 : 1);
}
app.addEventListener("touchend", finishPinch);
app.addEventListener("touchcancel", finishPinch);

app.addEventListener("pointerdown", (event) => {
  if (event.button === 0 && event.isPrimary) suppressedPressUntil = 0;
  if (gesture || painting || placement || layoutPending || screen !== "calendar" || event.button !== 0 || !event.isPrimary) return;
  const target = pressTarget(event.target);
  if (!target) return;
  const block = target.closest("[data-block]");
  if (block?.dataset.painted) return;
  const column = block?.closest("[data-column]");
  const handle = event.target.closest("[data-drag]");
  const members = block ? JSON.parse(block.dataset.members).map((id) => eventFor(id)).filter(Boolean) : [];
  const row = members[0];
  const edge = handle?.dataset.drag || "move";
  const canDrag = Boolean(column && row && members.every(movable) && (edge !== "move" || column.dataset.column === dayKey(row.startsAt)));
  const scroll = column?.closest(".time-scroll");
  const columns = canDrag ? [...app.querySelectorAll("[data-column]")] : [];
  const dayEnd = row && +atDay(addDays(dayKey(row.startsAt), 1));
  const left = columns.indexOf(column);
  const original = canDrag && getEnd(row) <= dayEnd ? {
    left, right: left + members.length - 1,
    top: minuteOfDay(row.startsAt), bottom: getEnd(row) === dayEnd ? 1440 : minuteOfDay(getEnd(row)),
  } : null;
  const state = {
    target, block, column, scroll, row, members, canDrag, edge, original, columns,
    scrollTop: scroll?.scrollTop,
    pointer: event.pointerId, originX: event.clientX, originY: event.clientY,
    immediate: canDrag && (Boolean(handle) || event.pointerType === "mouse"),
  };
  gesture = state;
  if (handle && canDrag) handle.setPointerCapture(event.pointerId);
  state.timer = setTimeout(() => {
    if (gesture !== state) return;
    if (!target.isConnected) return clearGesture();
    state.held = true;
    target.classList.add("held-event");
  }, holdDelay);
});

// Cancel native panning only for a finger that has already held still on a tile.
app.addEventListener("touchmove", (event) => {
  if (gesture?.canDrag && (gesture.held || gesture.moving) && event.touches.length === 1 && event.cancelable)
    event.preventDefault();
}, { passive: false });

app.addEventListener("pointermove", (event) => {
  const state = gesture;
  if (!state || state.pointer !== event.pointerId) return;
  const dx = Math.abs(event.clientX - state.originX);
  const dy = Math.abs(event.clientY - state.originY);
  const distance = Math.hypot(dx, dy);
  if (!state.moving) {
    if (distance < motionThreshold) return;
    const acrossDays = state.columns.length > 1 && state.edge === "move" && dx > dy * 1.5;
    if (!state.held && !state.immediate && !acrossDays) return clearGesture();
    if (!state.canDrag) return;
    clearTimeout(state.timer);
    clearTimeout(noticeTimer);
    notice.hidden = true;
    state.moving = true;
    state.target.setPointerCapture(event.pointerId);
    state.frame = requestAnimationFrame(() => autoScrollDrag(state));
  }
  state.x = event.clientX;
  state.y = event.clientY;
  previewDrag(state);
});

function endGesture(event) {
  const state = gesture;
  if (!state || state.pointer !== event.pointerId) return;
  clearGesture();
  if (event.type !== "pointerup" || (!state.held && !state.moving)) return;
  suppressedPressUntil = performance.now() + 450;
  if (routeGate() || !state.target.isConnected) return;
  if (!state.moving) return openPressActions(state.target, event.clientX);
  const bounds = state.scroll.getBoundingClientRect();
  if (event.clientY < bounds.top - 22 || event.clientY > bounds.bottom + 22) return;
  saveShape(state);
}
app.addEventListener("pointerup", endGesture);
app.addEventListener("pointercancel", endGesture);
app.addEventListener("lostpointercapture", (event) => {
  if (gesture?.pointer === event.pointerId && event.target === gesture.target) endGesture(event);
});
app.addEventListener("contextmenu", (event) => {
  const target = pressTarget(event.target);
  if (!target || screen !== "calendar" || placement) return;
  event.preventDefault();
  if (!gesture && performance.now() >= suppressedPressUntil && !routeGate()) openPressActions(target, event.clientX);
});

app.addEventListener("click", async (event) => {
  if (performance.now() < suppressedPressUntil && event.detail && (
    pressTarget(event.target) || event.target.closest("[data-column], .time-days, .month-grid") || event.target.matches("dialog[open]")
  )) return;
  if (event.target.matches("dialog[open]")) {
    const { left, right, top, bottom } = event.target.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) event.target.close();
    return;
  }
  const column = event.target.closest("[data-column]");
  if (placement && column && screen === "calendar")
    return savePlacement(placement.kind, placement.id, slotFromPoint(column, event.clientY));
  const target = event.target.closest("button[data-action]");
  if (!target) {
    const block = event.target.closest("[data-block]");
    if (block && screen === "calendar" && !routeGate()) return openSchedule(pressedEventId(block.querySelector(".block-open"), event.clientX));
    if (
      !column ||
      event.target.closest("[data-block]") ||
      screen !== "calendar"
    )
      return;
    if (painting) return;
    if (!routeGate() && mode === "week") {
      const cell = cellAtPoint(event.clientX, event.clientY);
      if (cell) startPainting(undefined, cell);
    } else if (!routeGate()) editForm(null, slotFromPoint(column, event.clientY));
    return;
  }
  const { action, id } = target.dataset;
  if (routeGate() && action !== "photo") return;
  if (action === "previous" || action === "next")
    movePeriod(action === "previous" ? -1 : 1);
  if (action === "calendar-menu") showCalendarMenu();
  if (action === "calendar-mode") switchCalendarMode(id);
  if (action === "cycle-span" && !painting) changeRange(1, true);
  if (action === "cycle-clock") changeTimeScale(1, undefined, true);
  if (action === "paint-start") startPainting();
  if (action === "paint-edit") startPainting(eventFor(id));
  if (action === "paint-cancel") cancelPainting();
  if (action === "paint-tool" && painting) setPaintTool(id);
  if (action === "paint-confirm" && painting?.cells.size) {
    const range = currentPaintRange();
    if (range.members.length) await savePaintedRange(range);
    else editForm(null, null, null, range);
  }
  if (action === "dismiss-reminder") {
    webReminder = undefined;
    updateCalendarTiming();
  }
  if (action === "reminder-photo" && canTakePhoto(eventFor(id))) {
    webReminder = undefined;
    openMission(id, mode === "day" ? dayKey(eventFor(id).startsAt) : undefined);
    takePhoto();
  }
  if (action === "select-day") {
    selected = id;
    renderCalendar(mode === "week");
  }
  if (action === "today") openCalendar(today());
  if (action === "settings") settingsPage();
  if (action === "openai") openAiPage();
  if (action === "retry-ai-link") connectWebBetaFromLink();
  if (action === "cost") costPage();
  if (action === "clear-openai") {
    if (android) {
      if (android.clearOpenAi()) settingsPage();
    } else {
      setWebBeta(undefined);
      settingsPage();
    }
  }
  if (action === "focus") android?.setupFocus?.();
  if (action === "permissions") android?.setupAlarms();
  if (["enable-web-reminders", "test-web-reminders", "disable-web-reminders"].includes(action))
    return changeWebReminders(action);
  if (action === "import") {
    if (android?.pickCalendar) android.pickCalendar();
    else {
      calendarInput.value = "";
      calendarInput.click();
    }
  }
  if (action === "add") {
    if (mode === "week") startPainting();
    else editForm();
  }
  if (action === "add-at") editForm(null, Number(id));
  if (action === "overlap") overlapSheet(id, target.dataset.day);
  if (action === "day-list") showScheduleList(selected);
  if (action === "day-completed") showScheduleList(selected, null, true);
  if (action === "overview-event") {
    const track = app.querySelector(".capture-track");
    if (!track) return;
    const card = [...track.children].find((item) => item.querySelector(".capture-card-face").dataset.id === id);
    if (card) moveDeckTo(track, card);
    else openSchedule(id);
  }
  if (action === "schedule-actions") showScheduleActions(id);
  if (action === "place-move") beginPlacement("move", id);
  if (action === "place-copy") beginPlacement("copy", id);
  if (action === "cancel-placement") cancelPlacement();
  if (action === "close-sheet") app.querySelector("#schedule-sheet").close();
  if (action === "sheet-back") window.turnBack();
  if (action === "edit") editForm(eventFor(id || eventId));
  if (action === "duplicate") duplicateEvent(eventFor(id || eventId));
  if (action === "pick-time") showTimePicker(target.form, id);
  if (action === "close-time") app.querySelector("#time-sheet").close();
  if (action === "choose-time") {
    const dialog = target.closest("dialog");
    const { part } = target.dataset;
    dialog.timeChoice[part] = id;
    target.parentElement.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
    target.setAttribute("aria-pressed", "true");
    dialog.querySelector(".time-apply").textContent = `${dialog.timeChoice.hour}:${dialog.timeChoice.minute} 적용`;
  }
  if (action === "apply-time") applyTimeChoice(target.closest("dialog"));
  if (action === "recommend-reset") setMissionSource(target.form);
  if (action === "choose-template") chooseTemplate();
  if (action === "close-template")
    app.querySelector("#template-sheet")?.close();
  if (action === "use-template") {
    const template = eventFor(id);
    if (!template) return;
    applyTemplate(app.querySelector("#event-form"), template);
    app.querySelector("#template-sheet")?.close();
  }
  if (action === "open") {
    const item = event.detail ? pressedEventId(target, event.clientX) : id;
    if (event.detail && target.closest(".painted-block") && screen === "calendar") openPaintedSchedule(item);
    else openSchedule(item);
  }
  if (action === "open-mission") openMission(id);
  if (action === "day-photo" && screen === "calendar") {
    if (layoutPending) return;
    const row = eventFor(id);
    if (!row || row.done) return;
    const index = [...app.querySelectorAll(".capture-card-face")].indexOf(target);
    dayCardPositions.set(selected, { id, index });
    openMission(id, selected);
    if (canTakePhoto(row)) takePhoto();
  }
  if (action === "back") window.turnBack();
  if (action === "photo") takePhoto();
  if (action === "remove") {
    confirmScheduleRemoval(id || eventId, screen === "editor" ? target.form?.elements.scope?.value || "single" : undefined);
  }
  if (action === "remove-one" || action === "remove-future") {
    if (layoutPending) return;
    layoutPending = true;
    const row = eventFor(id);
    const error = row?.painted
      ? await mutate("save", paintPayload({ members: shapeMembers(row), slots: [] }))
      : await mutate(action === "remove-future" ? "removeFuture" : "remove", id);
    layoutPending = false;
    if (error) return toast(error);
    refreshEvents();
    openCalendar(selected, true);
    toast("일정을 삭제했어요.");
  }
});
app.addEventListener("change", ({ target }) => {
  if (target.id === "cost-month") costPage(target.value);
  if (target.form?.id === "event-form") {
    if (target.name === "overnight") renderEditorTimes(target.form);
    if (
      ["date", "scope", "repeatKind", "repeatUntil", "repeatDay"].includes(
        target.name,
      )
    )
      updateRepeatFields(target.form);
  }
});
app.addEventListener("input", ({ target, isComposing }) => {
  if (target.form?.id === "event-form") {
    if (target.name === "title" && !isComposing) updateRecommendation(target.form);
    if (target.name === "condition") {
      target.form.missionDraft.manual = true;
      updateRecommendation(target.form);
    }
  }
  if (target.id !== "template-search") return;
  const query = target.value.trim().toLocaleLowerCase("ko-KR");
  const sheet = target.closest("dialog");
  let matches = 0;
  for (const row of sheet.querySelectorAll("[data-action=use-template]")) {
    row.hidden = !row.textContent.toLocaleLowerCase("ko-KR").includes(query);
    if (!row.hidden) matches++;
  }
  sheet.querySelector("#template-empty").hidden = matches > 0;
});
app.addEventListener("compositionend", ({ target }) => {
  if (target.name === "title" && target.form?.id === "event-form") updateRecommendation(target.form);
});
app.addEventListener("submit", (event) => {
  event.preventDefault();
  if (routeGate()) return;
  if (event.target.id === "event-form") saveForm(event.target);
  if (event.target.id === "import-form") saveImport(event.target);
  if (event.target.id === "openai-form") registerOpenAi(event.target);
});
const webReminders = android ? null : createWebReminders(() => {
  try {
    const state = JSON.parse(localStorage.getItem(key));
    return Array.isArray(state) ? state : state?.events || [];
  } catch { return browserEvents; }
}, refreshWebReminderSettings, openWebReminder);
refreshEvents();
openCalendar();
if (webReminders) {
  void webReminders.sync();
  const launch = new URL(location.href);
  const id = launch.searchParams.get("notification-mission");
  const test = launch.searchParams.get("notification-test") === "1";
  if (id || test) {
    launch.searchParams.delete("notification-mission");
    launch.searchParams.delete("notification-test");
    history.replaceState(history.state, "", launch);
    openWebReminder(id, test);
  }
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && screen === "calendar") updateCalendarTiming();
});
window.addEventListener("hashchange", connectWebBetaFromLink);
connectWebBetaFromLink();
window.turnReadLaunch();
window.turnReadCamera();
window.turnReadCalendar();
