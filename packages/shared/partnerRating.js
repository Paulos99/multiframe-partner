/**
 * Рейтинг партнёрских компаний за период и сигналы «кому позвонить».
 * Права здесь не проверяются: вызывающий код отдаёт уже разрешённые комнаты и события.
 * Пороги те же, что у сводки сети (`SUMMARY_LIMITS` в periodSummary.js):
 * 14 дней без входа, 5 комнат для конверсии, 5 п. п. — «без изменений».
 *
 * Договор — комната на монтаже или закрытая без отказа.
 * м² и сумма — по договорам, чья дата попала в период.
 * Конверсия — среди комнат, замер которых попал в период, сколько дошло до договора к концу периода.
 * Обучение — доля сотрудников с подходом тренажёра или открытым материалом, на сегодня.
 */

import { isRefused } from './refusal.js';
import { SUMMARY_LIMITS, plural, previousRange } from './periodSummary.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const RANK = { draft: 0, measured: 1, quote_sent: 2, install: 3, closed: 4 };

export const PARTNER_RATING_SORTS = ['name', 'city', 'areaM2', 'sumRub', 'conversionPct', 'trainedPct', 'lastActivityAt'];

function ms(iso) {
  const t = Date.parse(String(iso || ''));
  return Number.isNaN(t) ? null : t;
}

function inRange(iso, from, to) {
  const t = ms(iso);
  if (t == null) return false;
  if (from && t < Date.parse(from)) return false;
  if (to && t > Date.parse(to)) return false;
  return true;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function firstTo(room, target) {
  const hist = Array.isArray(room?.history) ? room.history : [];
  const hits = hist
    .filter((h) => h && h.action === 'status' && new RegExp(`→${target}$`).test(String(h.detail || '')))
    .map((h) => h.at)
    .filter(Boolean)
    .sort();
  if (hits.length) return hits[0];
  const created = hist.find((h) => h && h.action === 'create' && String(h.detail || '') === target);
  return created?.at || null;
}

/** Как roomClosedAt в сводке: момент закрытия, иначе последнее изменение. */
function closedAt(room) {
  const hist = Array.isArray(room?.history) ? room.history : [];
  const close = hist
    .filter((h) => h && h.action === 'status' && /→closed$/.test(String(h.detail || '')))
    .map((h) => h.at)
    .filter(Boolean)
    .sort()
    .pop();
  return close || room?.updatedAt || null;
}

function isDeal(room) {
  if (!room) return false;
  if (room.status === 'install') return true;
  return room.status === 'closed' && !isRefused(room);
}

function dealAt(room) {
  if (!isDeal(room)) return null;
  if (room.status === 'closed') return closedAt(room);
  return firstTo(room, 'install') || room.updatedAt || room.createdAt || null;
}

function measureAt(room) {
  const rank = RANK[String(room?.status || '')] ?? -1;
  if (rank < RANK.measured) return null;
  return firstTo(room, 'measured') || room.createdAt || room.updatedAt || null;
}

function pct(part, whole) {
  if (!whole) return null;
  return Math.round((part / whole) * 100);
}

function consider(best, iso, nowMs) {
  const t = ms(iso);
  if (t == null || t > nowMs) return best;
  if (best == null || t > best) return t;
  return best;
}

function metricsOf(rooms, from, to) {
  let area = 0;
  let sum = 0;
  let measured = 0;
  let contracts = 0;
  let newRooms = 0;
  const end = to ? Date.parse(to) : null;
  for (const room of rooms) {
    if (!room) continue;
    if (inRange(room.createdAt, from, to)) newRooms += 1;
    const measuredAt = measureAt(room);
    if (measuredAt && inRange(measuredAt, from, to)) {
      measured += 1;
      const dealMs = ms(dealAt(room));
      if (isDeal(room) && dealMs != null && (end == null || dealMs <= end)) contracts += 1;
    }
    const deal = dealAt(room);
    if (deal && inRange(deal, from, to)) {
      area += num(room.room?.areaM2);
      sum += num(room.estimate?.totalCost);
    }
  }
  return {
    areaM2: round1(area),
    sumRub: Math.round(sum),
    measured,
    contracts,
    conversionPct: pct(contracts, measured),
    newRooms,
  };
}

function lifetime(rooms) {
  let measured = 0;
  let contracts = 0;
  for (const room of rooms) {
    if (measureAt(room)) measured += 1;
    if (isDeal(room)) contracts += 1;
  }
  return { measured, contracts };
}

/** Вход из журнала авторизации или из события аналитики «login» — что позже. */
function latestLogin(explicit, events, nowMs) {
  let best = null;
  const explicitMs = ms(explicit);
  if (explicitMs != null && explicitMs <= nowMs) best = explicitMs;
  for (const event of events || []) {
    if (event?.action !== 'login') continue;
    const t = ms(event.at);
    if (t == null || t > nowMs) continue;
    if (best == null || t > best) best = t;
  }
  return best == null ? null : new Date(best).toISOString();
}

function activityOf(rooms, events, login, trainingLast, nowMs) {
  let best = null;
  best = consider(best, login, nowMs);
  best = consider(best, trainingLast, nowMs);
  for (const event of events) best = consider(best, event?.at, nowMs);
  for (const room of rooms) {
    best = consider(best, room?.updatedAt, nowMs);
    best = consider(best, room?.createdAt, nowMs);
    for (const entry of Array.isArray(room?.history) ? room.history : []) best = consider(best, entry?.at, nowMs);
  }
  return best == null ? null : new Date(best).toISOString();
}

/** Сортировка строк рейтинга. Пустые значения всегда в конце. */
export function sortPartnerRows(rows, key, dir) {
  const sign = dir === 'asc' ? 1 : -1;
  const list = [...(rows || [])];
  list.sort((a, b) => {
    const av = a?.[key];
    const bv = b?.[key];
    const aNil = av == null || av === '';
    const bNil = bv == null || bv === '';
    if (aNil && bNil) return String(a?.name || '').localeCompare(String(b?.name || ''), 'ru');
    if (aNil) return 1;
    if (bNil) return -1;
    if (key === 'name' || key === 'city') return sign * String(av).localeCompare(String(bv), 'ru');
    if (key === 'lastActivityAt') {
      const delta = Date.parse(av) - Date.parse(bv);
      if (delta === 0) return String(a.name).localeCompare(String(b.name), 'ru');
      return sign * delta;
    }
    if (av === bv) return String(a.name).localeCompare(String(b.name), 'ru');
    return sign * (Number(av) - Number(bv));
  });
  return list;
}

/**
 * @param {{
 *   orgs?: Array<{ id: string, name?: string, city?: string, createdAt?: string|null }>,
 *   rooms?: object[],
 *   events?: object[],
 *   training?: Record<string, { staffTotal: number, passed: number, lastActivityAt?: string|null }|null>,
 *   logins?: Record<string, string|null>,
 *   from?: string|null,
 *   to?: string|null,
 *   now?: number|string,
 * }} input
 */
export function buildPartnerRating({
  orgs = [],
  rooms = [],
  events = [],
  training = {},
  logins = {},
  from = null,
  to = null,
  now = Date.now(),
} = {}) {
  const nowMs = typeof now === 'number' ? now : ms(now) ?? Date.now();
  const limits = SUMMARY_LIMITS;
  const prevRange = previousRange(from, to);
  const rows = [];
  const calls = [];

  for (const org of orgs || []) {
    if (!org?.id) continue;
    const orgRooms = (rooms || []).filter((room) => room && room.orgId === org.id);
    const orgEvents = (events || []).filter((event) => event && event.orgId === org.id);
    const current = metricsOf(orgRooms, from, to);
    const previous = prevRange ? metricsOf(orgRooms, prevRange.from, prevRange.to) : null;
    const life = lifetime(orgRooms);
    const train = training ? training[org.id] : null;
    const knownTrain = Boolean(train && typeof train.staffTotal === 'number' && typeof train.passed === 'number');
    const trainedPct = knownTrain && train.staffTotal > 0 ? Math.round((train.passed / train.staffTotal) * 100) : null;
    const loginAt = latestLogin(logins ? logins[org.id] || null : null, orgEvents, nowMs);
    const lastActivityAt = activityOf(orgRooms, orgEvents, loginAt, knownTrain ? train.lastActivityAt || null : null, nowMs);
    const row = {
      orgId: org.id,
      name: org.name || org.id,
      city: org.city || '',
      areaM2: current.areaM2,
      sumRub: current.sumRub,
      measured: current.measured,
      contracts: current.contracts,
      conversionPct: current.conversionPct,
      passed: knownTrain ? train.passed : null,
      staffTotal: knownTrain ? train.staffTotal : null,
      trainedPct,
      lastActivityAt,
    };
    rows.push(row);

    const reasons = [];
    const loginMs = ms(loginAt);
    if (loginMs == null) {
      reasons.push('Ни разу не заходил');
    } else {
      const days = Math.floor((nowMs - loginMs) / DAY_MS);
      if (days >= limits.inactiveDays) {
        reasons.push(`Не заходил ${days} ${plural(days, ['день', 'дня', 'дней'])}`);
      }
    }
    const bornInPeriod = Boolean(from && org.createdAt && inRange(org.createdAt, from, to));
    if (from && !bornInPeriod && current.newRooms === 0) reasons.push('За период нет новых комнат');
    if (knownTrain && train.passed === 0 && life.contracts === 0 && life.measured < limits.minRooms) {
      reasons.push('Застрял на старте: обучение и тренажёр никто не прошёл');
    }
    if (
      previous &&
      current.measured >= limits.minRooms &&
      previous.measured >= limits.minRooms &&
      current.conversionPct != null &&
      previous.conversionPct != null &&
      previous.conversionPct - current.conversionPct >= limits.flatPct
    ) {
      reasons.push(
        `Конверсия из замера в договор просела: было ${previous.conversionPct}%, стало ${current.conversionPct}%`,
      );
    }
    if (reasons.length) calls.push({ orgId: org.id, name: row.name, city: row.city, reasons });
  }

  calls.sort((a, b) => b.reasons.length - a.reasons.length || a.name.localeCompare(b.name, 'ru'));
  return { rows: sortPartnerRows(rows, 'areaM2', 'desc'), calls };
}
