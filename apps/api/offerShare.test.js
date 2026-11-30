import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, describe } from 'node:test';
import { clientOfferStage, suggestNextStatus } from '../../packages/shared/offerLink.js';

const dir = mkdtempSync(path.join(tmpdir(), 'mf-offer-'));
process.env.PLATFORM_FILE = path.join(dir, 'platform.json');
delete process.env.PARTNERS_BUCKET;
delete process.env.MATERIALS_BUCKET;
delete process.env.SHARE_LINK_TTL_DAYS;
process.env.JWT_SECRET = 'offer-share-local-test-secret-0001';

const { handler } = await import('./index.js');
const { newShareToken } = await import('./roomShare.js');
const { resetRateLimitsForTests } = await import('./security.js');

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

function call(method, urlPath, { token, body, ip } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (ip) headers['x-forwarded-for'] = ip;
  return handler({
    httpMethod: method,
    path: urlPath,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const readJson = (response) => JSON.parse(response.body || '{}');

async function login(loginName, password) {
  const response = await call('POST', '/auth/login', { body: { login: loginName, password } });
  assert.equal(response.statusCode, 200, response.body);
  const data = readJson(response);
  ids[loginName] = data.user.id;
  return data.token;
}

/** @type {Record<string, string>} */
const ids = {};

const ANSWERS = {
  roomType: 'bedroom',
  ceilingAreaM2: 18,
  slabType: 'monolith',
  slabThickness: 'about_200_250',
  houseType: 'panel',
  objectStage: 'occupied',
  noisyNeighbors: 'often_noisy',
  noiseKind: 'impact',
  secretField: 'УтечкаОтветов999',
  clientPhone: '+7 900 000-00-00',
};

describe('ссылка на коммерческое предложение', { concurrency: false }, () => {
  /** @type {Record<string, string>} */
  const tokens = {};
  let projectId = '';
  let link;

  test('согласие показывает клиенту «Договор» и предлагает один следующий этап кабинета', () => {
    assert.equal(clientOfferStage('proposal', null), 'proposal');
    assert.equal(clientOfferStage('proposal', 'accepted'), 'contract');
    assert.equal(clientOfferStage('new', 'accepted'), 'contract');
    assert.equal(clientOfferStage('install', 'accepted'), 'install');
    assert.equal(clientOfferStage('done', 'accepted'), 'done');
    assert.equal(suggestNextStatus('proposal', 'accepted'), 'install');
    assert.equal(suggestNextStatus('measure', 'accepted'), 'proposal');
    assert.equal(suggestNextStatus('new', 'accepted'), 'measure');
    assert.equal(suggestNextStatus('install', 'accepted'), null);
    assert.equal(suggestNextStatus('proposal', 'question'), null);
    assert.equal(suggestNextStatus('proposal', null), null);
  });

  test('создание: владелец, менеджер и замерщик; монтажник и чужие нет', async () => {
    tokens.owner = await login('partner1', 'demo1234');
    tokens.sales = await login('sales1', 'exec1234');
    tokens.measurer = await login('exec1', 'exec1234');
    tokens.crew = await login('crew1', 'exec1234');
    tokens.other = await login('partner2', 'demo1234');
    tokens.stp = await login('stpmgr1', 'exec1234');

    const created = readJson(
      await call('POST', '/objects', {
        token: tokens.owner,
        body: {
          clientName: 'СекретныйКлиент',
          clientPhone: '+7 999 123-45-67',
          status: 'measured',
          address: 'ул. Секретная, 7',
          city: 'Москва',
          roomName: 'Спальня',
          description: 'ВнутренняяЗаметкаСекрет',
          assignedTo: ids.exec1,
          estimate: { panels: 9, dowels: 18, panelsCost: 21564, installCost: 27000, dowelsCost: 450, totalCost: 49014 },
          room: { areaM2: 18, answers: ANSWERS },
        },
      }),
    );
    assert.ok(created.object?.id);
    projectId = created.object.projectId;
    assert.ok(projectId);

    const spare = await call('POST', '/objects', {
      token: tokens.owner,
      body: {
        projectId,
        roomName: 'КладоваяСекрет',
        city: 'Москва',
        clientName: 'СекретныйКлиент',
        room: { areaM2: 4 },
      },
    });
    assert.equal(spare.statusCode, 200, spare.body);

    const described = await call('PATCH', `/projects/${projectId}`, {
      token: tokens.owner,
      body: { description: 'ВнутренняяЗаметкаСекрет', status: 'proposal', crewUserId: ids.crew1 },
    });
    assert.equal(described.statusCode, 200, described.body);

    assert.equal((await call('POST', `/projects/${projectId}/offer`, { token: tokens.crew, body: {} })).statusCode, 403);
    assert.equal((await call('POST', `/projects/${projectId}/offer`, { token: tokens.other, body: {} })).statusCode, 404);
    assert.equal((await call('POST', `/projects/${projectId}/offer`, { token: tokens.stp, body: {} })).statusCode, 403);
    assert.equal((await call('POST', `/projects/${projectId}/offer`, { body: {} })).statusCode, 401);

    const made = await call('POST', `/projects/${projectId}/offer`, { token: tokens.measurer, body: {} });
    assert.equal(made.statusCode, 200, made.body);
    link = readJson(made).link;
    assert.equal(link.enabled, true);
    assert.match(link.token, /^[A-Za-z0-9_-]{32}$/);

    const again = readJson(await call('POST', `/projects/${projectId}/offer`, { token: tokens.sales, body: {} })).link;
    assert.equal(again.token, link.token);
  });

  test('без расчёта калькулятора ссылку не выдают', async () => {
    const empty = readJson(
      await call('POST', '/objects', {
        token: tokens.owner,
        body: { clientName: 'Пустой', city: 'Москва', roomName: 'Пустая', room: { areaM2: 10 } },
      }),
    );
    const denied = await call('POST', `/projects/${empty.object.projectId}/offer`, { token: tokens.owner, body: {} });
    assert.equal(denied.statusCode, 400, denied.body);
  });

  test('клиент видит комнаты, сумму и статус, без внутренних данных', async () => {
    const response = await call('GET', `/public/offers/${link.token}`, { ip: '203.0.113.10' });
    assert.equal(response.statusCode, 200, response.body);
    assert.match(String(response.headers?.['X-Robots-Tag'] || response.headers?.['x-robots-tag'] || ''), /noindex/);
    const body = readJson(response);
    assert.equal(body.offer.stage, 'proposal');
    assert.deepEqual(
      body.offer.stages.map((step) => step.label),
      ['Замер', 'КП', 'Договор', 'Монтаж', 'Готово'],
    );
    assert.equal(body.offer.decision, null);
    assert.equal(body.offer.model.rooms.length, 1);
    assert.equal(body.offer.model.rooms[0].title, 'Спальня');
    assert.equal(body.offer.model.rooms[0].subtotal, 49014);
    assert.equal(body.offer.model.totals.total, 49014);
    assert.equal(body.offer.model.clientName, 'СекретныйКлиент');
    assert.equal(body.offer.model.rooms[0].answers.slabType, 'monolith');
    assert.equal(body.offer.model.rooms[0].answers.secretField, undefined);
    const raw = response.body;
    for (const secret of [
      '999',
      '123-45-67',
      'ВнутренняяЗаметкаСекрет',
      'КладоваяСекрет',
      'УтечкаОтветов999',
      'partner1',
      'sales1',
      'exec1',
      'u_partner1',
      'org_demo',
      projectId,
      'clientPhone',
      'assignedTo',
      'description',
      'password',
      link.token,
    ]) {
      assert.equal(raw.includes(secret), false, `в публичном ответе нет «${secret}»`);
    }

    const seen = readJson(await call('GET', `/projects/${projectId}/offer`, { token: tokens.sales }));
    assert.ok(seen.link.openedAt);
    assert.equal(seen.link.suggestStatus, null);
  });

  test('согласие и вопрос: вопрос после согласия не затирает решение', async () => {
    const asked = await call('POST', `/public/offers/${link.token}`, {
      ip: '203.0.113.11',
      body: { decision: 'question', comment: '  Когда сможете начать?  ' },
    });
    assert.equal(asked.statusCode, 200, asked.body);
    assert.equal(readJson(asked).offer.decision, 'question');
    assert.equal(readJson(asked).offer.comment, 'Когда сможете начать?');
    assert.equal(readJson(asked).offer.stage, 'proposal');

    const empty = await call('POST', `/public/offers/${link.token}`, {
      ip: '203.0.113.11',
      body: { decision: 'question', comment: ' ' },
    });
    assert.equal(empty.statusCode, 400, empty.body);

    const agreed = await call('POST', `/public/offers/${link.token}`, {
      ip: '203.0.113.11',
      body: { decision: 'accepted' },
    });
    assert.equal(agreed.statusCode, 200, agreed.body);
    assert.equal(readJson(agreed).offer.decision, 'accepted');
    assert.equal(readJson(agreed).offer.stage, 'contract');
    assert.equal(readJson(agreed).offer.comment, '');

    const again = await call('POST', `/public/offers/${link.token}`, {
      ip: '203.0.113.11',
      body: { decision: 'accepted' },
    });
    assert.equal(again.statusCode, 200, again.body);

    const late = await call('POST', `/public/offers/${link.token}`, {
      ip: '203.0.113.11',
      body: { decision: 'question', comment: 'Передумал' },
    });
    assert.equal(late.statusCode, 409, late.body);

    const manager = readJson(await call('GET', `/projects/${projectId}/offer`, { token: tokens.owner })).link;
    assert.equal(manager.decision, 'accepted');
    assert.equal(manager.comment, 'Когда сможете начать?');
    assert.equal(manager.suggestStatus, 'install');
    assert.ok(manager.decisionAt);

    const crew = readJson(await call('GET', `/projects/${projectId}/offer`, { token: tokens.crew })).link;
    assert.equal(crew.decision, 'accepted');
    assert.equal(crew.token, null);
    assert.equal(crew.enabled, true);
  });

  test('отозванная ссылка не открывается, решение в проекте остаётся, новая ссылка — новый токен', async () => {
    const gone = await call('DELETE', `/projects/${projectId}/offer`, { token: tokens.measurer });
    assert.equal(gone.statusCode, 403, gone.body);

    const off = await call('DELETE', `/projects/${projectId}/offer`, { token: tokens.sales });
    assert.equal(off.statusCode, 200, off.body);
    const disabled = readJson(off).link;
    assert.equal(disabled.enabled, false);
    assert.equal(disabled.token, null);
    assert.equal(disabled.decision, 'accepted');

    const dead = await call('GET', `/public/offers/${link.token}`, { ip: '203.0.113.12' });
    const unknown = await call('GET', `/public/offers/${newShareToken()}`, { ip: '203.0.113.12' });
    assert.equal(dead.statusCode, 404);
    assert.equal(unknown.statusCode, 404);
    assert.equal(dead.body, unknown.body);

    const stuck = readJson(await call('POST', `/projects/${projectId}/offer`, { token: tokens.owner, body: {} })).link;
    assert.equal(stuck.enabled, false);

    const fresh = readJson(
      await call('POST', `/projects/${projectId}/offer`, { token: tokens.owner, body: { renew: true } }),
    ).link;
    assert.equal(fresh.enabled, true);
    assert.notEqual(fresh.token, link.token);
    assert.equal(fresh.decision, 'accepted');
    assert.equal((await call('GET', `/public/offers/${link.token}`, { ip: '203.0.113.13' })).statusCode, 404);
    assert.equal((await call('GET', `/public/offers/${fresh.token}`, { ip: '203.0.113.13' })).statusCode, 200);
    link = fresh;
  });

  test('слишком частые запросы к странице клиента ограничиваются', async () => {
    resetRateLimitsForTests();
    let blocked = null;
    for (let i = 0; i < GET_LIMIT_GUARD; i += 1) {
      const response = await call('GET', `/public/offers/${link.token}`, { ip: '203.0.113.50' });
      if (response.statusCode === 429) {
        blocked = response;
        break;
      }
    }
    assert.ok(blocked, 'ожидался ответ 429');
    assert.match(blocked.body, /Подождите/);
  });
});

const GET_LIMIT_GUARD = 45;
