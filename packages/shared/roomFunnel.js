/**
 * Воронка и показатели по комнатам.
 * Одна единица — уникальная комната, созданная в выбранном периоде.
 * Комната попадает на этап и на все предыдущие, если дошла до этого этапа или дальше.
 * Поэтому каждый этап не больше предыдущего без искусственного потолка процента.
 *
 * Сводка и экран «Путь клиента» вызывают computeRoomFunnel — цифры одни и те же.
 */

import { isRefused } from './refusal.js';

export const ROOM_FUNNEL_STAGES = [
  { id: 'room', label: 'Комната' },
  { id: 'problemomer', label: 'Проблемомер' },
  { id: 'calc', label: 'Расчёт/PDF' },
  { id: 'quote', label: 'КП отправлено' },
  { id: 'install', label: 'Монтаж' },
  { id: 'completed', label: 'Завершено' },
];

const RANK = { draft: 0, measured: 1, quote_sent: 2, install: 3, closed: 4 };
const DAY_MS = 24 * 60 * 60 * 1000;

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function ms(iso) {
  const t = Date.parse(String(iso || ''));
  return Number.isNaN(t) ? null : t;
}

export function inPeriod(iso, from, to) {
  const at = String(iso || '');
  if (!at) return !from && !to;
  if (from && at < from) return false;
  if (to && at > to) return false;
  return true;
}

function rankOf(status) {
  return RANK[String(status || '')] ?? -1;
}

function historyHit(room, target) {
  return (Array.isArray(room?.history) ? room.history : []).some(
    (entry) => entry && entry.action === 'status' && String(entry.detail || '').endsWith(`→${target}`),
  );
}

function roomMine(room, userId) {
  if (!userId) return true;
  const id = String(userId);
  return String(room?.createdBy || '') === id || String(room?.assignedTo || '') === id;
}

function eventRoomId(event) {
  const object = event?.object || {};
  return text(object.objectId) || text(object.roomId) || text(event?.roomId) || text(event?.objectId) || '';
}

function indexEvents(events, rooms) {
  const byRoom = new Map();
  const roomIds = new Set((rooms || []).map((room) => room && room.id).filter(Boolean).map(String));
  const byArea = new Map();
  for (const room of rooms || []) {
    const area = Number(room?.room?.areaM2);
    if (!room?.id || !(area > 0)) continue;
    const key = String(area);
    if (!byArea.has(key)) byArea.set(key, []);
    byArea.get(key).push(String(room.id));
  }
  for (const raw of Array.isArray(events) ? events : []) {
    if (!raw || typeof raw !== 'object') continue;
    let id = eventRoomId(raw);
    if (id && !roomIds.has(id)) id = '';
    if (!id) {
      const area = Number(raw.object?.areaM2);
      const hits = area > 0 ? byArea.get(String(area)) : null;
      if (hits && hits.length === 1) id = hits[0];
    }
    if (!id) continue;
    if (!byRoom.has(id)) byRoom.set(id, []);
    byRoom.get(id).push(raw);
  }
  return byRoom;
}

function hasProblemomer(room, events) {
  const answers = room?.room?.answers;
  if (answers && typeof answers === 'object' && Object.keys(answers).length) return true;
  if (text(room?.room?.classBefore) || text(room?.room?.classAfter)) return true;
  if ((room?.documents || []).some((doc) => doc && doc.kind === 'profile')) return true;
  return (events || []).some(
    (event) => event.tool === 'problemomer' && ['open', 'survey_done', 'result', 'panel_view'].includes(event.action),
  );
}

function hasCalc(room, events) {
  const estimate = room?.estimate;
  if (estimate && (Number(estimate.panels) > 0 || Number(estimate.totalCost) > 0 || Number(estimate.panelsCost) > 0)) {
    return true;
  }
  if ((room?.documents || []).some((doc) => doc && (doc.kind === 'estimate' || doc.kind === 'spec'))) return true;
  return (events || []).some(
    (event) =>
      (event.tool === 'calculator' && (event.action === 'calc_done' || event.action === 'pdf' || event.action === 'open')) ||
      event.action === 'pdf',
  );
}

function reachedQuote(room) {
  return rankOf(room?.status) >= RANK.quote_sent || Boolean(room?.quoteSentAt) || historyHit(room, 'quote_sent');
}

/** Дошли до монтажа: статус, история или завершение без отказа (оно идёт через монтаж). */
export function roomReachedInstall(room) {
  if (!room) return false;
  if (room.status === 'install') return true;
  if (historyHit(room, 'install')) return true;
  return room.status === 'closed' && !isRefused(room);
}

function reachedCompleted(room) {
  return room?.status === 'closed' && !isRefused(room);
}

/**
 * 0…5 — самый дальний этап.
 * Более поздний этап включает предыдущие: комната считается на всех шагах до него.
 */
export function roomFunnelStage(room, events = []) {
  if (!room) return -1;
  if (reachedCompleted(room)) return 5;
  if (roomReachedInstall(room)) return 4;
  if (reachedQuote(room)) return 3;
  if (hasCalc(room, events)) return 2;
  if (hasProblemomer(room, events)) return 1;
  return 0;
}

function roomsInWindow(rooms, { from, to, userId, orgId }) {
  return (Array.isArray(rooms) ? rooms : []).filter((room) => {
    if (!room || typeof room !== 'object') return false;
    if (orgId && room.orgId && String(room.orgId) !== String(orgId)) return false;
    if (!roomMine(room, userId)) return false;
    return inPeriod(room.createdAt || room.updatedAt, from, to);
  });
}

/** Процент от предыдущего этапа. Потолка нет: при честной воронке он и так не больше 100. */
export function funnelPercent(part, whole) {
  const base = Number(whole);
  const value = Number(part);
  if (!Number.isFinite(base) || base <= 0 || !Number.isFinite(value)) return null;
  return Math.round((value / base) * 100);
}

function dropSentence(stages) {
  let worst = null;
  for (let i = 1; i < stages.length; i += 1) {
    const prev = stages[i - 1].count;
    const cur = stages[i].count;
    if (!(prev > 0) || cur >= prev) continue;
    const lost = prev - cur;
    const rate = lost / prev;
    if (!worst || rate > worst.rate) worst = { rate, lost, from: stages[i - 1], to: stages[i] };
  }
  if (!worst) return 'За период клиенты доходят по этапам без заметных потерь.';
  return `Больше всего клиентов теряем между «${worst.from.label}» и «${worst.to.label}»: не дошли ${worst.lost}.`;
}

/**
 * @param {{ rooms?: object[], events?: object[], from?: string|null, to?: string|null, userId?: string|null, orgId?: string|null }} [opts]
 */
export function computeRoomFunnel({ rooms = [], events = [], from = null, to = null, userId = null, orgId = null } = {}) {
  const list = roomsInWindow(rooms, { from, to, userId, orgId });
  const linked = indexEvents(events, list);
  const buckets = ROOM_FUNNEL_STAGES.map(() => []);
  for (const room of list) {
    const stage = roomFunnelStage(room, linked.get(String(room.id)) || []);
    for (let i = 0; i <= stage; i += 1) buckets[i].push(room);
  }
  const stages = ROOM_FUNNEL_STAGES.map((stage, index) => {
    const count = buckets[index].length;
    const prev = index === 0 ? null : buckets[index - 1].length;
    return {
      id: stage.id,
      label: stage.label,
      count,
      fromPrevPct: index === 0 ? (count > 0 ? 100 : null) : funnelPercent(count, prev),
      roomIds: buckets[index].map((room) => String(room.id)),
    };
  });
  let bottleneck = null;
  for (let i = 1; i < stages.length; i += 1) {
    const prev = stages[i - 1].count;
    const cur = stages[i].count;
    if (!(prev > 0) || cur >= prev) continue;
    const rate = (prev - cur) / prev;
    if (!bottleneck || rate > bottleneck.rate) {
      bottleneck = {
        rate,
        lost: prev - cur,
        fromId: stages[i - 1].id,
        toId: stages[i].id,
        fromLabel: stages[i - 1].label,
        toLabel: stages[i].label,
      };
    }
  }
  return {
    stages,
    total: list.length,
    bottleneck,
    sentence: dropSentence(stages),
  };
}

/** Сдвиг к прошлому периоду: «▲ 12%» или «▼ 3 п.п.» для долей. */
export function formatShift(current, previous, { points = false } = {}) {
  if (previous == null || !Number.isFinite(Number(previous)) || !Number.isFinite(Number(current))) return null;
  const cur = Number(current);
  const prev = Number(previous);
  if (points) {
    const delta = Math.round(cur - prev);
    if (delta === 0) return { dir: 'flat', text: '0 п.п.' };
    return { dir: delta > 0 ? 'up' : 'down', text: `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)} п.п.` };
  }
  if (prev === 0) {
    if (cur === 0) return { dir: 'flat', text: '0%' };
    return { dir: cur > 0 ? 'up' : 'down', text: cur > 0 ? '▲ новое' : '▼ 100%' };
  }
  const pct = Math.round(((cur - prev) / Math.abs(prev)) * 100);
  if (pct === 0) return { dir: 'flat', text: '0%' };
  return { dir: pct > 0 ? 'up' : 'down', text: `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%` };
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Площадь и средняя — по комнатам периода, каждая комната один раз. */
export function roomVolume(rooms, { from = null, to = null, userId = null, orgId = null } = {}) {
  const list = roomsInWindow(rooms, { from, to, userId, orgId });
  let areaSum = 0;
  let withArea = 0;
  let panels = 0;
  for (const room of list) {
    const area = num(room?.room?.areaM2);
    if (area > 0) {
      areaSum += area;
      withArea += 1;
    }
    panels += num(room?.estimate?.panels);
  }
  return {
    rooms: list.length,
    areaM2Sum: Math.round(areaSum * 10) / 10,
    areaM2Avg: withArea ? Math.round((areaSum / withArea) * 10) / 10 : 0,
    panelsSum: Math.round(panels),
  };
}

/** «Результатов всего» = плитка Проблемомера + плитка расчётов. */
export function resultsTotal(problemomerResults, calculatorDone) {
  const pm = Math.max(0, num(problemomerResults));
  const calc = Math.max(0, num(calculatorDone));
  return { total: pm + calc, problemomer: pm, calculator: calc, caption: `= ${pm} Проблемомер + ${calc} расчётов` };
}

/** Дошли до монтажа / комнаты периода. Это не «закрыто без отказа». */
export function reachedInstallRate(rooms, opts = {}) {
  const list = roomsInWindow(rooms, opts);
  const reached = list.filter((room) => roomReachedInstall(room)).length;
  return { rooms: list.length, reached, pct: list.length ? Math.round((reached / list.length) * 100) : null };
}

function lastTouch(room) {
  let best = ms(room?.updatedAt) ?? ms(room?.createdAt);
  for (const entry of Array.isArray(room?.history) ? room.history : []) {
    const t = ms(entry?.at);
    if (t != null && (best == null || t > best)) best = t;
  }
  return best;
}

function dayKey(msValue) {
  if (msValue == null) return '';
  const d = new Date(msValue);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Активность компании: комнаты, входы и прочие события.
 * Компания с касанием сегодня не попадает в «без активности».
 */
export function companyActivity({ orgs = [], rooms = [], events = [], from = null, to = null, now = Date.now() } = {}) {
  const nowMs = typeof now === 'number' ? now : ms(now) ?? Date.now();
  const today = dayKey(nowMs);
  const active = new Set();
  const touch = new Map();
  const note = (orgId, atMs) => {
    if (!orgId || atMs == null || atMs > nowMs) return;
    const id = String(orgId);
    const prev = touch.get(id);
    if (prev == null || atMs > prev) touch.set(id, atMs);
    const inWindow = inPeriod(new Date(atMs).toISOString(), from, to);
    if (inWindow || dayKey(atMs) === today) active.add(id);
  };
  for (const room of Array.isArray(rooms) ? rooms : []) {
    if (!room?.orgId) continue;
    note(room.orgId, ms(room.createdAt));
    note(room.orgId, lastTouch(room));
  }
  for (const event of Array.isArray(events) ? events : []) {
    if (!event?.orgId) continue;
    note(event.orgId, ms(event.at));
  }
  const inactive = [];
  for (const org of orgs || []) {
    if (!org?.id) continue;
    if (active.has(String(org.id))) continue;
    inactive.push({
      orgId: String(org.id),
      name: org.name || org.id,
      city: org.city || '',
      lastActiveAt: touch.has(String(org.id)) ? new Date(touch.get(String(org.id))).toISOString() : null,
    });
  }
  return { activeOrgIds: [...active], inactive };
}

/** Сотрудник в работе: вход, событие или комната, которую он создал или ведёт. */
export function activeStaffIds({ users = [], rooms = [], events = [], from = null, to = null, now = Date.now() } = {}) {
  const ids = new Set();
  const known = new Set((users || []).map((user) => user && user.id).filter(Boolean).map(String));
  const today = dayKey(typeof now === 'number' ? now : ms(now) ?? Date.now());
  const take = (id) => {
    if (id && known.has(String(id))) ids.add(String(id));
  };
  for (const event of Array.isArray(events) ? events : []) {
    if (!inPeriod(event?.at, from, to) && dayKey(ms(event?.at)) !== today) continue;
    if (event?.action === 'login' || event?.tool) take(event.userId);
  }
  for (const room of Array.isArray(rooms) ? rooms : []) {
    if (!room) continue;
    const touched = inPeriod(room.createdAt, from, to) || inPeriod(room.updatedAt, from, to);
    if (!touched && dayKey(lastTouch(room)) !== today) continue;
    take(room.createdBy);
    take(room.assignedTo);
  }
  return [...ids];
}

function completedAt(room) {
  if (room?.refusal?.at) return room.refusal.at;
  const hist = (Array.isArray(room?.history) ? room.history : [])
    .filter((entry) => entry && entry.action === 'status' && /→closed$/.test(String(entry.detail || '')))
    .map((entry) => entry.at)
    .filter(Boolean)
    .sort();
  return hist.length ? hist[hist.length - 1] : room?.updatedAt || null;
}

export function moneySnapshot(rooms, { from = null, to = null, userId = null, orgId = null } = {}) {
  const list = (Array.isArray(rooms) ? rooms : []).filter((room) => room && (!orgId || !room.orgId || String(room.orgId) === String(orgId)) && roomMine(room, userId));
  const completed = list.filter((room) => room.status === 'closed' && !isRefused(room) && inPeriod(completedAt(room), from, to));
  const pipeline = list.filter((room) => room.status === 'quote_sent' || room.status === 'install');
  const sum = (rows) => Math.round(rows.reduce((acc, room) => acc + num(room?.estimate?.totalCost), 0));
  const area = Math.round(completed.reduce((acc, room) => acc + num(room?.room?.areaM2), 0) * 10) / 10;
  const cycle = completed
    .map((room) => {
      const a = ms(room.createdAt);
      const b = ms(completedAt(room));
      return a != null && b != null && b >= a ? (b - a) / DAY_MS : null;
    })
    .filter((value) => value != null);
  const avgCycle = cycle.length ? Math.round((cycle.reduce((acc, value) => acc + value, 0) / cycle.length) * 10) / 10 : null;
  return {
    completedRooms: completed.length,
    completedArea: area,
    completedRub: sum(completed),
    pipelineRub: sum(pipeline),
    avgCycleDays: avgCycle,
    completedIds: completed.map((room) => String(room.id)),
  };
}

function quoteAt(room) {
  if (room?.quoteSentAt) return room.quoteSentAt;
  const hist = (Array.isArray(room?.history) ? room.history : [])
    .filter((entry) => entry && entry.action === 'status' && /→quote_sent$/.test(String(entry.detail || '')))
    .map((entry) => entry.at)
    .filter(Boolean)
    .sort();
  return hist[0] || (rankOf(room?.status) >= RANK.quote_sent ? room.updatedAt : null);
}

/** Что сделать сегодня владельцу. */
export function ownerTodayItems({ rooms = [], events = [], users = [], from = null, to = null, now = Date.now() } = {}) {
  const nowMs = typeof now === 'number' ? now : ms(now) ?? Date.now();
  const list = (Array.isArray(rooms) ? rooms : []).filter((room) => room && typeof room === 'object');
  const staleQuotes = list.filter((room) => {
    if (room.status !== 'quote_sent') return false;
    const at = ms(quoteAt(room));
    return at != null && nowMs - at > 3 * DAY_MS;
  });
  const stale = list.filter((room) => {
    if (room.status === 'closed') return false;
    const at = lastTouch(room);
    return at != null && nowMs - at > 7 * DAY_MS && (ms(room.createdAt) ?? 0) <= nowMs;
  });
  const known = (users || []).filter((user) => user && user.trainingKnown);
  const notStarted = known.filter((user) => {
    const role = String(user.role || '');
    if (!['sales', 'measurer', 'crew', 'owner'].includes(role)) return false;
    return !(Number(user.trainingSets) > 0);
  });
  const current = (Array.isArray(events) ? events : []).filter(
    (event) => event && event.tool === 'problemomer' && event.action === 'result' && inPeriod(event.at, from, to),
  ).length;
  const prevRange = previousWindow(from, to);
  const previous = prevRange
    ? (Array.isArray(events) ? events : []).filter(
        (event) => event && event.tool === 'problemomer' && event.action === 'result' && inPeriod(event.at, prevRange.from, prevRange.to),
      ).length
    : null;
  const drop = previous != null && previous >= 5 && current < previous * 0.8;
  return {
    staleQuotes,
    stale,
    notStarted,
    problemomerDrop: drop ? { current, previous } : null,
  };
}

function previousWindow(from, to) {
  const a = ms(from);
  const b = ms(to);
  if (a == null || b == null || b < a) return null;
  const prevTo = a - 1;
  const prevFrom = prevTo - (b - a);
  return { from: new Date(prevFrom).toISOString(), to: new Date(prevTo).toISOString() };
}

/** 8 недель до конца периода: сколько комнат создано. */
export function weeklySpark(rooms, { orgId = null, end = null } = {}) {
  const endMs = ms(end) ?? Date.now();
  const points = [];
  for (let i = 7; i >= 0; i -= 1) {
    const to = endMs - i * 7 * DAY_MS;
    const from = to - 7 * DAY_MS;
    const count = (rooms || []).filter((room) => {
      if (!room) return false;
      if (orgId && room.orgId && String(room.orgId) !== String(orgId)) return false;
      const t = ms(room.createdAt || room.updatedAt);
      return t != null && t > from && t <= to;
    }).length;
    points.push(count);
  }
  return points;
}

const TRAINER_BY_REASON = {
  price_too_high: { page: 'drill', objectionId: 'obj-price-expensive' },
  cheaper_alternative: { page: 'drill', objectionId: 'obj-price-material-only' },
  doubt_effect: { page: 'drill', objectionId: 'obj-effect-guarantee' },
  unrealistic_expectation: { page: 'drill', objectionId: 'obj-effect-silence' },
  doubt_safety: { page: 'drill', objectionId: 'obj-eco-safe' },
  install_too_long: { page: 'drill', objectionId: 'obj-time-long' },
  postpone_decision: { page: 'drill', objectionId: 'obj-timing-later' },
  not_needed: { page: 'drill', objectionId: 'obj-need-not-bothering' },
};

export function trainerRouteForRefusal(reasonKey) {
  return TRAINER_BY_REASON[reasonKey] || { page: 'scenarios' };
}

/** Главный показатель роли за период. */
export function roleMetric(user, rooms, { from = null, to = null } = {}) {
  const id = String(user?.id || '');
  const mine = (Array.isArray(rooms) ? rooms : []).filter(
    (room) => room && (String(room.createdBy || '') === id || String(room.assignedTo || '') === id),
  );
  const role = String(user?.role || '');
  if (role === 'measurer') {
    const measured = mine.filter((room) => rankOf(room.status) >= RANK.measured && inPeriod(room.updatedAt || room.createdAt, from, to));
    const days = measured
      .map((room) => {
        const a = ms(room.createdAt);
        const b = ms(room.updatedAt);
        return a != null && b != null && b >= a ? (b - a) / DAY_MS : null;
      })
      .filter((value) => value != null);
    const avg = days.length ? Math.round((days.reduce((sum, value) => sum + value, 0) / days.length) * 10) / 10 : null;
    return { label: 'Замеры', value: measured.length, note: avg == null ? 'срок не посчитан' : `до замера ${String(avg).replace('.', ',')} дн.` };
  }
  if (role === 'crew') {
    const installs = mine.filter((room) => roomReachedInstall(room) && inPeriod(room.updatedAt || room.createdAt, from, to));
    const photos = installs.filter((room) => {
      const counts = room.photoCounts || {};
      return num(counts.after) + num(counts.progress) + num(counts.before) > 0 || (Array.isArray(room.photos) && room.photos.length > 0);
    });
    return { label: 'Монтажи с фото', value: photos.length, note: `из ${installs.length}` };
  }
  const created = mine.filter((room) => inPeriod(room.createdAt || room.updatedAt, from, to));
  const quotes = created.filter((room) => reachedQuote(room));
  const installs = created.filter((room) => roomReachedInstall(room));
  const pct = quotes.length ? Math.round((installs.length / quotes.length) * 100) : null;
  return { label: 'КП → монтаж', value: pct == null ? 0 : pct, note: pct == null ? 'КП пока нет' : `${installs.length} из ${quotes.length}`, points: true };
}

export function fieldWeekSummary(rooms, { userId = null, role = 'measurer', now = Date.now() } = {}) {
  const nowMs = typeof now === 'number' ? now : ms(now) ?? Date.now();
  const from = new Date(nowMs - 7 * DAY_MS).toISOString();
  const to = new Date(nowMs).toISOString();
  const mine = (Array.isArray(rooms) ? rooms : []).filter(
    (room) => room && (String(room.assignedTo || '') === String(userId || '') || String(room.createdBy || '') === String(userId || '')),
  );
  if (role === 'crew') {
    const installs = mine.filter((room) => roomReachedInstall(room) && inPeriod(room.updatedAt || room.createdAt, from, to));
    const photos = installs.filter((room) => {
      const counts = room.photoCounts || {};
      const listed = Array.isArray(room.photos) ? room.photos.length : 0;
      return listed > 0 || num(counts.after) + num(counts.progress) + num(counts.before) > 0;
    });
    return { installs: installs.length, photos: photos.length };
  }
  const measured = mine.filter((room) => rankOf(room.status) >= RANK.measured && inPeriod(room.updatedAt || room.createdAt, from, to));
  const days = measured
    .map((room) => {
      const a = ms(room.createdAt);
      const b = ms(room.updatedAt || room.createdAt);
      return a != null && b != null && b >= a ? (b - a) / DAY_MS : null;
    })
    .filter((value) => value != null);
  const avgDays = days.length ? Math.round((days.reduce((acc, value) => acc + value, 0) / days.length) * 10) / 10 : null;
  return { measures: measured.length, avgDays };
}

/**
 * Детализация площади на том же основании, что плитка: сумма площадей завершённых событий.
 * Несколько событий одной комнаты не плодят лишнюю комнату.
 */
export function tileAreaBreakdown(events, rooms, { from = null, to = null, orgId = null, userId = null } = {}) {
  const roomById = new Map();
  for (const room of Array.isArray(rooms) ? rooms : []) {
    if (room?.id) roomById.set(String(room.id), room);
  }
  const linked = indexEvents(
    (Array.isArray(events) ? events : []).filter((event) => inPeriod(event?.at, from, to)),
    rooms,
  );
  const rows = new Map();
  let area = 0;
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || (event.action !== 'result' && event.action !== 'calc_done')) continue;
    if (!inPeriod(event.at, from, to)) continue;
    if (orgId && event.orgId && String(event.orgId) !== String(orgId)) continue;
    if (userId && String(event.userId || '') !== String(userId) && String(event.login || '') !== String(userId)) continue;
    const piece = num(event.object?.areaM2);
    area += piece;
    let roomId = eventRoomId(event);
    if (roomId && !roomById.has(roomId)) roomId = '';
    if (!roomId) {
      const hits = [...linked.entries()].filter(([, list]) => list.includes(event));
      if (hits.length === 1) roomId = hits[0][0];
    }
    const key = roomId || `event:${event.id || area}`;
    const room = roomId ? roomById.get(roomId) : null;
    const current = rows.get(key) || {
      id: key,
      roomId: roomId || null,
      name: room?.clientName || room?.roomName || event.object?.label || 'Расчёт',
      areaM2: 0,
      rooms: roomId ? 1 : 0,
    };
    current.areaM2 += piece;
    rows.set(key, current);
  }
  const list = [...rows.values()].map((row) => ({ ...row, areaM2: Math.round(row.areaM2 * 10) / 10 }));
  const roomCount = list.filter((row) => row.roomId).length;
  return { areaM2: Math.round(area * 10) / 10, roomCount, rows: list };
}

/** Менеджер видит только свои комнаты и свои события. Чужие сотрудники в аналитику не попадают. */
export function scopeForSales(user, { rooms = [], events = [], users = [] } = {}) {
  if (!user || user.role !== 'sales') return { rooms, events, users };
  const id = String(user.id || '');
  const login = String(user.login || '');
  const mineRooms = (rooms || []).filter(
    (room) => room && (String(room.createdBy || '') === id || String(room.assignedTo || '') === id),
  );
  const roomIds = new Set(mineRooms.map((room) => String(room.id)));
  const mineEvents = (events || []).filter((event) => {
    if (!event) return false;
    if (String(event.userId || '') === id || String(event.login || '') === login) return true;
    const linked = eventRoomId(event);
    return linked && roomIds.has(linked);
  });
  const mineUsers = (users || []).filter((person) => person && String(person.id) === id);
  return { rooms: mineRooms, events: mineEvents, users: mineUsers };
}

function refusalShare(rooms, orgId, from, to) {
  const list = (rooms || []).filter((room) => room && room.orgId === orgId && room.status === 'closed' && inPeriod(completedAt(room), from, to));
  if (list.length < 3) return null;
  const refused = list.filter((room) => isRefused(room)).length;
  return Math.round((refused / list.length) * 100);
}

/**
 * Сигналы сети. Это не рейтинг и не блок «Кому позвонить» из рейтинга партнёров:
 * здесь доля отказов, обучение, застрявшие проекты и удачные примеры.
 * Форма строки совместима с карточкой партнёра: orgId, name, city.
 */
export function buildNetworkSignals({ orgs = [], rooms = [], events = [], training = {}, from = null, to = null, now = Date.now() } = {}) {
  const nowMs = typeof now === 'number' ? now : ms(now) ?? Date.now();
  const signals = [];
  for (const org of orgs || []) {
    if (!org?.id) continue;
    const orgRooms = (rooms || []).filter((room) => room && room.orgId === org.id);
    const refusedPct = refusalShare(orgRooms, org.id, from, to);
    if (refusedPct != null && refusedPct >= 40) {
      signals.push({
        id: `${org.id}:refusal`,
        orgId: org.id,
        name: org.name || org.id,
        city: org.city || '',
        tone: 'bad',
        title: 'Высокая доля отказов',
        text: `«${org.name || org.id}»: отказом закрыто ${refusedPct}% комнат периода.`,
      });
    }
    const train = training?.[org.id];
    if (train && train.staffTotal >= 2 && train.passed != null && train.passed / train.staffTotal < 0.75) {
      signals.push({
        id: `${org.id}:training`,
        orgId: org.id,
        name: org.name || org.id,
        city: org.city || '',
        tone: 'bad',
        title: 'Отстают в обучении',
        text: `«${org.name || org.id}»: обучение прошли ${train.passed} из ${train.staffTotal}.`,
      });
    }
    const stuck = orgRooms.filter((room) => room.status !== 'closed' && lastTouch(room) != null && nowMs - lastTouch(room) > 7 * DAY_MS);
    if (stuck.length >= 1) {
      signals.push({
        id: `${org.id}:stuck`,
        orgId: org.id,
        name: org.name || org.id,
        city: org.city || '',
        tone: 'bad',
        title: 'Застрявшие проекты',
        text: `«${org.name || org.id}»: ${stuck.length} ${stuck.length === 1 ? 'комната' : 'комнат'} без движения больше недели.`,
      });
    }
    const funnel = computeRoomFunnel({ rooms: orgRooms, events, from, to, orgId: org.id });
    const roomStage = funnel.stages[0]?.count || 0;
    const done = funnel.stages[5]?.count || 0;
    if (roomStage >= 3 && done / roomStage >= 0.4) {
      signals.push({
        id: `${org.id}:example`,
        orgId: org.id,
        name: org.name || org.id,
        city: org.city || '',
        tone: 'good',
        title: 'Хороший пример',
        text: `«${org.name || org.id}»: до завершения дошли ${done} из ${roomStage} комнат периода.`,
      });
    }
  }
  const order = { bad: 0, good: 1 };
  signals.sort((a, b) => order[a.tone] - order[b.tone] || a.name.localeCompare(b.name, 'ru'));
  return signals;
}

/** Зерно графика: неделя — по дням, месяц с небольшим — по неделям, дальше — по месяцам. */
export function seriesGrain(fromIso, toIso) {
  const a = ms(fromIso);
  const b = ms(toIso);
  if (a == null || b == null || b < a) return 'month';
  const days = (b - a) / DAY_MS;
  if (days <= 14) return 'day';
  if (days <= 45) return 'week';
  return 'month';
}

export function bucketEvents(events, grain) {
  const map = new Map();
  for (const event of Array.isArray(events) ? events : []) {
    const t = ms(event?.at);
    if (t == null) continue;
    const d = new Date(t);
    let key = '';
    if (grain === 'day') {
      key = d.toISOString().slice(0, 10);
    } else if (grain === 'week') {
      const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const monday = new Date(day);
      const weekday = (day.getUTCDay() + 6) % 7;
      monday.setUTCDate(day.getUTCDate() - weekday);
      key = monday.toISOString().slice(0, 10);
    } else {
      key = d.toISOString().slice(0, 7);
    }
    map.set(key, (map.get(key) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, count]) => ({ key, count }));
}
