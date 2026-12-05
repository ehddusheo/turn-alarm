const app = document.querySelector('#app');
const notice = document.querySelector('#notice');
const photoInput = document.querySelector('#photo-input');
const android = globalThis.TurnAndroid;
const key = 'turn-calendar-v2';
const tenMinutes = 600_000;
const download = 'https://github.com/ehddusheo/turn-alarm/releases/download/v1.0.0/turn-android.apk';
const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
const presets = {
  book: [
    '펼친 책',
    '책을 펴고 위에서 두 페이지를 찍어 주세요.',
    'An open book, with two facing pages visible. A closed book, a cover, stacked page edges, or a notebook without an open book does not count.',
  ],
  mat: [
    '펼친 운동 매트',
    '바닥에 펼쳐진 운동 매트를 찍어 주세요.',
    'An exercise or yoga mat lying flat and unrolled on the floor. A rolled mat or an ordinary rug does not count.',
  ],
  notebook: [
    '글을 쓴 노트',
    '쓴 글이 보이게 노트를 찍어 주세요.',
    'An open notebook or desk notebook with handwriting visible on at least one page. A blank page or printed book does not count.',
  ],
};
const timeLabel = new Intl.DateTimeFormat('ko-KR', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
const pad = (num) => String(num).padStart(2, '0');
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
if (!android) {
  try {
    const saved = localStorage.getItem(key);
    if (saved) browserEvents = JSON.parse(saved);
    else {
      const prior = JSON.parse(localStorage.getItem('turn-location-calendar-v1'));
      browserEvents = (prior?.events || [])
        .filter((event) => event.kind === 'photo' && !event.demo)
        .map((old) => {
          const preset = old.photoCondition in presets ? old.photoCondition : 'custom';
          const [, instruction, question] = presets[preset] || [
            '',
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
            done: old.status !== 'ready',
          };
        });
      localStorage.setItem(key, JSON.stringify(browserEvents));
    }
  } catch {
    browserEvents = [];
  }
}
let events = [];
let selected = today();
let displayedMonth = atDay(selected);
displayedMonth.setDate(1);
let screen = 'calendar';
let eventId = '';
let photoJob;
let busy = '';
let photoPreview = '';
let outcome = '';
let noticeTimer;
let refreshHandle;

function refreshEvents() {
  events = android ? JSON.parse(android.snapshot()) : browserEvents;
}
function eventFor(id = eventId) {
  return events.find((event) => event.id === id);
}
function persistBrowser() {
  try {
    localStorage.setItem(key, JSON.stringify(browserEvents));
    return '';
  } catch {
    return '브라우저에서 일정을 저장하지 못했어요.';
  }
}
function mutate(method, payload) {
  if (android) return android[method](method === 'save' ? JSON.stringify(payload) : payload);
  const previous = JSON.stringify(browserEvents);
  let event = eventFor(method === 'save' ? payload.id : payload);
  if (method === 'save') {
    if (!event) {
      event = { id: crypto.randomUUID(), snoozes: 0 };
      browserEvents.push(event);
    }
    if (event.startsAt !== payload.startsAt)
      Object.assign(event, { dueAt: payload.startsAt, snoozes: 0 });
    Object.assign(event, { ...payload, id: event.id });
  } else if (method === 'remove') browserEvents = browserEvents.filter((item) => item.id !== payload);
  else if (method === 'complete' && event && !event.done) event.done = true;
  else if (method === 'snooze' && event && canSnooze(event)) {
    event.snoozes = (event.snoozes || 0) + 1;
    event.dueAt = Date.now() + tenMinutes;
  } else return '일정 상태를 확인해 주세요.';
  const error = persistBrowser();
  if (error) browserEvents = JSON.parse(previous);
  return error;
}
function toast(text) {
  clearTimeout(noticeTimer);
  notice.textContent = text;
  notice.hidden = false;
  noticeTimer = setTimeout(() => {
    notice.hidden = true;
  }, 3500);
}
const button = (label, action, style = '', id = '') =>
  `<button type="button" class="button ${style}" data-action="${action}"${id ? ` data-id="${esc(id)}"` : ''}>${label}</button>`;
const backButton = '<button class="icon" data-action="back" aria-label="캘린더로 돌아가기">‹</button>';
function permissionsBanner() {
  if (!android)
    return `<div class="banner"><span>잠금 화면 예약 알림은 갤럭시 앱에서 받을 수 있어요.</span><a class="button accent" href="${download}">앱 다운로드</a></div>`;
  if (!android.notificationsAllowed())
    return `<div class="banner"><span>예약 알림을 받으려면 알림을 허용해 주세요.</span>${button('알림 허용', 'permissions', 'accent')}</div>`;
  if (!android.exactAllowed())
    return `<div class="banner"><span>예약 시각에 알리려면 알람 및 리마인더를 허용해 주세요.</span>${button('예약 허용', 'permissions', 'accent')}</div>`;
  return '';
}
function renderCalendar() {
  const year = displayedMonth.getFullYear(),
    month = displayedMonth.getMonth();
  const offset = displayedMonth.getDay();
  const length = new Date(year, month + 1, 0).getDate();
  const pendingDays = new Set(events.map((event) => dayKey(event.startsAt)));
  const cells = Array.from({ length: Math.ceil((offset + length) / 7) * 7 }, (_, i) => {
    const date = new Date(year, month, i - offset + 1);
    const dateKey = dayKey(date);
    const hasEvents = pendingDays.has(dateKey);
    return `<button type="button" class="day${date.getMonth() === month ? '' : ' dim'}${hasEvents ? ' has-event' : ''}" data-action="day" data-id="${dateKey}" aria-label="${dayLabel(dateKey)}${hasEvents ? ' 일정 있음' : ''}" aria-pressed="${dateKey === selected}"${dateKey === today() ? ' aria-current="date"' : ''}>${date.getDate()}<span class="dot" aria-hidden="true"></span></button>`;
  }).join('');
  const dayEvents = events
    .filter((event) => dayKey(event.startsAt) === selected)
    .sort((a, b) => a.startsAt - b.startsAt);
  const rows = dayEvents
    .map(
      (event) =>
        `<button type="button" class="row" data-action="open" data-id="${esc(event.id)}"><span class="time">${timeLabel.format(event.startsAt)}</span><strong>${esc(event.title)}</strong>${event.done ? '<span class="badge">확인됨</span>' : event.snoozes ? `<span class="badge">${timeLabel.format(event.dueAt)}로 미룸</span>` : ''}</button>`,
    )
    .join('');
  app.innerHTML = `<header class="header"><p class="brand"><span class="mark" aria-hidden="true">↳</span>턴</p>${button('＋ 일정', 'add', 'primary')}</header><div id="permissions">${permissionsBanner()}</div>
    <section class="month" aria-label="월간 캘린더"><div class="month-head"><button class="icon" data-action="previous" aria-label="이전 달">‹</button><h1>${year}년 ${month + 1}월</h1><button class="icon" data-action="next" aria-label="다음 달">›</button></div>
    <div class="month-grid">${dayNames.map((day) => `<span class="weekday">${day}</span>`).join('')}${cells}</div></section>
    <section class="agenda" aria-label="선택한 날의 일정"><div class="agenda-head"><h2>${selected === today() ? '오늘' : dayLabel(selected)}</h2>${selected === today() ? '' : button('오늘로', 'today', 'link')}</div><div class="list">${rows || '<p class="empty">예정된 일정이 없어요.</p>'}</div></section>`;
}
function openCalendar(day = selected) {
  screen = 'calendar';
  eventId = '';
  selected = day;
  displayedMonth = atDay(selected);
  displayedMonth.setDate(1);
  renderCalendar();
}
function moveMonth(amount) {
  displayedMonth.setMonth(displayedMonth.getMonth() + amount);
  selected = dayKey(displayedMonth);
  renderCalendar();
}
function editForm(event) {
  screen = 'editor';
  eventId = event?.id || '';
  let starts = Date.now() + 5 * 60000;
  starts = Math.ceil(starts / 60000) * 60000;
  const date = event ? dayKey(event.startsAt) : selected >= dayKey(starts) ? selected : dayKey(starts);
  const preset = event?.preset || 'book';
  const options = [
    ...Object.entries(presets).map(([id, info]) => [id, info[0]]),
    ['custom', '직접 입력'],
  ];
  app.innerHTML = `<header class="form-head">${backButton}<h1>${event ? '일정 수정' : '새 일정'}</h1></header>
    <form id="event-form" class="panel form"><label>이름<input name="title" placeholder="예: 저녁 독서" required maxlength="60" value="${esc(event?.title)}"></label>
    <div class="field-grid"><label>날짜<input name="date" type="date" required value="${date}"></label><label>시작 시각<input name="time" type="time" required value="${localTime(event?.startsAt || starts)}"></label></div>
    <label>사진 조건<select name="preset">${options.map(([id, label]) => `<option value="${id}"${id === preset ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
    <div class="stack" data-custom${preset === 'custom' ? '' : ' hidden'}><label>촬영 안내<input name="instruction" placeholder="예: 물이 담긴 컵 찍기" maxlength="160" value="${esc(preset === 'custom' ? event?.instruction : '')}"></label><label>AI가 확인할 장면 (영어)<textarea name="question" maxlength="240" placeholder="A glass filled with water">${esc(preset === 'custom' ? event?.question : '')}</textarea></label></div>
    <div class="form-actions">${event ? button('일정 삭제', 'remove', 'link danger') : ''}<button class="button primary" type="submit">저장</button></div></form>`;
}
function saveForm(form) {
  const fields = new FormData(form);
  const title = fields.get('title').trim();
  const startsAt = Date.parse(`${fields.get('date')}T${fields.get('time')}`);
  const preset = fields.get('preset');
  const [instruction, question] =
    preset === 'custom'
      ? [fields.get('instruction').trim(), fields.get('question').trim()]
      : presets[preset].slice(1);
  const previous = eventFor();
  if (!title || !Number.isFinite(startsAt) || !instruction || !question)
    return toast('이름, 시각, 사진 조건을 입력해 주세요.');
  if (startsAt !== previous?.startsAt && startsAt <= Date.now())
    return toast('지금보다 이후 시각을 선택해 주세요.');
  const error = mutate('save', { id: eventId, title, startsAt, preset, instruction, question });
  if (error) return toast(error);
  refreshEvents();
  openCalendar(dayKey(startsAt));
}
function canSnooze(event) {
  return !event.done && (event.snoozes || 0) < 2 && Date.now() >= event.dueAt;
}
function clearPhoto() {
  photoJob = undefined;
  busy = '';
  outcome = '';
  if (photoPreview) URL.revokeObjectURL(photoPreview);
  photoPreview = '';
}
function openMission(id) {
  const event = eventFor(id);
  if (!event) return openCalendar();
  if (eventId !== id || screen !== 'mission') clearPhoto();
  screen = 'mission';
  eventId = id;
  selected = dayKey(event.startsAt);
  renderMission();
}
function renderMission() {
  clearTimeout(refreshHandle);
  const event = eventFor();
  if (!event) return openCalendar();
  const remainingSnoozes = 2 - (event.snoozes || 0);
  const canEdit = !event.done && !busy;
  const edit = canEdit
    ? '<button class="icon" data-action="edit" aria-label="일정 수정">···</button>'
    : '';
  const result = outcome || (event.done ? '사진 조건을 확인했어요.' : '');
  app.innerHTML = `<header class="detail-head">${backButton}<h1>${esc(event.title)}</h1>${edit}</header>
    <section class="panel" aria-label="사진 미션"><p class="detail-time">${timeLabel.format(event.dueAt)}</p>
    <p class="condition">${esc(event.instruction)}</p>${photoPreview ? `<img class="photo-preview" alt="촬영한 사진" src="${esc(photoPreview)}">` : ''}
    <p class="status${result && !event.done && !busy ? ' error' : ''}" role="status"${result || busy ? '' : ' hidden'}>${esc(busy || result)}</p>
    ${
      event.done
        ? ''
        : `<div class="stack"><button type="button" class="button primary" data-action="photo" ${busy ? 'disabled' : ''}>${outcome ? '다시 찍기' : '사진 찍기'}</button>
    <button type="button" class="button" data-action="snooze" ${canSnooze(event) ? '' : 'disabled'}>${remainingSnoozes ? '10분 미루기 (' + remainingSnoozes + '회 남음)' : '미루기 2회 사용함'}</button></div>`
    }</section>`;
  if (!event.done && event.dueAt > Date.now() && event.dueAt - Date.now() < 2_147_000_000) {
    refreshHandle = setTimeout(
      () => {
        if (screen === 'mission' && eventFor()?.id === event.id) renderMission();
      },
      event.dueAt - Date.now() + 100,
    );
  }
}
function snooze() {
  const event = eventFor();
  if (!event || !canSnooze(event)) return;
  const error = mutate('snooze', event.id);
  if (error) return toast(error);
  clearPhoto();
  refreshEvents();
  renderMission();
  toast(`${timeLabel.format(eventFor().dueAt)}에 다시 알려드릴게요.`);
}
async function readPhoto(blob, id) {
  if (screen !== 'mission' || id !== eventId || eventFor()?.done) return;
  const { question, preset } = eventFor();
  clearPhoto();
  const job = {};
  photoJob = job;
  photoPreview = URL.createObjectURL(blob);
  busy = '사진 확인 중…';
  renderMission();
  try {
    const { verifyPhoto } = await import('./vision.js');
    const verified = await verifyPhoto(blob, question, preset, (message) => {
      if (photoJob === job) {
        busy = message;
        renderMission();
      }
    });
    if (photoJob !== job || eventId !== id || screen !== 'mission') return;
    if (verified) {
      const error = mutate('complete', id);
      if (error) throw new Error(error);
      clearPhoto();
      refreshEvents();
    } else outcome = '사진에서 조건을 확인하지 못했어요. 잘 보이게 다시 찍어 주세요.';
  } catch {
    if (photoJob === job)
      outcome = '사진 판독을 마치지 못했어요. 인터넷 연결을 확인하고 다시 찍어 주세요.';
  } finally {
    if (photoJob === job || (photoJob === undefined && screen === 'mission' && eventId === id)) {
      busy = '';
      photoJob = undefined;
      renderMission();
    }
  }
}
let cameraId;
function takePhoto() {
  const event = eventFor();
  if (!event || event.done || busy) return;
  cameraId = event.id;
  if (android) android.takePhoto(event.id);
  else {
    photoInput.value = '';
    photoInput.click();
  }
}
photoInput.addEventListener('change', () => {
  const file = photoInput.files[0];
  if (file) readPhoto(file, cameraId);
});
window.turnReadCamera = () => {
  const raw = android?.takePhotoResult();
  if (!raw) return;
  const { id, jpeg, error } = JSON.parse(raw);
  if (!eventFor(id) || eventFor(id).done) return;
  if (id !== eventId || screen !== 'mission') openMission(id);
  if (error) return toast(error);
  if (!jpeg) return;
  const bytes = Uint8Array.from(atob(jpeg), (character) => character.charCodeAt(0));
  readPhoto(new Blob([bytes], { type: 'image/jpeg' }), id);
};
window.turnReadLaunch = () => {
  const id = android?.takeLaunchId();
  if (id) {
    refreshEvents();
    openMission(id);
  }
};
window.turnRefreshPermissions = () => {
  const banner = document.querySelector('#permissions');
  if (banner) banner.innerHTML = permissionsBanner();
  if (screen === 'mission' && !busy) renderMission();
};
window.turnBack = () => {
  if (screen === 'calendar') return false;
  clearTimeout(refreshHandle);
  clearPhoto();
  openCalendar();
  return true;
};
app.addEventListener('click', (click) => {
  const target = click.target.closest('button[data-action]');
  if (!target) return;
  const { action, id } = target.dataset;
  if (action === 'previous' || action === 'next') moveMonth(action === 'previous' ? -1 : 1);
  if (action === 'day') {
    selected = id;
    displayedMonth = atDay(id);
    displayedMonth.setDate(1);
    renderCalendar();
  }
  if (action === 'today') openCalendar(today());
  if (action === 'add') editForm();
  if (action === 'edit') editForm(eventFor());
  if (action === 'open') openMission(id);
  if (action === 'back') window.turnBack();
  if (action === 'photo') takePhoto();
  if (action === 'snooze') snooze();
  if (action === 'permissions') android.setupAlarms();
  if (action === 'remove' && window.confirm('이 일정을 삭제할까요?')) {
    const error = mutate('remove', eventId);
    if (error) return toast(error);
    refreshEvents();
    openCalendar();
  }
});
app.addEventListener('change', (event) => {
  if (event.target.name === 'preset')
    app.querySelector('[data-custom]').hidden = event.target.value !== 'custom';
});
app.addEventListener('submit', (event) => {
  event.preventDefault();
  if (event.target.id === 'event-form') saveForm(event.target);
});
refreshEvents();
openCalendar();
window.turnReadLaunch();
window.turnReadCamera();
