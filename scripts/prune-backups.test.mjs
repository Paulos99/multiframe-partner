import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Логика чистки копий проверяется на поддельном aws (bash + jq), без сети.
const script = fileURLToPath(new URL('./prune-backups.test.sh', import.meta.url));
const have = (cmd) => spawnSync('sh', ['-c', 'command -v ' + cmd]).status === 0;

test('prune-backups.sh: выбор папок, пачки по 1000, проба, ошибки', { skip: !have('bash') || !have('jq') }, () => {
  const r = spawnSync('bash', [script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ВСЕ ПРОВЕРКИ ПРОШЛИ/);
});
