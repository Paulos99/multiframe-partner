import assert from 'node:assert/strict';
import test from 'node:test';
import { SUMMARY_LIMITS } from '../../packages/shared/periodSummary.js';
import { buildPartnerRating, sortPartnerRows } from '../../packages/shared/partnerRating.js';
import { emptyTrainingDoc, trainingProgress } from '../../packages/shared/trainingService.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-11-09T12:00:00.000Z');
const FROM = new Date(NOW - 7 * DAY).toISOString();
const TO = new Date(NOW).toISOString();
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();

function room(id, orgId, status, { area = 10, total = 1000, createdDays = 2, dealDays = 1, refusal = false } = {}) {
  const createdAt = iso(createdDays);
  const updatedAt = iso(dealDays);
  return {
    id,
    orgId,
    status,
    createdAt,
    updatedAt,
    room: { areaM2: area },
    estimate: { totalCost: total },
    refusal: refusal ? { reasonKey: 'price_too_high', comment: '', at: updatedAt } : null,
    history: [],
  };
}

const orgs = [
  { id: 'org_a', name: 'Потолки А', city: 'Москва', createdAt: iso(40) },
  { id: 'org_b', name: 'Потолки Б', city: 'Казань', createdAt: iso(40) },
];

const quietTraining = {
  org_a: { staffTotal: 2, passed: 2, lastActivityAt: iso(1) },
  org_b: { staffTotal: 2, passed: 2, lastActivityAt: iso(1) },
};

test('договор и закрытая комната дают метры и сумму, отказ и КП — нет', () => {
  const rooms = [
    room('deal', 'org_a', 'install', { area: 10, total: 50000, createdDays: 3, dealDays: 2 }),
    room('done', 'org_a', 'closed', { area: 18, total: 100000, createdDays: 4, dealDays: 1 }),
    room('no', 'org_a', 'closed', { area: 14, total: 900000, createdDays: 4, dealDays: 1, refusal: true }),
    room('quote', 'org_a', 'quote_sent', { area: 30, total: 800000, createdDays: 2, dealDays: 1 }),
    room('old', 'org_a', 'closed', { area: 40, total: 700000, createdDays: 20, dealDays: 15 }),
    room('other', 'org_b', 'closed', { area: 99, total: 999000, createdDays: 2, dealDays: 1 }),
  ];
  const { rows } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms,
    training: quietTraining,
    logins: { org_a: iso(1) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].orgId, 'org_a');
  assert.equal(rows[0].areaM2, 28);
  assert.equal(rows[0].sumRub, 150000);
  assert.equal(rows[0].measured, 4);
  assert.equal(rows[0].contracts, 2);
  assert.equal(rows[0].conversionPct, 50);
});

test('конверсия пустая, если за период не было замеров', () => {
  const { rows } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [room('draft', 'org_a', 'draft', { createdDays: 1 })],
    training: quietTraining,
    logins: { org_a: iso(0) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.equal(rows[0].conversionPct, null);
  assert.equal(rows[0].measured, 0);
  assert.equal(rows[0].contracts, 0);
});

test('чужие комнаты не попадают в строку компании', () => {
  const { rows } = buildPartnerRating({
    orgs,
    rooms: [
      room('a', 'org_a', 'closed', { area: 12, total: 30000, dealDays: 1 }),
      room('b', 'org_b', 'closed', { area: 99, total: 999000, dealDays: 1 }),
    ],
    training: quietTraining,
    logins: { org_a: iso(0), org_b: iso(0) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  const a = rows.find((row) => row.orgId === 'org_a');
  assert.equal(a.areaM2, 12);
  assert.equal(a.sumRub, 30000);
});

test('сигналы: молчание, пустой период, старт без обучения, просадка конверсии', () => {
  const current = [];
  const previous = [];
  for (let i = 0; i < 5; i += 1) {
    current.push(room(`c${i}`, 'org_a', i === 0 ? 'closed' : 'measured', { createdDays: 2, dealDays: 1 }));
    previous.push(room(`p${i}`, 'org_a', 'closed', { createdDays: 10, dealDays: 10 }));
  }
  const { calls } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [...current, ...previous],
    training: { org_a: { staffTotal: 3, passed: 3, lastActivityAt: iso(1) } },
    logins: { org_a: iso(SUMMARY_LIMITS.inactiveDays + 6) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.equal(calls.length, 1);
  const text = calls[0].reasons.join('\n');
  assert.match(text, /Не заходил \d+ дн/);
  assert.match(text, /Конверсия из замера в договор просела: было 100%, стало 20%/);
  assert.doesNotMatch(text, /нет новых комнат/);
  assert.doesNotMatch(text, /Застрял на старте/);
});

test('ровная конверсия и свежий вход сигналов не дают', () => {
  const rooms = [];
  for (let i = 0; i < 5; i += 1) {
    rooms.push(room(`c${i}`, 'org_a', 'closed', { createdDays: 2, dealDays: 1 }));
    rooms.push(room(`p${i}`, 'org_a', 'closed', { createdDays: 10, dealDays: 10 }));
  }
  const { calls } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms,
    training: quietTraining,
    logins: { org_a: iso(1) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.deepEqual(calls, []);
});

test('мало замеров — про конверсию молчим', () => {
  const { calls } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [
      room('c', 'org_a', 'measured', { createdDays: 1 }),
      room('p', 'org_a', 'closed', { createdDays: 10, dealDays: 10 }),
    ],
    training: quietTraining,
    logins: { org_a: iso(0) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.ok(!calls.some((call) => call.reasons.some((reason) => reason.includes('Конверсия'))));
});

test('ни разу не входил, нет комнат у давней компании, застрял на старте', () => {
  const { calls } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [],
    training: { org_a: { staffTotal: 2, passed: 0, lastActivityAt: null } },
    logins: {},
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.deepEqual(calls[0].reasons, [
    'Ни разу не заходил',
    'За период нет новых комнат',
    'Застрял на старте: обучение и тренажёр никто не прошёл',
  ]);
});

test('новая компания без комнат не получает сигнал «нет новых комнат»', () => {
  const { calls } = buildPartnerRating({
    orgs: [{ ...orgs[0], createdAt: iso(1) }],
    rooms: [],
    training: { org_a: { staffTotal: 1, passed: 0, lastActivityAt: null } },
    logins: { org_a: iso(0) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.deepEqual(calls[0].reasons, ['Застрял на старте: обучение и тренажёр никто не прошёл']);
});

test('за всё время сигнал «нет новых комнат» не ставится', () => {
  const { calls } = buildPartnerRating({
    orgs,
    rooms: [],
    training: { org_a: { staffTotal: 1, passed: 1, lastActivityAt: null }, org_b: { staffTotal: 1, passed: 1, lastActivityAt: null } },
    logins: { org_a: iso(0), org_b: iso(0) },
    from: null,
    to: null,
    now: NOW,
  });
  assert.deepEqual(calls, []);
});

test('договор снимает сигнал «застрял на старте», даже если обучение пустое', () => {
  const { calls } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [room('deal', 'org_a', 'install', { createdDays: 2, dealDays: 1 })],
    training: { org_a: { staffTotal: 2, passed: 0, lastActivityAt: null } },
    logins: { org_a: iso(0) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.ok(!calls.some((call) => call.reasons.some((reason) => reason.includes('Застрял'))));
});

test('неизвестное обучение не объявляет компанию застрявшей', () => {
  const { rows, calls } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [],
    training: { org_a: null },
    logins: { org_a: iso(0) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.equal(rows[0].trainedPct, null);
  assert.ok(!calls.some((call) => call.reasons.some((reason) => reason.includes('Застрял'))));
});

test('доля обучения: один из двоих — 50%', () => {
  const { rows } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [],
    training: { org_a: { staffTotal: 2, passed: 1, lastActivityAt: iso(3) } },
    logins: { org_a: iso(0) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.equal(rows[0].trainedPct, 50);
  assert.equal(rows[0].passed, 1);
  assert.equal(rows[0].staffTotal, 2);
});

test('вход из события аналитики считается, даже если журнала авторизации нет', () => {
  const fresh = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [],
    events: [{ id: 'e', orgId: 'org_a', at: iso(1), action: 'login' }],
    training: quietTraining,
    logins: {},
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.ok(!fresh.calls.some((call) => call.reasons.some((reason) => reason.includes('заходил'))));

  const stale = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [],
    events: [{ id: 'e', orgId: 'org_a', at: iso(SUMMARY_LIMITS.inactiveDays + 3), action: 'login' }],
    training: quietTraining,
    logins: {},
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.match(stale.calls[0].reasons.join('\n'), /Не заходил/);
});

test('последняя активность — самая свежая из входа, события и обучения', () => {
  const { rows } = buildPartnerRating({
    orgs: [orgs[0]],
    rooms: [room('r', 'org_a', 'draft', { createdDays: 5 })],
    events: [{ id: 'e', orgId: 'org_a', at: iso(2), action: 'login' }],
    training: { org_a: { staffTotal: 1, passed: 1, lastActivityAt: iso(4) } },
    logins: { org_a: iso(1) },
    from: FROM,
    to: TO,
    now: NOW,
  });
  assert.equal(rows[0].lastActivityAt, iso(1));
});

test('сортировка по городу оставляет пустой город в конце', () => {
  const rows = [
    { orgId: 'a', name: 'Альфа', city: '' },
    { orgId: 'b', name: 'Бета', city: 'Ярославль' },
    { orgId: 'c', name: 'Гамма', city: 'Казань' },
  ];
  assert.deepEqual(sortPartnerRows(rows, 'city', 'asc').map((row) => row.orgId), ['c', 'b', 'a']);
  assert.deepEqual(sortPartnerRows(rows, 'city', 'desc').map((row) => row.orgId), ['b', 'c', 'a']);
});

test('сортировка по любому столбцу, пустые значения в конце', () => {
  const rows = [
    { orgId: 'a', name: 'Бета', areaM2: 1, sumRub: 10, conversionPct: null, trainedPct: 0, lastActivityAt: null },
    { orgId: 'b', name: 'Альфа', areaM2: 5, sumRub: 2, conversionPct: 10, trainedPct: 80, lastActivityAt: iso(1) },
  ];
  assert.deepEqual(sortPartnerRows(rows, 'name', 'asc').map((row) => row.name), ['Альфа', 'Бета']);
  assert.deepEqual(sortPartnerRows(rows, 'areaM2', 'desc').map((row) => row.orgId), ['b', 'a']);
  assert.deepEqual(sortPartnerRows(rows, 'sumRub', 'asc').map((row) => row.orgId), ['b', 'a']);
  assert.deepEqual(sortPartnerRows(rows, 'conversionPct', 'desc').map((row) => row.orgId), ['b', 'a']);
  assert.deepEqual(sortPartnerRows(rows, 'trainedPct', 'asc').map((row) => row.orgId), ['a', 'b']);
  assert.deepEqual(sortPartnerRows(rows, 'lastActivityAt', 'desc').map((row) => row.orgId), ['b', 'a']);
});

test('материал без тренажёра тоже считается прохождением', () => {
  const progress = trainingProgress(
    [
      { id: 'a', login: 'a', orgId: 'o' },
      { id: 'b', login: 'b', orgId: 'o' },
    ],
    {
      version: 1,
      users: {
        a: { attempts: [], materials: [{ id: 'm1', materialId: 'mat', title: 'Монтаж', at: iso(1) }] },
        b: { attempts: [], materials: [] },
      },
    },
    NOW,
  );
  assert.equal(progress.staffTotal, 2);
  assert.equal(progress.passed, 1);
  assert.equal(progress.lastActivityAt, iso(1));
});

test('демо-компания получает показательное обучение без записей в журнале', () => {
  const progress = trainingProgress([{ id: 'u', login: 'sales1', orgId: 'org_demo' }], emptyTrainingDoc(), NOW);
  assert.equal(progress.staffTotal, 1);
  assert.equal(progress.passed, 1);
});
