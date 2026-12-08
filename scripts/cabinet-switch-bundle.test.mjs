import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CABINET_SWITCH_MARKERS, findCabinetSwitchMarkers } from './cabinet-switch-bundle.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('обычное слово «Кабинеты» проверку не роняет', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mf-switch-clean-'));
  try {
    writeFileSync(join(dir, 'app.js'), 'Кабинеты сети и вкладка Кабинеты');
    writeFileSync(join(dir, 'note.json'), '{"label":"Кабинеты"}');
    assert.deepEqual(findCabinetSwitchMarkers(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('строка переключателя в сборке — ошибка', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mf-switch-hit-'));
  try {
    writeFileSync(join(dir, 'chunk.js'), 'button mf-cabinet-switch-marker');
    const hits = findCabinetSwitchMarkers(dir);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].marker, 'mf-cabinet-switch-marker');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('исходник переключателя содержит все строки, которые ищет прод-проверка', () => {
  const src = readFileSync(join(root, 'apps/web/src/partner/cabinetSwitch/CabinetSwitcher.tsx'), 'utf8');
  for (const marker of CABINET_SWITCH_MARKERS) {
    assert.ok(src.includes(marker), marker);
  }
});
