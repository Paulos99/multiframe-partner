// Isolated local API. Never loads production files, tokens, or cloud credentials.
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import bcrypt from '../../api/node_modules/bcryptjs/index.js';
const dir = mkdtempSync(path.join(tmpdir(), 'mf-ui-e2e-'));
process.env.PLATFORM_FILE = path.join(dir, 'platform.json');
process.env.JWT_SECRET = 'ui-e2e-isolated-signing-only';
process.env.PARTNERS_BUCKET = '';
process.env.MATERIALS_BUCKET = 'e2e-private-materials';
process.env.CORS_ORIGIN = 'http://127.0.0.1:4180';
// Регистрации из проверок идут с одного адреса: предел частоты поднят только здесь.
process.env.REGISTER_IP_LIMIT = '200';
// Окно с видео роли при первом входе здесь выключено: проверки входят новыми людьми.
// Само окно проверяет e2e/welcome-video.spec.ts (ответ сервера подменяется в тесте).
process.env.WELCOME_VIDEO = 'off';
const now = new Date().toISOString();
const settings = {
  companyName: 'UI test company',
  city: 'Москва',
  panelPriceRub: 2396,
  pricePerM2: 5990,
  installPricePerM2: 1500,
  dowelsPerPanel: 2,
  dowelPriceRub: 25,
};
const base = {
  users: ['owner', 'crew', 'admin'].map((role) => ({
    id: `ui_${role}`,
    login: `ui.${role}`,
    displayName: `UI ${role}`,
    role,
    orgId: role === 'admin' ? null : 'ui_org',
    passwordHash: bcrypt.hashSync('ui-fixture-password-only', 4),
    createdAt: now,
  })).concat([
    // Скрытый аккаунт «Проверка СТП» (e2e/check-account.spec.ts): переключение ролей только у него.
    {
      id: 'u_stp_check',
      login: 'ui.check',
      displayName: 'Проверка СТП',
      role: 'owner',
      orgId: 'org_stp_check',
      checkAccount: true,
      networkAccess: true,
      passwordHash: bcrypt.hashSync('ui-fixture-password-only', 4),
      createdAt: now,
    },
  ]),
  orgs: [
    { id: 'ui_org', settings, createdAt: now },
    { id: 'org_stp_check', checkAccount: true, internal: true, settings: { ...settings, companyName: 'Проверка СТП' }, createdAt: now },
  ],
  projects: [
    {
      id: 'ui_project',
      orgId: 'ui_org',
      name: 'Тестовая квартира',
      clientName: 'UI Client',
      clientPhone: '',
      address: 'Тестовый адрес',
      city: 'Москва',
      createdAt: now,
      updatedAt: now,
      createdBy: 'ui_owner',
    },
  ],
  objects: [
    {
      id: 'ui_room',
      orgId: 'ui_org',
      projectId: 'ui_project',
      roomName: 'Спальня',
      clientName: 'UI Client',
      clientPhone: '',
      address: 'Тестовый адрес',
      city: 'Москва',
      status: 'draft',
      assignedTo: 'ui_crew',
      createdBy: 'ui_owner',
      room: { areaM2: 24 },
      createdAt: now,
      updatedAt: now,
      history: [],
      documents: [],
    },
  ],
  materials: [],
  activity: [],
  toolUsage: {},
};
// Роли продажника и замерщика — для проверок вёрстки по ролям.
for (const role of ['sales', 'measurer']) {
  base.users.push({ ...base.users[0], id: `ui_${role}`, login: `ui.${role}`, displayName: `UI ${role}`, role });
}
// Менеджер StP: внутренний сотрудник в своей внутренней компании, без проектов и комнат.
base.users.push({
  ...base.users[0],
  id: 'ui_stp_manager',
  login: 'ui.stp_manager',
  displayName: 'UI stp_manager',
  role: 'stp_manager',
  orgId: 'org_stp',
});
base.orgs.push({ id: 'org_stp', internal: true, settings: { ...settings, companyName: 'StP', city: '' }, createdAt: now });
// Вторая компания — для проверок видимости: владелец одной компании не видит сотрудников другой.
base.orgs.push({ id: 'ui_org_b', settings: { ...settings, companyName: 'UI other company' }, createdAt: now });
for (const [id, role] of [['owner_b', 'owner'], ['sales_b', 'sales']]) {
  base.users.push({ ...base.users[0], id: `ui_${id}`, login: `ui.${id}`, displayName: `UI ${id}`, role, orgId: 'ui_org_b' });
}
base.objects.push({
  ...base.objects[0],
  id: 'ui_crew_room',
  roomName: 'Гостиная',
  status: 'install',
  room: { areaM2: 24, classBefore: 'below', classAfter: 'V' },
  // Смета с ценами и старые документы: пара «смета + спецификация» и одиночная спецификация.
  estimate: { panels: 16, dowels: 37, panelsCost: 38336, installCost: 36000, dowelsCost: 925, totalCost: 75261 },
  documents: [
    { id: 'legacy_est', versionId: 'legacy_v2', kind: 'estimate', filename: 'UI Client — смета — 2026-10-17.pdf', createdAt: '2026-10-17T10:00:00Z', createdBy: 'ui_owner', hasScheme: true, panels: 16, areaM2: 24, storageKey: 'docs/ui_org/ui_crew_room/legacy_est.pdf' },
    { id: 'legacy_spec_pair', versionId: 'legacy_v2', kind: 'spec', filename: 'UI Client — спецификация — 2026-10-17.pdf', createdAt: '2026-10-17T10:00:00Z', createdBy: 'ui_owner', hasScheme: true, panels: 16, areaM2: 24, storageKey: 'docs/ui_org/ui_crew_room/legacy_spec_pair.pdf' },
    { id: 'legacy_spec_alone', versionId: 'legacy_v1', kind: 'spec', filename: 'UI Client — спецификация — 2026-10-16.pdf', createdAt: '2026-10-16T10:00:00Z', createdBy: 'ui_owner', hasScheme: true, panels: 15, areaM2: 22, storageKey: 'docs/ui_org/ui_crew_room/legacy_spec_alone.pdf' },
  ],
});
base.objects.push({...base.objects[0], id:'ui_measured', roomName:'Кухня', status:'measured', stageOrder:100});
// Закрытые комнаты для плиток «Отказы, %» / «Доведено до монтажа, %» в аналитике.
base.objects.push({
  ...base.objects[0],
  id: 'ui_closed_done',
  roomName: 'Кабинет',
  status: 'closed',
  updatedAt: '2026-11-03T16:00:00Z',
  createdAt: '2026-10-17T09:30:00Z',
  room: { areaM2: 18, classBefore: 'V', classAfter: 'B', answers: { roomType: 'office' } },
  estimate: { panels: 12, totalCost: 100000 },
  refusal: null,
});
base.objects.push({
  ...base.objects[0],
  id: 'ui_closed_refused',
  roomName: 'Детская',
  status: 'closed',
  updatedAt: '2026-10-22T16:00:00Z',
  createdAt: '2026-10-02T09:30:00Z',
  room: { areaM2: 14 },
  refusal: { reasonKey: 'price_too_high', comment: '', at: '2026-10-22T16:00:00Z', by: 'ui_owner' },
});

writeFileSync(process.env.PLATFORM_FILE, JSON.stringify(base));
const { setObjectStoreTransportForTests } =
  await import('../../api/objectStore.js');
const avatars = new Map();
const objectTypes = new Map();
setObjectStoreTransportForTests(async (op) => {
  if (op.action === 'put') {
    avatars.set(op.key, op.body);
    if (op.contentType) objectTypes.set(op.key, op.contentType);
    return {};
  }
  // Подписанный PUT миниатюры: браузер кладёт байты в /test-put/<key>.
  if (op.action === 'sign-put') return `http://127.0.0.1:4181/test-put/${encodeURIComponent(op.key)}`;
  if (op.action === 'head') {
    const b = avatars.get(op.key);
    if (!b) return { missing: true, etag: null, contentLength: null, contentType: null };
    return { missing: false, etag: 'e2e', contentLength: Buffer.byteLength(b), contentType: objectTypes.get(op.key) || 'application/octet-stream' };
  }
  // Удаление материалов/аватаров — только в памяти этого процесса.
  if (op.action === 'delete') {
    avatars.delete(op.key);
    return null;
  }
  if (op.action === 'sign-get')
    return `http://127.0.0.1:4181/test-avatar/${encodeURIComponent(op.key)}`;
  throw new Error('Unexpected storage operation in isolated test');
});
const { handler } = await import('../../api/index.js');
const { resetStoredDocumentsForTests } =
  await import('../../api/platformStore.js');
const { seedAnalyticsEventsForTests } = await import('../../api/index.js');
const { resetRateLimitsForTests } = await import('../../api/security.js');
const server = createServer(async (req, res) => {
  try {
    // Только для проверок: события кладутся как есть. Через обычный вход сервер подставляет личность сам.
    if (req.url === '/__seed-events' && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      await seedAnalyticsEventsForTests(Array.isArray(body.events) ? body.events : []);
      res.writeHead(200);
      res.end('{}');
      return;
    }
    if (req.url === '/__reset' && req.method === 'POST') {
      resetStoredDocumentsForTests();
      resetRateLimitsForTests();
      writeFileSync(process.env.PLATFORM_FILE, JSON.stringify(base));
      avatars.clear();
      objectTypes.clear();
      res.writeHead(200);
      res.end('{}');
      return;
    }
    if (req.url.startsWith('/test-put/')) {
      const cors = {
        'Access-Control-Allow-Origin': 'http://127.0.0.1:4180',
        'Access-Control-Allow-Methods': 'PUT',
        'Access-Control-Allow-Headers': 'Content-Type',
      };
      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors);
        res.end();
        return;
      }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const key = decodeURIComponent(req.url.slice('/test-put/'.length));
      avatars.set(key, Buffer.concat(chunks));
      objectTypes.set(key, String(req.headers['content-type'] || ''));
      res.writeHead(200, cors);
      res.end();
      return;
    }
    if (req.url.startsWith('/test-avatar/')) {
      const b = avatars.get(decodeURIComponent(req.url.slice(13)));
      const key = decodeURIComponent(req.url.slice(13));
      res.writeHead(b ? 200 : 404, {
        'Content-Type': objectTypes.get(key) || 'image/webp',
        'Access-Control-Allow-Origin': 'http://127.0.0.1:4180',
      });
      res.end(b);
      return;
    }
    let body = '';
    for await (const c of req) body += c;
    const url = new URL(req.url, 'http://127.0.0.1:4181');
    const out = await handler({
      httpMethod: req.method,
      path: url.pathname,
      headers: req.headers,
      queryStringParameters: Object.fromEntries(url.searchParams),
      body,
    });
    res.writeHead(out.statusCode, out.headers);
    res.end(out.isBase64Encoded ? Buffer.from(out.body, 'base64') : out.body);
  } catch {
    res.writeHead(500);
    res.end('{}');
  }
});
server.listen(4181, '127.0.0.1');
function close() {
  server.close(() => {
    rmSync(dir, { recursive: true, force: true });
    process.exit();
  });
}
process.on('SIGTERM', close);
process.on('SIGINT', close);
