import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { seesPartnerNetwork, stpManagerMayCall } from '../../packages/shared/rolePermissions.js';

const dir = mkdtempSync(path.join(tmpdir(), 'mf-partner-rating-'));
process.env.PLATFORM_FILE = path.join(dir, 'platform.json');
process.env.JWT_SECRET = 'partner-rating-route-test-only';
delete process.env.PARTNERS_BUCKET;
delete process.env.MATERIALS_BUCKET;
const password = 'rating-route-test';
const hash = bcrypt.hashSync(password, 4);
const ago = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

function room(id, orgId, status, total) {
  return {
    id,
    orgId,
    createdAt: ago(2),
    updatedAt: ago(1),
    createdBy: 'u_owner_a',
    status,
    clientName: 'Клиент',
    room: { areaM2: status === 'closed' ? 20 : 5 },
    estimate: { totalCost: total },
    refusal: null,
    history: [],
  };
}

const user = (id, login, role, orgId, extra = {}) => ({
  id,
  login,
  role,
  orgId,
  displayName: login,
  passwordHash: hash,
  createdAt: ago(30),
  ...extra,
});

writeFileSync(
  process.env.PLATFORM_FILE,
  JSON.stringify({
    users: [
      user('u_admin', 'stp.admin', 'admin', 'org_stp'),
      user('u_stpmgr', 'stp.mgr', 'stp_manager', 'org_stp'),
      user('u_net', 'stp.net', 'stp_manager', 'org_stp', { networkAccess: true }),
      user('u_owner_a', 'owner.a', 'owner', 'org_a', { networkAccess: true }),
      user('u_sales_a', 'sales.a', 'sales', 'org_a'),
      user('u_meas_a', 'meas.a', 'measurer', 'org_a'),
      user('u_crew_a', 'crew.a', 'crew', 'org_a'),
      user('u_owner_b', 'owner.b', 'owner', 'org_b'),
    ],
    orgs: [
      { id: 'org_stp', internal: true, settings: { companyName: 'StP' }, createdAt: ago(30) },
      { id: 'org_a', settings: { companyName: 'Потолки А', city: 'Москва' }, createdAt: ago(30) },
      { id: 'org_b', settings: { companyName: 'Потолки Б', city: 'Казань' }, createdAt: ago(30) },
    ],
    objects: [
      room('a1', 'org_a', 'closed', 300000),
      room('b1', 'org_b', 'closed', 999000),
      room('stp1', 'org_stp', 'closed', 5000000),
    ],
    projects: [],
    activity: [{ id: 'login-a', orgId: 'org_a', userId: 'u_owner_a', action: 'login', at: ago(1) }],
  }),
);

const { handler } = await import('./index.js');
after(() => rmSync(dir, { recursive: true, force: true }));

async function call(method, routePath, token, query) {
  const res = await handler({
    httpMethod: method,
    path: routePath,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    queryStringParameters: query,
  });
  let body = {};
  try {
    body = JSON.parse(res.body || '{}');
  } catch {
    body = {};
  }
  return { status: res.statusCode, body, raw: res.body || '' };
}

async function tokenFor(login) {
  const response = await handler({
    httpMethod: 'POST',
    path: '/auth/login',
    body: JSON.stringify({ login, password }),
  });
  assert.equal(response.statusCode, 200, `${login}: ${response.body}`);
  return JSON.parse(response.body).token;
}

test('флаг сети: только админ и менеджер StP с полем', () => {
  assert.equal(seesPartnerNetwork({ role: 'admin' }), true);
  assert.equal(seesPartnerNetwork({ role: 'stp_manager', networkAccess: true }), true);
  assert.equal(seesPartnerNetwork({ role: 'stp_manager' }), false);
  assert.equal(seesPartnerNetwork({ role: 'owner', networkAccess: true }), false);
  assert.equal(seesPartnerNetwork(null), false);
  assert.equal(stpManagerMayCall('GET', '/analytics/partner-rating'), true);
  assert.equal(stpManagerMayCall('GET', '/analytics/dashboard'), true);
  assert.equal(stpManagerMayCall('POST', '/analytics/events'), false);
  assert.equal(stpManagerMayCall('POST', '/admin/partners'), false);
  assert.equal(stpManagerMayCall('GET', '/admin/partners/reset-password'), false);
});

test('без входа рейтинг закрыт', async () => {
  const res = await call('GET', '/analytics/partner-rating');
  assert.equal(res.status, 401);
});

test('партнёр, сотрудник и менеджер StP без сети не видят чужие компании', async () => {
  for (const login of ['owner.a', 'sales.a', 'meas.a', 'crew.a', 'stp.mgr']) {
    const res = await call('GET', '/analytics/partner-rating', await tokenFor(login));
    assert.equal(res.status, 403, login);
    assert.doesNotMatch(res.raw, /Потолки|999000|5000000/);
  }
});

test('админ видит обе компании и не видит свою организацию', async () => {
  const res = await call('GET', '/analytics/partner-rating', await tokenFor('stp.admin'), {
    from: ago(7),
    to: new Date().toISOString(),
  });
  assert.equal(res.status, 200);
  const names = res.body.rows.map((row) => row.name).sort();
  assert.deepEqual(names, ['Потолки А', 'Потолки Б']);
  const a = res.body.rows.find((row) => row.name === 'Потолки А');
  const b = res.body.rows.find((row) => row.name === 'Потолки Б');
  assert.equal(a.areaM2, 20);
  assert.equal(a.sumRub, 300000);
  assert.equal(b.sumRub, 999000);
  assert.equal(a.orgId === b.orgId, false);
  assert.doesNotMatch(res.raw, /5000000|StP/);
  assert.ok(Array.isArray(res.body.calls));
  assert.ok(res.body.calls.some((call) => call.name === 'Потолки Б' && call.reasons.some((reason) => reason.includes('заходил'))));
  assert.ok(!res.body.calls.some((call) => call.name === 'Потолки А' && call.reasons.some((reason) => reason.includes('заходил'))));
});

test('менеджер StP с доступом к сети видит тот же рейтинг и карточку аналитики', async () => {
  const token = await tokenFor('stp.net');
  const me = await call('GET', '/auth/me', token);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.networkAccess, true);
  assert.equal(me.body.user.org, null);

  const rating = await call('GET', '/analytics/partner-rating', token);
  assert.equal(rating.status, 200);
  assert.deepEqual(rating.body.rows.map((row) => row.name).sort(), ['Потолки А', 'Потолки Б']);

  const summary = await call('GET', '/analytics/summary', token);
  assert.equal(summary.status, 200);
  assert.ok(summary.body.partners.rows.length >= 2);

  const dash = await call('GET', '/analytics/dashboard', token);
  assert.equal(dash.status, 200);
  assert.ok(dash.body.kpi);

  const partners = await call('GET', '/admin/partners', token);
  assert.equal(partners.status, 200);
  assert.ok(partners.body.partners.some((row) => row.user.login === 'owner.a'));
  assert.equal(partners.body.partners.some((row) => row.user.passwordHash), false);
});

test('менеджер StP без флага по-прежнему не читает сводку и список партнёров', async () => {
  const token = await tokenFor('stp.mgr');
  const me = await call('GET', '/auth/me', token);
  assert.equal(me.body.user.networkAccess, undefined);
  assert.equal((await call('GET', '/analytics/summary', token)).status, 403);
  assert.equal((await call('GET', '/analytics/dashboard', token)).status, 403);
  assert.equal((await call('GET', '/admin/partners', token)).status, 403);
});
