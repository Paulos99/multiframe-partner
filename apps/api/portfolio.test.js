import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, describe } from 'node:test';
import {
  isPortfolioRoom,
  portfolioPublicRoomName,
  portfolioPublicTitle,
  portfolioTextUnsafe,
} from '../../packages/shared/portfolio.js';

const dir = mkdtempSync(path.join(tmpdir(), 'mf-portfolio-'));
process.env.PLATFORM_FILE = path.join(dir, 'platform.json');
process.env.DEMO_SEED = '1';
delete process.env.PARTNERS_BUCKET;
delete process.env.MATERIALS_BUCKET;
process.env.JWT_SECRET = 'portfolio-local-test-secret-0001';
if (process.env.NODE_ENV === 'production') delete process.env.NODE_ENV;

const { handler } = await import('./index.js');

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

function makeJpeg({ width = 32, height = 24 } = {}) {
  const parts = [Buffer.from([0xff, 0xd8])];
  parts.push(Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]));
  const sof = Buffer.alloc(19);
  sof.writeUInt16BE(0xffc0, 0);
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  sof[9] = 3;
  parts.push(sof);
  parts.push(Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x11, 0xff, 0xd9]));
  return Buffer.concat(parts);
}

const image = makeJpeg().toString('base64');

function call(method, urlPath, { token, body, query } = {}) {
  const qs = query ? `?${new URLSearchParams(query)}` : '';
  return handler({
    httpMethod: method,
    path: urlPath,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    queryStringParameters: query,
    url: `${urlPath}${qs}`,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const readJson = (response) => JSON.parse(response.body || '{}');

function keysDeep(value, into = new Set()) {
  if (!value || typeof value !== 'object') return into;
  if (Array.isArray(value)) {
    for (const item of value) keysDeep(item, into);
    return into;
  }
  for (const [key, item] of Object.entries(value)) {
    into.add(key);
    keysDeep(item, into);
  }
  return into;
}

test('показ клиенту не берёт имя, телефон и точный адрес', () => {
  const room = {
    roomName: 'Иван Петров',
    clientName: 'Иван Петров',
    clientPhone: '+7 900 555-66-77',
    address: 'ул. Тайная, 7',
    city: 'Москва',
    room: { roomType: 'bedroom', areaM2: 18 },
  };
  const named = { name: 'Иван Петров', clientName: 'Иван Петров', address: 'ул. Тайная, 7', city: 'Москва' };
  assert.equal(portfolioPublicTitle(named, room), 'Объект · Москва');
  assert.equal(portfolioPublicRoomName(named, room), 'Спальня');
  const safe = { ...named, name: 'Квартира на набережной' };
  assert.equal(portfolioPublicTitle(safe, room), 'Квартира на набережной');
  assert.equal(portfolioTextUnsafe('+7 900 555-66-77', []), true);
  assert.equal(isPortfolioRoom({ status: 'install', photos: [{ stage: 'before' }, { stage: 'after' }] }), false);
  assert.equal(
    isPortfolioRoom({ status: 'closed', refusal: { reasonKey: 'price_too_high' }, photos: [{ stage: 'before' }, { stage: 'after' }] }),
    false,
  );
  assert.equal(isPortfolioRoom({ status: 'closed', photos: [{ stage: 'before' }, { stage: 'after' }] }), true);
  assert.equal(isPortfolioRoom({ status: 'closed', photos: [{ stage: 'before' }] }), false);
});

describe('портфолио компании', { concurrency: false }, () => {
  const tokens = {};
  const secret = {
    name: 'ФиоСекрет99',
    phone: '+7 900 555-66-77',
    address: 'АдресСекрет99',
    caption: 'ПодписьСекрет99',
    cost: 424242,
  };
  let roomId = '';
  let beforeId = '';
  let afterId = '';
  let progressId = '';

  async function login(name, password) {
    const response = await call('POST', '/auth/login', { body: { login: name, password } });
    assert.equal(response.statusCode, 200, response.body);
    return JSON.parse(response.body).token;
  }

  async function upload(id, stage, caption = '') {
    const response = await call('POST', `/objects/${id}/photos`, {
      token: tokens.owner,
      body: { stage, caption, image, thumb: image },
    });
    assert.equal(response.statusCode, 200, response.body);
    return readJson(response).photo.id;
  }

  test('подготовка: завершённая комната с фото до и после и личными данными', async () => {
    tokens.owner = await login('partner1', 'demo1234');
    tokens.sales = await login('sales1', 'exec1234');
    tokens.measurer = await login('exec1', 'exec1234');
    tokens.crew = await login('crew1', 'exec1234');
    tokens.other = await login('partner2', 'demo1234');
    tokens.admin = await login('admin', 'admin1234');

    const made = readJson(
      await call('POST', '/objects', {
        token: tokens.owner,
        body: {
          clientName: secret.name,
          clientPhone: secret.phone,
          address: secret.address,
          city: 'Москва',
          status: 'measured',
          roomName: secret.name,
          room: { areaM2: 18.2, roomType: 'bedroom' },
          estimate: { panels: 9, dowels: 18, totalCost: secret.cost },
        },
      }),
    );
    roomId = made.object.id;
    assert.ok(roomId);
    const closed = await call('PATCH', `/objects/${roomId}`, { token: tokens.owner, body: { status: 'closed' } });
    assert.equal(closed.statusCode, 200, closed.body);

    beforeId = await upload(roomId, 'before', secret.caption);
    progressId = await upload(roomId, 'progress', secret.caption);
    afterId = await upload(roomId, 'after', secret.caption);

    const open = readJson(
      await call('POST', '/objects', {
        token: tokens.owner,
        body: { clientName: 'Открытый', city: 'Москва', status: 'install', roomName: 'Кухня в работе', room: { areaM2: 10, roomType: 'kitchen' } },
      }),
    );
    await upload(open.object.id, 'before');
    await upload(open.object.id, 'after');

    const refused = readJson(
      await call('POST', '/objects', {
        token: tokens.owner,
        body: { clientName: 'Отказ', city: 'Москва', status: 'measured', roomName: 'Отказная', room: { areaM2: 8 } },
      }),
    );
    assert.equal(
      (await call('PATCH', `/objects/${refused.object.id}`, {
        token: tokens.owner,
        body: { status: 'closed', refusal: { reasonKey: 'price_too_high', comment: '' } },
      })).statusCode,
      200,
    );
    await upload(refused.object.id, 'before');
    await upload(refused.object.id, 'after');
  });

  test('в галерею попадает только завершённая комната с кадрами до и после', async () => {
    const list = readJson(await call('GET', '/portfolio', { token: tokens.owner }));
    const item = list.items.find((row) => row.id === roomId);
    assert.ok(item, 'завершённая комната есть в портфолио');
    assert.equal(list.items.some((row) => row.roomName === 'Кухня в работе'), false);
    assert.equal(list.items.some((row) => row.roomName === 'Отказная'), false);
    assert.equal(item.areaM2, 18.2);
    assert.equal(item.roomType, 'bedroom');
    assert.equal(item.roomTypeLabel, 'Спальня');
    assert.equal(item.hidden, false);
    assert.equal(item.coverPhotoId, afterId);
    assert.deepEqual(
      item.before.map((photo) => photo.stage),
      ['before'],
    );
    assert.deepEqual(
      item.after.map((photo) => photo.stage),
      ['after'],
    );
    assert.equal(item.before.some((photo) => photo.stage === 'progress'), false);
    const keys = keysDeep(list);
    for (const key of ['clientName', 'clientPhone', 'address', 'estimate', 'totalCost', 'caption', 'authorName', 'portfolio']) {
      assert.equal(keys.has(key), false, key);
    }
    assert.equal(JSON.stringify(list).includes(secret.phone), false);
    assert.equal(JSON.stringify(list).includes(secret.address), false);
    assert.equal(JSON.stringify(list).includes(secret.caption), false);
    assert.equal(JSON.stringify(list).includes(String(secret.cost)), false);
    assert.equal(JSON.stringify(list).includes('Потолки Столицы'), false);
  });

  test('показ клиенту без личных данных и без скрытой комнаты', async () => {
    const shown = readJson(await call('GET', '/portfolio', { token: tokens.owner, query: { view: 'client' } }));
    const item = shown.items.find((row) => row.id === roomId);
    assert.ok(item);
    assert.equal(item.title, 'Объект · Москва');
    assert.equal(item.roomName, 'Спальня');
    assert.equal(item.city, 'Москва');
    const raw = JSON.stringify(shown);
    assert.equal(raw.includes(secret.name), false);
    assert.equal(raw.includes(secret.phone), false);
    assert.equal(raw.includes('5556677'), false);
    assert.equal(raw.includes(secret.address), false);
    assert.equal(raw.includes(secret.caption), false);
    assert.equal(raw.includes(String(secret.cost)), false);
    const keys = keysDeep(shown);
    for (const key of ['projectName', 'clientName', 'clientPhone', 'address', 'hidden', 'estimate', 'caption', 'authorName']) {
      assert.equal(keys.has(key), false, key);
    }

    const renamed = await call('PATCH', `/projects/${item.id ? (await projectId()) : ''}`, {
      token: tokens.owner,
      body: { name: 'Квартира на набережной' },
    });
    assert.equal(renamed.statusCode, 200, renamed.body);
    const afterRename = readJson(await call('GET', '/portfolio', { token: tokens.owner, query: { view: 'client' } }));
    assert.equal(afterRename.items.find((row) => row.id === roomId).title, 'Квартира на набережной');
    assert.equal(JSON.stringify(afterRename).includes(secret.name), false);
  });

  async function projectId() {
    const object = readJson(await call('GET', `/objects/${roomId}`, { token: tokens.owner })).object;
    return object.projectId;
  }

  test('чужая компания, замерщик, монтажник и админ не управляют портфолио', async () => {
    assert.equal((await call('GET', '/portfolio')).statusCode, 401);
    for (const token of [tokens.measurer, tokens.crew, tokens.admin]) {
      assert.equal((await call('GET', '/portfolio', { token })).statusCode, 403);
      assert.equal((await call('PATCH', `/portfolio/${roomId}`, { token, body: { hidden: true } })).statusCode, 403);
    }
    const foreign = readJson(await call('GET', '/portfolio', { token: tokens.other }));
    assert.equal(foreign.items.some((row) => row.id === roomId), false);
    assert.equal((await call('PATCH', `/portfolio/${roomId}`, { token: tokens.other, body: { hidden: true } })).statusCode, 404);
  });

  test('менеджер скрывает комнату и выбирает обложку, правка комнаты это не стирает', async () => {
    const hidden = readJson(
      await call('PATCH', `/portfolio/${roomId}`, { token: tokens.sales, body: { hidden: true, coverPhotoId: beforeId } }),
    );
    assert.equal(hidden.item.hidden, true);
    assert.equal(hidden.item.coverPhotoId, beforeId);
    const manage = readJson(await call('GET', '/portfolio', { token: tokens.owner }));
    assert.equal(manage.items.find((row) => row.id === roomId).hidden, true);
    const client = readJson(await call('GET', '/portfolio', { token: tokens.sales, query: { view: 'client' } }));
    assert.equal(client.items.some((row) => row.id === roomId), false);

    const progress = await call('PATCH', `/portfolio/${roomId}`, { token: tokens.owner, body: { coverPhotoId: progressId } });
    assert.equal(progress.statusCode, 400, progress.body);
    const empty = await call('PATCH', `/portfolio/${roomId}`, { token: tokens.owner, body: {} });
    assert.equal(empty.statusCode, 400, empty.body);

    const cleared = readJson(await call('PATCH', `/portfolio/${roomId}`, { token: tokens.owner, body: { coverPhotoId: null } }));
    assert.equal(cleared.item.coverPhotoId, afterId);
    assert.equal(cleared.item.hidden, true);

    const touched = readJson(
      await call('PATCH', `/objects/${roomId}`, {
        token: tokens.owner,
        body: { clientSummary: 'заметка', portfolio: { hidden: false } },
      }),
    );
    assert.equal(touched.object.portfolio, undefined);
    assert.equal(touched.object.clientSummary, 'заметка');
    const still = readJson(await call('GET', '/portfolio', { token: tokens.owner }));
    assert.equal(still.items.find((row) => row.id === roomId).hidden, true);

    const back = readJson(await call('PATCH', `/portfolio/${roomId}`, { token: tokens.owner, body: { hidden: false } }));
    assert.equal(back.item.hidden, false);
  });

  test('отказ по проекту убирает его комнаты из портфолио', async () => {
    const made = readJson(
      await call('POST', '/objects', {
        token: tokens.owner,
        body: { clientName: 'Проект с отказом', city: 'Москва', status: 'measured', roomName: 'Кабинет отказа', room: { areaM2: 12, roomType: 'office' } },
      }),
    );
    const id = made.object.id;
    assert.equal((await call('PATCH', `/objects/${id}`, { token: tokens.owner, body: { status: 'closed' } })).statusCode, 200);
    await upload(id, 'before');
    await upload(id, 'after');
    const project = readJson(await call('GET', `/objects/${id}`, { token: tokens.owner })).object.projectId;
    const refused = await call('PATCH', `/projects/${project}`, {
      token: tokens.owner,
      body: { status: 'done', refusal: { reasonKey: 'other', comment: 'Передумали' } },
    });
    assert.equal(refused.statusCode, 200, refused.body);
    const list = readJson(await call('GET', '/portfolio', { token: tokens.owner }));
    assert.equal(list.items.some((row) => row.id === id), false);
    assert.equal(list.items.some((row) => row.id === roomId), true);
  });
});
