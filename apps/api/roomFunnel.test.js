import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupJourneySteps } from '../../packages/shared/clientJourney.js';
import { closedOutcomeRates } from '../../packages/shared/refusal.js';
import { buildPeriodSummary, periodMetrics } from '../../packages/shared/periodSummary.js';
import { summarizeCompanyTraining, summarizeUserTraining, normalizeTrainingAttempt } from '../../packages/shared/trainingStats.js';
import {
  activeStaffIds,
  buildNetworkSignals,
  companyActivity,
  computeRoomFunnel,
  fieldWeekSummary,
  formatShift,
  funnelPercent,
  moneySnapshot,
  reachedInstallRate,
  resultsTotal,
  roomFunnelStage,
  roomReachedInstall,
  roomVolume,
  scopeForSales,
  seriesGrain,
  tileAreaBreakdown,
} from '../../packages/shared/roomFunnel.js';

const FROM = '2026-11-01T00:00:00.000Z';
const TO = '2026-11-30T23:59:59.000Z';

function room(partial) {
  return {
    id: 'r',
    orgId: 'org',
    status: 'draft',
    createdAt: '2026-11-02T10:00:00.000Z',
    updatedAt: '2026-11-02T10:00:00.000Z',
    createdBy: 'owner',
    room: { areaM2: 10 },
    ...partial,
  };
}

describe('воронка по комнатам', () => {
  it('шапка «Замер и КП» берёт первый непустой шаг, а не null у назначения', () => {
    const steps = [
      { id: 'created', label: 'Комната', count: 4, fromPrevPct: '100%' },
      { id: 'pm_open', label: 'Проблемомер', count: 4, fromPrevPct: '100%' },
      { id: 'survey_done', label: 'Опрос', count: 4, fromPrevPct: '100%' },
      { id: 'pm_result', label: 'Результат', count: 4, fromPrevPct: '100%' },
      { id: 'panel_view', label: 'Панель', count: 4, fromPrevPct: '100%' },
      { id: 'calc_open', label: 'Калькулятор', count: 4, fromPrevPct: '100%' },
      { id: 'calc_input', label: 'Параметры', count: 4, fromPrevPct: '100%' },
      { id: 'calc_done', label: 'Расчёт', count: 4, fromPrevPct: '100%' },
      { id: 'pdf', label: 'PDF', count: 4, fromPrevPct: '100%' },
      { id: 'share', label: 'Поделился', count: 0, fromPrevPct: '0%' },
      { id: 'offer', label: 'Предложение', count: 3, fromPrevPct: '75%' },
      { id: 'client_agreed', label: 'Согласие', count: 2, fromPrevPct: '67%' },
      { id: 'assign_measure', label: 'Назначил замер', count: null, fromPrevPct: 'нет данных' },
      { id: 'measured', label: 'Замер проведён', count: 3, fromPrevPct: '100%' },
      { id: 'quote', label: 'КП', count: 2, fromPrevPct: '67%' },
      { id: 'quote_accepted', label: 'Принял', count: 1, fromPrevPct: '50%' },
      { id: 'install_assigned', label: 'Монтаж', count: 1, fromPrevPct: '100%' },
      { id: 'install_done', label: 'Выполнен', count: 1, fromPrevPct: '100%' },
      { id: 'completed', label: 'Завершено', count: 1, fromPrevPct: '100%' },
      { id: 'refusal', label: 'Отказ', count: 0, fromPrevPct: '—' },
    ];
    const { groups } = groupJourneySteps(steps);
    const measure = groups.find((group) => group.id === 'measure_quote');
    assert.equal(measure.count, 3);
    assert.notEqual(measure.count, null);
    assert.notEqual(measure.fromPrevPct, 'нет данных');
  });

  it('одна воронка по комнатам: этапы не растут и процент без потолка', () => {
    const rooms = [
      room({ id: 'a', status: 'draft' }),
      room({ id: 'b', status: 'draft', room: { areaM2: 12, answers: { q: 1 } } }),
      room({ id: 'c', status: 'quote_sent', room: { areaM2: 8, answers: { q: 1 } }, estimate: { panels: 4, totalCost: 100 } }),
      room({ id: 'd', status: 'install', estimate: { panels: 2, totalCost: 50 } }),
      room({ id: 'e', status: 'closed', refusal: null, estimate: { totalCost: 80 } }),
      room({
        id: 'f',
        status: 'closed',
        refusal: { reasonKey: 'price_too_high', at: '2026-11-10T00:00:00.000Z' },
        history: [{ action: 'status', detail: 'quote_sent→install', at: '2026-11-08T00:00:00.000Z' }],
      }),
      room({ id: 'old', createdAt: '2026-01-01T00:00:00.000Z', status: 'closed' }),
    ];
    const funnel = computeRoomFunnel({ rooms, from: FROM, to: TO });
    const counts = funnel.stages.map((stage) => stage.count);
    assert.deepEqual(funnel.stages.map((stage) => stage.id), ['room', 'problemomer', 'calc', 'quote', 'install', 'completed']);
    assert.equal(counts[0], 6);
    for (let i = 1; i < counts.length; i += 1) assert.ok(counts[i] <= counts[i - 1], counts.join(','));
    assert.equal(funnel.stages[5].count, 1);
    assert.equal(funnel.stages[4].count, 3);
    const raw = funnelPercent(8, 1);
    assert.equal(raw, 800);
    assert.ok(funnel.stages.every((stage, index) => index === 0 || stage.fromPrevPct == null || stage.fromPrevPct <= 100));
    assert.match(funnel.sentence, /теряем/);
  });

  it('сводка и путь клиента берут одну функцию', () => {
    const rooms = [
      room({ id: 'a', status: 'quote_sent', estimate: { totalCost: 10 } }),
      room({ id: 'b', status: 'closed' }),
    ];
    const events = [{ tool: 'problemomer', action: 'result', at: '2026-11-03T00:00:00.000Z', sessionId: 's' }];
    const funnel = computeRoomFunnel({ rooms, events, from: FROM, to: TO });
    const metrics = periodMetrics({ rooms, events, from: FROM, to: TO });
    assert.deepEqual(
      metrics.stages.map((stage) => stage.count),
      funnel.stages.map((stage) => stage.count),
    );
    const summary = buildPeriodSummary({ rooms, events, from: FROM, to: TO });
    assert.deepEqual(
      summary.current.stages.map((stage) => stage.count),
      funnel.stages.map((stage) => stage.count),
    );
  });

  it('результатов всего = сумма плиток, средняя м² по комнатам', () => {
    const totals = resultsTotal(4, 7);
    assert.equal(totals.total, 11);
    assert.equal(totals.caption, '= 4 Проблемомер + 7 расчётов');
    const volume = roomVolume(
      [
        room({ id: 'a', room: { areaM2: 10 } }),
        room({ id: 'b', room: { areaM2: 20 } }),
        room({ id: 'c', room: { areaM2: 0 } }),
      ],
      { from: FROM, to: TO },
    );
    assert.equal(volume.areaM2Avg, 15);
    assert.equal(volume.rooms, 3);
  });

  it('дошли до монтажа — это не «закрыто без отказа»', () => {
    const rooms = [
      room({ id: 'a', status: 'install' }),
      room({ id: 'b', status: 'closed', refusal: null }),
      room({ id: 'c', status: 'closed', refusal: { reasonKey: 'not_needed', at: '2026-11-04T00:00:00.000Z' } }),
      room({ id: 'd', status: 'quote_sent' }),
    ];
    const rate = reachedInstallRate(rooms, { from: FROM, to: TO });
    assert.equal(rate.rooms, 4);
    assert.equal(rate.reached, 2);
    assert.equal(rate.pct, 50);
    assert.equal(roomReachedInstall(rooms[2]), false);
    assert.equal(roomFunnelStage(rooms[0]), 4);
  });

  it('комната без даты закрытия не попадает ни в один период', () => {
    const undated = { id: 'x', status: 'closed', updatedAt: '', refusal: null, history: [] };
    const dated = {
      id: 'y',
      status: 'closed',
      updatedAt: '2026-11-05T00:00:00.000Z',
      refusal: null,
    };
    const october = closedOutcomeRates([undated, dated], { from: '2026-10-01T00:00:00.000Z', to: '2026-10-31T23:59:59.000Z' });
    const november = closedOutcomeRates([undated, dated], { from: FROM, to: TO });
    assert.equal(october.closed, 0);
    assert.equal(november.closed, 1);
  });

  it('активность компании считается по комнатам и входам, сегодняшняя не «без активности»', () => {
    const now = Date.parse('2026-11-20T12:00:00.000Z');
    const orgs = [
      { id: 'live', name: 'Живая' },
      { id: 'quiet', name: 'Тихая' },
      { id: 'login', name: 'Вход' },
    ];
    const rooms = [
      room({ id: '1', orgId: 'live', updatedAt: '2026-11-20T08:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' }),
    ];
    const events = [{ orgId: 'login', action: 'login', at: '2026-11-20T09:00:00.000Z', userId: 'u1' }];
    const past = companyActivity({
      orgs,
      rooms,
      events,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.000Z',
      now,
    });
    assert.ok(past.activeOrgIds.includes('live'));
    assert.ok(past.activeOrgIds.includes('login'));
    assert.deepEqual(past.inactive.map((row) => row.orgId), ['quiet']);
    const users = [
      { id: 'u1', role: 'sales' },
      { id: 'u2', role: 'measurer' },
    ];
    const staff = activeStaffIds({
      users,
      rooms: [room({ id: '2', createdBy: 'u2', assignedTo: 'u2' })],
      events,
      from: FROM,
      to: TO,
      now,
    });
    assert.ok(staff.includes('u1'));
    assert.ok(staff.includes('u2'));
  });

  it('детализация площади совпадает с плиткой и не плодит лишнюю комнату', () => {
    const rooms = [room({ id: 'a', room: { areaM2: 10 } }), room({ id: 'b', room: { areaM2: 15 } })];
    const events = [
      { id: 'e1', action: 'result', at: '2026-11-03T00:00:00.000Z', object: { objectId: 'a', areaM2: 10 } },
      { id: 'e2', action: 'calc_done', at: '2026-11-04T00:00:00.000Z', object: { objectId: 'a', areaM2: 10 } },
      { id: 'e3', action: 'calc_done', at: '2026-11-05T00:00:00.000Z', object: { objectId: 'b', areaM2: 15 } },
    ];
    const tile = events.reduce((sum, event) => sum + event.object.areaM2, 0);
    const detail = tileAreaBreakdown(events, rooms, { from: FROM, to: TO });
    assert.equal(detail.areaM2, tile);
    assert.equal(detail.roomCount, 2);
    assert.equal(detail.rows.length, 2);
  });

  it('сдвиг стрелкой в процентах и в пунктах', () => {
    assert.equal(formatShift(120, 100).text, '▲ 20%');
    assert.equal(formatShift(80, 100).text, '▼ 20%');
    assert.equal(formatShift(40, 50, { points: true }).text, '▼ 10 п.п.');
    assert.equal(formatShift(10, 10).dir, 'flat');
  });

  it('неделя на графике — по дням, длинный период — по месяцам', () => {
    assert.equal(seriesGrain('2026-11-01T00:00:00.000Z', '2026-11-07T00:00:00.000Z'), 'day');
    assert.equal(seriesGrain('2026-10-01T00:00:00.000Z', '2026-11-15T00:00:00.000Z'), 'week');
    assert.equal(seriesGrain('2026-11-01T00:00:00.000Z', '2026-11-30T00:00:00.000Z'), 'week');
    assert.equal(seriesGrain('2026-01-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z'), 'month');
  });

  it('менеджер не получает комнаты и события коллег', () => {
    const sales = { id: 's1', login: 's1', role: 'sales' };
    const scoped = scopeForSales(sales, {
      rooms: [room({ id: 'mine', createdBy: 's1' }), room({ id: 'other', createdBy: 's2', assignedTo: 's2' })],
      events: [
        { userId: 's1', action: 'result', at: '2026-11-02T00:00:00.000Z' },
        { userId: 's2', action: 'result', at: '2026-11-02T00:00:00.000Z' },
      ],
      users: [
        { id: 's1', role: 'sales' },
        { id: 's2', role: 'sales' },
      ],
    });
    assert.deepEqual(scoped.rooms.map((item) => item.id), ['mine']);
    assert.equal(scoped.events.length, 1);
    assert.deepEqual(scoped.users.map((item) => item.id), ['s1']);
  });

  it('сигналы сети не смешивают отказ, обучение, застой и хороший пример', () => {
    const signals = buildNetworkSignals({
      orgs: [{ id: 'o', name: 'Север' }],
      rooms: [
        room({ id: '1', orgId: 'o', status: 'closed', refusal: { reasonKey: 'price_too_high', at: '2026-11-05T00:00:00.000Z' } }),
        room({ id: '2', orgId: 'o', status: 'closed', refusal: { reasonKey: 'not_needed', at: '2026-11-06T00:00:00.000Z' } }),
        room({ id: '3', orgId: 'o', status: 'closed', refusal: { reasonKey: 'price_too_high', at: '2026-11-07T00:00:00.000Z' } }),
      ],
      training: { o: { staffTotal: 4, passed: 1 } },
      from: FROM,
      to: TO,
      now: Date.parse('2026-11-20T00:00:00.000Z'),
    });
    assert.ok(signals.some((row) => row.title === 'Высокая доля отказов'));
    assert.ok(signals.some((row) => row.title === 'Отстают в обучении'));
    assert.equal(signals.some((row) => row.title === 'Кому позвонить'), false);
  });

  it('итоги недели замерщика и монтажника', () => {
    const now = Date.parse('2026-11-10T12:00:00.000Z');
    const measurer = fieldWeekSummary(
      [
        room({
          id: 'm',
          assignedTo: 'meas',
          status: 'measured',
          createdAt: '2026-11-08T00:00:00.000Z',
          updatedAt: '2026-11-09T00:00:00.000Z',
        }),
      ],
      { userId: 'meas', role: 'measurer', now },
    );
    assert.equal(measurer.measures, 1);
    assert.ok(measurer.avgDays >= 1);
    const crew = fieldWeekSummary(
      [
        room({
          id: 'c',
          assignedTo: 'crew',
          status: 'install',
          updatedAt: '2026-11-09T00:00:00.000Z',
          photoCounts: { before: 0, progress: 1, after: 0 },
        }),
      ],
      { userId: 'crew', role: 'crew', now },
    );
    assert.equal(crew.installs, 1);
    assert.equal(crew.photos, 1);
  });

  it('деньги периода: завершено и срок сделки', () => {
    const snap = moneySnapshot(
      [
        room({
          id: 'ok',
          status: 'closed',
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-11T00:00:00.000Z',
          estimate: { totalCost: 1000 },
          room: { areaM2: 12 },
          history: [{ action: 'status', detail: 'install→closed', at: '2026-11-11T00:00:00.000Z' }],
        }),
        room({ id: 'pipe', status: 'install', estimate: { totalCost: 400 } }),
      ],
      { from: FROM, to: TO },
    );
    assert.equal(snap.completedRub, 1000);
    assert.equal(snap.completedRooms, 1);
    assert.equal(snap.pipelineRub, 400);
    assert.equal(snap.avgCycleDays, 10);
  });
});

describe('обучение: прошли и попробовали', () => {
  it('прошли — уровень от 75%, попробовали — был хотя бы один подход', () => {
    const now = Date.parse('2026-11-20T00:00:00.000Z');
    const passed = summarizeUserTraining([
      normalizeTrainingAttempt(
        {
          id: 'a',
          mode: 'objection',
          scheme: 2,
          finishedAt: new Date(now - 1000).toISOString(),
          firstTryCorrect: 0.9,
          count: 4,
          total: 4,
          passed: true,
        },
        now,
      ),
    ]);
    const tried = summarizeUserTraining([
      normalizeTrainingAttempt(
        {
          id: 'b',
          mode: 'objection',
          scheme: 2,
          finishedAt: new Date(now - 1000).toISOString(),
          firstTryCorrect: 0.4,
          count: 4,
          total: 2,
          passed: false,
        },
        now,
      ),
    ]);
    const none = summarizeUserTraining([]);
    const company = summarizeCompanyTraining([passed, tried, none], now);
    assert.equal(company.tried, 2);
    assert.equal(company.passed, 1);
    assert.equal(company.trained, company.tried);
  });
});
