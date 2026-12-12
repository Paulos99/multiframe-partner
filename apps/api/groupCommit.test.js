// Одновременные сохранения одного документа: одна выгрузка на пачку, ни одна правка не теряется.
// Плюс слияние заметок комнаты и заявок сотрудников, которые раньше затирали друг друга.
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { documentEtag, normalizeEtag, setObjectStoreTransportForTests } from './objectStore.js';
import { loadStoredDocument, mergePlatformDocument, resetStoredDocumentsForTests, saveStoredDocument } from './platformStore.js';

process.env.PARTNERS_BUCKET = 'test-partners';
process.env.YC_ACCESS_KEY_ID = 'YCAJEtestaccesskey123';
process.env.YC_SECRET_ACCESS_KEY = 'test-secret-key-with-enough-length';
process.env.YC_REGION = 'ru-central1';
delete process.env.DOC_FRESH_MS;

const store = new Map();
let puts = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

setObjectStoreTransportForTests(async (op) => {
  const body = store.get(op.key);
  if (op.action === 'head') {
    return body === undefined
      ? { missing: true, etag: null, contentLength: null, contentType: null }
      : { missing: false, etag: documentEtag(body), contentLength: body.length, contentType: 'application/json' };
  }
  if (op.action === 'get') return body === undefined ? null : body;
  if (op.action === 'put') {
    puts += 1;
    await sleep(20);
    const current = store.get(op.key);
    const fail = (op.ifNoneMatch === '*' && current !== undefined) || (op.ifMatch && (current === undefined || normalizeEtag(documentEtag(current)) !== normalizeEtag(op.ifMatch)));
    if (fail) throw Object.assign(new Error('Precondition Failed'), { name: 'PreconditionFailed', status: 412 });
    store.set(op.key, String(op.body));
    return { etag: documentEtag(String(op.body)) };
  }
  return null;
});

const spec = {
  key: () => 'platform-v2.json',
  accept: (parsed) => Boolean(parsed?.users && parsed?.orgs),
  fallback: () => ({ users: [], orgs: [], objects: [] }),
  merge: mergePlatformDocument,
};
const room = { id: 'obj_1', orgId: 'org_1', updatedAt: '2026-12-09T10:00:00.000Z', notes: [] };

beforeEach(() => {
  store.clear();
  puts = 0;
  resetStoredDocumentsForTests();
  store.set('platform-v2.json', JSON.stringify({ users: [], orgs: [{ id: 'org_1' }], objects: [room], staffJoinRequests: [] }));
});

test('30 одновременных заметок к одной комнате: все сохранены, выгрузок меньше, чем правок', async () => {
  const copies = await Promise.all(Array.from({ length: 30 }, () => loadStoredDocument(spec)));
  await Promise.all(
    copies.map((doc, i) => {
      const obj = doc.objects[0];
      doc.objects[0] = { ...obj, notes: [...obj.notes, { id: `note_${i}`, text: `n${i}`, at: `2026-12-09T10:00:${String(i).padStart(2, '0')}.000Z` }] };
      return saveStoredDocument(spec, doc, doc);
    }),
  );
  const saved = JSON.parse(store.get('platform-v2.json'));
  assert.equal(saved.objects[0].notes.length, 30);
  assert.deepEqual(saved.objects[0].notes.map((n) => n.id), Array.from({ length: 30 }, (_, i) => `note_${i}`));
  assert.ok(puts < 30, `выгрузок ${puts}`);
  // Каждый запрос получил итоговую версию со всеми заметками.
  for (const doc of copies) assert.equal(doc.objects[0].notes.length, 30);
});

test('две одновременные заявки сотрудников в компанию обе остаются', async () => {
  const [a, b] = await Promise.all([loadStoredDocument(spec), loadStoredDocument(spec)]);
  a.staffJoinRequests.push({ id: 'join_a', status: 'pending' });
  b.staffJoinRequests.push({ id: 'join_b', status: 'pending' });
  await Promise.all([saveStoredDocument(spec, a, a), saveStoredDocument(spec, b, b)]);
  const saved = JSON.parse(store.get('platform-v2.json'));
  assert.deepEqual(saved.staffJoinRequests.map((r) => r.id).sort(), ['join_a', 'join_b']);
});

test('удалённая заметка не возвращается, когда параллельно добавили другую', () => {
  const base = { objects: [{ ...room, notes: [{ id: 'old', at: '1' }] }] };
  const desired = { objects: [{ ...room, notes: [] }] };
  const fresh = { objects: [{ ...room, notes: [{ id: 'old', at: '1' }, { id: 'new', at: '2' }] }] };
  const out = mergePlatformDocument(base, desired, fresh);
  assert.deepEqual(out.objects[0].notes.map((n) => n.id), ['new']);
});

test('одиночная запись без гонки оставляет запросу тот же экземпляр', async () => {
  const doc = await loadStoredDocument(spec);
  const objects = doc.objects;
  doc.orgs.push({ id: 'org_2' });
  const saved = await saveStoredDocument(spec, doc, doc);
  assert.equal(saved, doc);
  assert.equal(doc.objects, objects);
  assert.equal(puts, 1);
});
