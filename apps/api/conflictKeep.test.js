import assert from 'node:assert/strict';
import test from 'node:test';
import { keptAreaFromDetail, keptVersionDetail, versionsDiffer } from '../../packages/shared/conflictKeep.js';

test('снимок отвергнутой версии хранит площадь, имя и тип, а не обрывает JSON', () => {
  const detail = keptVersionDetail({
    updatedAt: '2026-11-09T10:00:00.000Z',
    status: 'measured',
    clientName: 'Иванов',
    roomName: 'Спальня',
    clientSummary: 'Калькулятор · 22.5 м²',
    room: { areaM2: 22.5, roomType: 'bedroom' },
    estimate: { panels: 40 },
  });
  const parsed = JSON.parse(detail);
  assert.equal(parsed.areaM2, 22.5);
  assert.equal(parsed.roomType, 'bedroom');
  assert.equal(parsed.roomName, 'Спальня');
  assert.equal(parsed.panels, 40);
  assert.equal(keptAreaFromDetail(detail), 22.5);
  assert.equal(keptAreaFromDetail('не json'), null);
});

test('версии различаются по площади, названию или имени клиента', () => {
  const server = { clientName: 'Иванов', roomName: 'Спальня', room: { areaM2: 18, roomType: 'bedroom' } };
  assert.equal(versionsDiffer(server, { room: { areaM2: 22 } }), true);
  assert.equal(versionsDiffer(server, { room: { areaM2: 18.01 } }), false);
  assert.equal(versionsDiffer(server, { roomName: 'Детская' }), true);
  assert.equal(versionsDiffer(server, { clientName: 'Петров' }), true);
  assert.equal(versionsDiffer(server, { status: 'measured' }), false);
  assert.equal(versionsDiffer(server, { room: { areaM2: 18, roomType: 'kitchen' } }), false);
});
