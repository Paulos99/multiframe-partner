import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';

// Скрытый аккаунт «Проверка СТП»: смена роли только ему, 403 остальным, скрытие из аналитики и списков.
const dir = mkdtempSync(path.join(tmpdir(), 'mf-check-account-'));
process.env.PLATFORM_FILE = path.join(dir, 'platform.json');
process.env.JWT_SECRET = 'check-account-test-only-0123456789abcdef';
delete process.env.PARTNERS_BUCKET;
delete process.env.MATERIALS_BUCKET;
const pass = 'Check-Account-Test-91';
const hash = bcrypt.hashSync(pass, 4);
writeFileSync(
  process.env.PLATFORM_FILE,
  JSON.stringify({
    users: [
      { id: 'u_admin', login: 'stp.admin', role: 'admin', orgId: null, displayName: 'Админ', passwordHash: hash },
      { id: 'u_mgr', login: 'stp.mgr', role: 'stp_manager', orgId: null, networkAccess: true, displayName: 'Менеджер', passwordHash: hash },
      { id: 'u_owner_a', login: 'owner.a', role: 'owner', orgId: 'org_a', displayName: 'Потолки А', passwordHash: hash },
      { id: 'u_sales_a', login: 'sales.a', role: 'sales', orgId: 'org_a', displayName: 'Продажи А', passwordHash: hash },
      { id: 'u_meas_a', login: 'meas.a', role: 'measurer', orgId: 'org_a', displayName: 'Замер А', passwordHash: hash },
      { id: 'u_crew_a', login: 'crew.a', role: 'crew', orgId: 'org_a', displayName: 'Бригада А', passwordHash: hash },
    ],
    orgs: [{ id: 'org_a', settings: { companyName: 'Потолки А' } }],
    objects: [
      { id: 'o_a', orgId: 'org_a', name: 'Объект А', status: 'new', createdAt: new Date().toISOString() },
      { id: 'o_check', orgId: 'org_stp_check', name: 'Тест проверки', status: 'new', createdAt: new Date().toISOString() },
    ],
    projects: [],
    activity: [],
  }),
);
const { handler, ensureCheckAccount, networkAdminScope, seedAnalyticsEventsForTests } = await import('./index.js');
after(() => rmSync(dir, { recursive: true, force: true }));

async function call(method, p, body, token, query) {
  const res = await handler({
    httpMethod: method,
    path: p,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    queryStringParameters: query,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: JSON.parse(res.body || '{}') };
}
const loginAs = async (login) => {
  const res = await call('POST', '/auth/login', { login, password: pass });
  assert.equal(res.status, 200, login);
  return res.body;
};

const CHECK_LOGIN = 'proverka.test';
const CHECK_PASS = 'Proverka-Stp-Test-7781';

test('создание проверочного аккаунта идемпотентно и пароль не возвращается', async () => {
  const first = await ensureCheckAccount({ login: CHECK_LOGIN, password: CHECK_PASS });
  assert.equal(first.created, true);
  assert.equal(JSON.stringify(first).includes(CHECK_PASS), false);
  const again = await ensureCheckAccount({ login: CHECK_LOGIN, password: CHECK_PASS });
  assert.deepEqual(again, { ok: true, created: false, updated: false, backup: null });
  await assert.rejects(ensureCheckAccount({ login: 'owner.a', password: CHECK_PASS }), /занят/);
});

test('проверочный аккаунт переключается на каждую из шести ролей', async () => {
  const session = await loginAs(CHECK_LOGIN).catch(async () => {
    const res = await call('POST', '/auth/login', { login: CHECK_LOGIN, password: CHECK_PASS });
    assert.equal(res.status, 200);
    return res.body;
  });
  assert.equal(session.user.checkAccount, true);
  assert.deepEqual(session.user.checkRoles, ['owner', 'sales', 'measurer', 'crew', 'stp_manager', 'admin']);
  assert.equal(session.user.phone, '');
  let token = session.token;
  for (const role of ['sales', 'measurer', 'crew', 'stp_manager', 'admin', 'owner']) {
    const res = await call('POST', '/auth/check-role', { role }, token);
    assert.equal(res.status, 200, role);
    assert.equal(res.body.user.role, role);
    token = res.body.token;
    const me = await call('GET', '/auth/me', null, token);
    assert.equal(me.body.user.role, role);
    assert.equal(me.body.user.checkAccount, true);
  }
  const bad = await call('POST', '/auth/check-role', { role: 'root' }, token);
  assert.equal(bad.status, 400);
});

test('обычные роли получают 403 на смену роли и не видят признак', async () => {
  for (const login of ['stp.admin', 'stp.mgr', 'owner.a', 'sales.a', 'meas.a', 'crew.a']) {
    const s = await loginAs(login);
    assert.equal(s.user.checkAccount, undefined, login);
    const res = await call('POST', '/auth/check-role', { role: 'admin' }, s.token);
    assert.equal(res.status, 403, login);
  }
  const anon = await call('POST', '/auth/check-role', { role: 'admin' });
  assert.equal(anon.status, 401);
});

test('проверочный аккаунт скрыт из списков, рейтинга, счётчиков и аналитики', async () => {
  const at = new Date().toISOString();
  await seedAnalyticsEventsForTests([
    { id: 'chk-1', at, orgId: 'org_stp_check', userId: 'u_stp_check', login: CHECK_LOGIN, role: 'owner', companyName: 'Проверка СТП', tool: 'cabinet', action: 'login' },
    { id: 'chk-2', at, orgId: 'org_a', userId: 'u_stp_check', login: CHECK_LOGIN, role: 'admin', companyName: 'Потолки А', tool: 'calculator', action: 'calc_done', sessionId: 'c', object: { areaM2: 50, panels: 5 } },
    { id: 'a-1', at, orgId: 'org_a', userId: 'u_owner_a', login: 'owner.a', role: 'owner', companyName: 'Потолки А', tool: 'cabinet', action: 'login' },
  ]);
  const admin = await loginAs('stp.admin');
  const partners = await call('GET', '/admin/partners', null, admin.token);
  assert.equal(partners.status, 200);
  assert.deepEqual(partners.body.partners.map((p) => p.user.id), ['u_owner_a']);
  const admins = await call('GET', '/admin/stp-admins', null, admin.token);
  assert.equal(admins.body.admins.some((a) => a.id === 'u_stp_check'), false);
  const managers = await call('GET', '/admin/stp-managers', null, admin.token);
  assert.equal(managers.body.managers.some((m) => m.id === 'u_stp_check'), false);
  const rating = await call('GET', '/analytics/partner-rating', null, admin.token);
  assert.equal(rating.status, 200);
  assert.equal(JSON.stringify(rating.body).includes('org_stp_check'), false);
  const dash = await call('GET', '/analytics/dashboard', null, admin.token, { journal: '1' });
  assert.equal(dash.status, 200);
  const dashText = JSON.stringify(dash.body);
  assert.equal(dashText.includes('u_stp_check'), false);
  assert.equal(dashText.includes('Проверка СТП'), false);
  assert.equal(dash.body.kpi.logins, 1);
  const summary = await call('GET', '/analytics/summary', null, admin.token);
  assert.equal(summary.status, 200);
  assert.equal(JSON.stringify(summary.body).includes('org_stp_check'), false);
  const scope = networkAdminScope({ users: [{ id: 'u_stp_check', role: 'owner', orgId: 'org_stp_check', checkAccount: true }] });
  assert.deepEqual(scope, { adminUserIds: ['u_stp_check'], adminOrgIds: ['org_stp_check'] });
});

test('события проверочного аккаунта не записываются; его проекты видит только он', async () => {
  const check = await call('POST', '/auth/login', { login: CHECK_LOGIN, password: CHECK_PASS });
  const posted = await call('POST', '/analytics/events', { events: [{ id: 'chk-new', tool: 'cabinet', action: 'open' }] }, check.body.token);
  assert.equal(posted.status, 200);
  assert.equal(posted.body.accepted, 0);
  const admin = await loginAs('stp.admin');
  const dash = await call('GET', '/analytics/dashboard', null, admin.token, { journal: '1' });
  assert.equal(JSON.stringify(dash.body).includes('chk-new'), false);
  const owner = await loginAs('owner.a');
  const ownerObjects = await call('GET', '/objects', null, owner.token);
  assert.equal(JSON.stringify(ownerObjects.body).includes('o_check'), false);
  const adminObjects = await call('GET', '/objects', null, admin.token);
  assert.equal(JSON.stringify(adminObjects.body).includes('o_check'), false);
  const checkObjects = await call('GET', '/objects', null, check.body.token);
  const checkText = JSON.stringify(checkObjects.body);
  assert.equal(checkText.includes('o_check'), true);
  assert.equal(checkText.includes('o_a'), false);
});

test('скрытая организация не видна в обучении аналитики и в поиске компаний при регистрации', async () => {
  const admin = await loginAs('stp.admin');
  const companies = await call('GET', '/training/companies', null, admin.token);
  assert.equal(companies.status, 200);
  assert.equal(JSON.stringify(companies.body).includes('org_stp_check'), false);
  assert.equal(JSON.stringify(companies.body).includes('u_stp_check'), false);
  assert.equal((await call('GET', '/training/org', null, admin.token, { orgId: 'org_stp_check' })).status, 404);
  assert.equal((await call('GET', '/training/user/u_stp_check', null, admin.token)).status, 404);
  const search = await call('GET', '/auth/companies', null, null, { q: 'проверка' });
  assert.equal(search.status, 200);
  assert.deepEqual(search.body.companies, []);
  const check = await call('POST', '/auth/login', { login: CHECK_LOGIN, password: CHECK_PASS });
  assert.equal((await call('GET', '/training/org', null, check.body.token)).status, 200);
});
