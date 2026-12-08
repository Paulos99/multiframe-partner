import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptServerEvents,
  analyticsStaffTotal,
  applyDashboardProbe,
  shownTileNumbers,
  type AnalyticsTileModel,
  type DashboardProbe,
} from './analytics';

const local = {
  events: [{ id: 'local', at: '2026-10-15T12:00:00.000Z', orgId: 'org_demo' }],
  objects: [{ id: 'room' }],
  projects: [],
  users: [],
  kpi: { panels: 5206, areaM2: 2403 },
  source: 'local',
  from: '2026-10-01T00:00:00.000Z',
  to: '2026-10-27T23:59:59.000Z',
  dash: { kpi: { panels: 5206, areaM2: 2403 } },
} as unknown as AnalyticsTileModel;

function http(status: number, body: unknown): DashboardProbe {
  return { kind: 'http', status, body };
}

test('пустое тело, 401, 404, 500 и сеть не подменяют локальные плитки', () => {
  const probes: DashboardProbe[] = [
    http(200, null),
    http(200, {}),
    http(401, { message: 'unauthorized' }),
    http(404, { message: 'missing' }),
    http(500, {}),
    { kind: 'network' },
    { kind: 'no-api' },
  ];
  for (const probe of probes) {
    assert.equal(acceptServerEvents(probe, false), false);
    assert.equal(applyDashboardProbe(local, probe, { preferLocal: false, orgId: 'org_demo', mode: 'partner' }), local);
  }
});

test('демо-режим оставляет локальный объект, даже если сервер прислал события', () => {
  const probe = http(200, {
    events: [{ id: 'remote', at: '2026-10-15T12:00:00.000Z', orgId: 'org_demo', object: { panels: 1, areaM2: 1 } }],
  });
  assert.equal(acceptServerEvents(probe, true), false);
  assert.equal(applyDashboardProbe(local, probe, { preferLocal: true, orgId: 'org_demo', mode: 'partner' }), local);
});

test('число плитки читается из dash, даже если отдельная копия kpi нулевая', () => {
  const split = {
    ...local,
    kpi: { panels: 0, areaM2: 0 },
    dash: { kpi: { panels: 5206, areaM2: 2403 } },
  } as unknown as AnalyticsTileModel;
  assert.deepEqual(shownTileNumbers(split), { panels: 5206, areaM2: 2403 });
  assert.deepEqual(shownTileNumbers(local), { panels: 5206, areaM2: 2403 });
});

test('непустые события сервера становятся единственным входом', () => {
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    configurable: true,
  });
  const events = [
    {
      id: 'remote',
      at: '2026-10-15T12:00:00.000Z',
      orgId: 'ui_org',
      userId: 'ui_sales',
      role: 'sales',
      tool: 'problemomer',
      action: 'result',
      object: { panels: 4, areaM2: 11 },
    },
  ];
  const probe = http(200, { events });
  assert.equal(acceptServerEvents(probe, false), true);
  const next = applyDashboardProbe(local, probe, { preferLocal: false, orgId: 'ui_org', mode: 'partner' });
  assert.notEqual(next, local);
  assert.equal(next.source, 'server');
  assert.equal(next.events, events);
  assert.equal(next.objects, local.objects);
  assert.equal(next.kpi.panels, 4);
  assert.equal(next.kpi.areaM2, 11);
});

test('обычный ответ сервера без событий — это данные сервера (пустая сеть), а не «сервер недоступен»', () => {
  const probe = http(200, { source: 'api', events: [], kpi: { partners: 0, panels: 0, areaM2: 0 }, funnel: {}, series: [] });
  assert.equal(acceptServerEvents(probe, false), true);
  const next = applyDashboardProbe(local, probe, { preferLocal: false, orgId: null, mode: 'admin' });
  assert.notEqual(next, local);
  assert.equal(next.source, 'server');
  assert.equal(next.dash.source, 'api');
  assert.deepEqual(next.events, []);
  // Без поля events сводка тоже серверная.
  assert.equal(acceptServerEvents(http(200, { kpi: { panels: 0 } }), false), true);
  // Демо по-прежнему остаётся локальным.
  assert.equal(acceptServerEvents(probe, true), false);
});

test('число сотрудников с сервера не затирается пустым локальным списком', () => {
  const probe = http(200, { source: 'api', events: [], kpi: { executors: 7, partners: 2, panels: 0, areaM2: 0 } });
  const next = applyDashboardProbe(local, probe, { preferLocal: false, orgId: null, mode: 'admin' });
  assert.equal(next.dash.kpi.executors, 7);
});

test('шапка считает сотрудников компаний, а не пустой локальный список', () => {
  assert.equal(
    analyticsStaffTotal({
      mode: 'admin',
      partners: [
        { orgId: 'a', staff: 3 },
        { orgId: 'b', staff: 2 },
      ],
      focusOrg: null,
      localStaff: 0,
      dashboardStaff: 0,
    }),
    5,
  );
  assert.equal(
    analyticsStaffTotal({
      mode: 'admin',
      partners: [
        { orgId: 'a', staff: 3 },
        { orgId: 'b', staff: 2 },
      ],
      focusOrg: 'b',
      localStaff: 0,
      dashboardStaff: 9,
    }),
    2,
  );
  assert.equal(
    analyticsStaffTotal({
      mode: 'admin',
      partners: [],
      focusOrg: null,
      localStaff: 0,
      dashboardStaff: 7,
    }),
    7,
  );
  assert.equal(
    analyticsStaffTotal({
      mode: 'partner',
      partners: [],
      focusOrg: null,
      localStaff: 4,
      dashboardStaff: 9,
    }),
    4,
  );
});
