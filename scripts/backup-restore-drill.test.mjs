import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Проверка восстановления (backup-restore-drill): выбор копии и запрет записи в бакет прода.
const script = fileURLToPath(new URL('./backup-restore-drill.sh', import.meta.url));
const workflow = fileURLToPath(new URL('../.github/workflows/backup-restore-drill.yml', import.meta.url));
const have = (cmd) => spawnSync('sh', ['-c', 'command -v ' + cmd]).status === 0;

test('выбор самой новой папки копии', { skip: !have('bash') }, () => {
  const list = [
    '_backups/20261208T101500Z-v1.3.5/',
    '_backups/materials-latest/',
    '_backups/20261213T120000Z-v1.3.7/',
    '_backups/platform-v2.2026-12-08T1459-before-ilya.json',
    '_backups/check-account-before-20261214T100000Z.json',
    '_backups/20261211T090000Z-v1.3.6/',
    'other/20261230T000000Z-v9/',
  ].join('\n');
  const r = spawnSync('bash', [script, 'select'], { input: list, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '_backups/20261213T120000Z-v1.3.7/');
  const empty = spawnSync('bash', [script, 'select'], { input: '_backups/materials-latest/\n', encoding: 'utf8' });
  assert.equal(empty.stdout.trim(), '');
});

test('скрипт и workflow никогда не пишут в бакет', () => {
  for (const file of [script, workflow]) {
    const text = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    for (const bad of [/\bs3\s+(sync|rm|mv|mb|rb)\b/, /s3api/, /(put|delete|copy)-object/i, /\bs3_read\s+(sync|rm|mv)\b/]) {
      assert.equal(bad.test(text), false, file + ': ' + bad);
    }
    // Каждое копирование: из бакета в локальный файл, никогда в s3://.
    for (const m of text.matchAll(/\b(?:s3|s3_read)\s+cp\s+(\S+)\s+(\S+)/g)) {
      assert.match(m[1], /^"?s3:\/\//, 'источник копирования — бакет');
      assert.doesNotMatch(m[2], /s3:\/\//, 'назначение копирования не бакет');
    }
  }
});

test('прогон на локальном файле: вход и список проектов', { skip: !have('bash') || !have('jq') || !have('curl') }, () => {
  const fixture = fileURLToPath(new URL('./fixtures/restore-drill-platform.json', import.meta.url));
  const api = fileURLToPath(new URL('../apps/api', import.meta.url));
  const r = spawnSync('bash', [script, 'run'], {
    encoding: 'utf8',
    env: { ...process.env, DRILL_LOCAL_FILE: fixture, API_DIR: api, DRILL_PORT: '18097', GITHUB_OUTPUT: '' },
    timeout: 90_000,
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /DRILL_RESULT=ok/);
  assert.match(r.stdout, /DRILL_COUNTS=users=1,orgs=1,objects=1/);
  assert.doesNotMatch(r.stdout + r.stderr, /drill-[A-Za-z0-9]{10,}/);
});
