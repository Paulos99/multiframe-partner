// Создание скрытого аккаунта «Проверка СТП» на сервере (изменение stp-check-account).
// Запускается внутри контейнера API workflow «Create check account»:
//   printf '%s' '{"login":"…","password":"…"}' | docker compose exec -T api node checkAccountSeed.mjs
// Логин и пароль приходят только через stdin, в командной строке и в журнале их нет.
// Повторный запуск безопасен: без изменений ничего не пишет.
import { ensureCheckAccount } from './index.js';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

try {
  const input = JSON.parse((await readStdin()) || '{}');
  const result = await ensureCheckAccount({ login: input.login, password: input.password });
  console.log(JSON.stringify({ ok: result.ok, created: result.created, updated: result.updated, backup: result.backup }));
} catch (error) {
  console.error('Проверочный аккаунт не создан: ' + (error instanceof Error ? error.message : 'ошибка'));
  process.exitCode = 1;
}
