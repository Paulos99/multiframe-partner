import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Оповещения о падении прода, всплеске 5xx, сторож и место в хранилище: поддельные curl, docker, crontab.
const script = fileURLToPath(new URL('./prod-monitor.test.sh', import.meta.url));
const have = (cmd) => spawnSync('sh', ['-c', 'command -v ' + cmd]).status === 0;

test('prod-monitor, watchdog, storage-watch, telegram-alert: логика оповещений', { skip: !have('bash') || !have('jq') }, () => {
  const r = spawnSync('bash', [script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ВСЕ ПРОВЕРКИ ПРОШЛИ/);
});
