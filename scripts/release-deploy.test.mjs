import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realRelease = path.join(root, 'deploy/release.sh');
const realRollback = path.join(root, 'deploy/rollback.sh');
const token = 'sekret-registry-token';

function gitEnv(dir) {
  return {
    PATH: process.env.PATH,
    HOME: dir,
    LANG: 'C.UTF-8',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(dir, 'empty-gitconfig'),
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
}

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-release-'));
  fs.writeFileSync(path.join(dir, 'empty-gitconfig'), '');
  const bare = path.join(dir, 'origin.git');
  const work = path.join(dir, 'work');
  const bin = path.join(dir, 'bin');
  const dockerLog = path.join(dir, 'docker.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(dockerLog, '');
  fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >> "$DOCKER_LOG"
prev=""
for a in "$@"; do
  if [ "$prev" = "-f" ] && [ -f "$a" ]; then
    printf 'FILE %s\\n' "$a" >> "$DOCKER_LOG"
    cat "$a" >> "$DOCKER_LOG"
  fi
  prev="$a"
done
if [ "$1" = "login" ]; then
  data=$(cat || true)
  if [ -n "$data" ]; then
    echo LOGIN_STDIN=yes >> "$DOCKER_LOG"
  else
    echo LOGIN_STDIN=empty >> "$DOCKER_LOG"
  fi
fi
if [ "\${DOCKER_PULL_FAIL:-0}" = "1" ]; then
  case " $* " in
    *" pull "*)
      echo PULL_FAIL >> "$DOCKER_LOG"
      exit 1
      ;;
  esac
fi
exit 0
`);
  fs.writeFileSync(path.join(bin, 'curl'), `#!/bin/sh
url=""
for a in "$@"; do url="$a"; done
case "$url" in
  *version.json*) printf '{"id":"%s"}\\n' "\${CURL_VERSION_ID:-missing}" ;;
  *health*) printf '%s\\n' '{"ok":true}' ;;
  *) exit 1 ;;
esac
exit 0
`);
  fs.writeFileSync(path.join(bin, 'sleep'), '#!/bin/sh\nexit 0\n');
  for (const name of ['docker', 'curl', 'sleep']) {
    fs.chmodSync(path.join(bin, name), 0o755);
  }
  const git = (args, cwd = work) => execFileSync('git', args, { cwd, env: gitEnv(dir), stdio: 'pipe' });
  git(['init', '--bare', '-b', 'main', bare], dir);
  git(['init', '-b', 'main', work], dir);
  git(['remote', 'add', 'origin', bare]);
  fs.mkdirSync(path.join(work, 'deploy'));
  fs.writeFileSync(
    path.join(work, 'deploy/docker-compose.yml'),
    'name: multiframe-cabinet\nservices:\n  api:\n    image: example/api:local\n  web:\n    image: example/web:local\n',
  );
  fs.writeFileSync(path.join(work, 'deploy/release.sh'), '#!/bin/bash\necho OLD\n');
  fs.copyFileSync(realRollback, path.join(work, 'deploy/rollback.sh'));
  fs.chmodSync(path.join(work, 'deploy/release.sh'), 0o755);
  fs.chmodSync(path.join(work, 'deploy/rollback.sh'), 0o755);
  git(['add', 'deploy']);
  git(['commit', '-m', 'old']);
  git(['tag', 'v1.0.0']);
  fs.copyFileSync(realRelease, path.join(work, 'deploy/release.sh'));
  fs.chmodSync(path.join(work, 'deploy/release.sh'), 0o755);
  git(['add', 'deploy/release.sh']);
  git(['commit', '-m', 'new']);
  git(['tag', 'v1.0.1']);
  git(['push', 'origin', 'main', '--tags']);
  const envFile = path.join(work, 'deploy/.env');
  fs.writeFileSync(envFile, 'WEB_PORT=8081\n');
  fs.chmodSync(envFile, 0o600);
  fs.mkdirSync(path.join(work, '.release'));
  fs.writeFileSync(path.join(work, '.release/current'), 'v1.0.0\n');
  return { dir, work, bin, dockerLog };
}

function run(repo, script, args, extra = {}) {
  fs.writeFileSync(repo.dockerLog, '');
  const env = {
    PATH: `${repo.bin}:${process.env.PATH}`,
    HOME: repo.dir,
    TMPDIR: path.join(repo.dir, 'tmp'),
    LANG: 'C.UTF-8',
    DOCKER_LOG: repo.dockerLog,
    CURL_VERSION_ID: extra.curlId ?? 'v1.0.1',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(repo.dir, 'empty-gitconfig'),
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  fs.mkdirSync(env.TMPDIR, { recursive: true });
  Object.assign(env, extra.env ?? {});
  const res = spawnSync('bash', [path.join(repo.work, 'deploy', script), ...args], {
    cwd: repo.work,
    env,
    encoding: 'utf8',
    timeout: 20000,
  });
  return { ...res, log: fs.readFileSync(repo.dockerLog, 'utf8') };
}

function assertNoToken(result) {
  const blob = `${result.stdout ?? ''}\n${result.stderr ?? ''}\n${result.log ?? ''}`;
  assert.equal(blob.includes(token), false, blob);
}

test('по умолчанию образы скачиваются, сборки на сервере нет', () => {
  const repo = makeRepo();
  const result = run(repo, 'release.sh', ['v1.0.1']);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.log}`);
  assert.match(result.log, /pull api web/);
  assert.match(result.log, /up -d --no-build/);
  assert.doesNotMatch(result.log, /--build/);
  assert.match(result.log, /ghcr\.io\/paulos99\/multiframe-partner-web:v1\.0\.1/);
  assert.match(result.log, /ghcr\.io\/paulos99\/multiframe-partner-api:v1\.0\.1/);
  assert.equal(fs.readFileSync(path.join(repo.work, '.release/current'), 'utf8').trim(), 'v1.0.1');
  assert.equal(fs.readFileSync(path.join(repo.work, '.release/previous'), 'utf8').trim(), 'v1.0.0');
});

test('старая метка не возвращает скрипт, который собирает образы на сервере', () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo.work, '.release/current'), 'v1.0.1\n');
  const result = run(repo, 'release.sh', ['v1.0.0'], { curlId: 'v1.0.0' });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.log}`);
  assert.match(result.log, /multiframe-partner-web:v1\.0\.0/);
  assert.match(result.log, /--no-build/);
  assert.doesNotMatch(result.log, /--build/);
  const installed = fs.readFileSync(path.join(repo.work, 'deploy/release.sh'), 'utf8');
  assert.match(installed, /без сборки на сервере/);
  assert.doesNotMatch(installed, /^echo OLD$/m);
});

test('BUILD_LOCAL=1 собирает на сервере и не скачивает образы', () => {
  const repo = makeRepo();
  const result = run(repo, 'release.sh', ['v1.0.1'], { env: { BUILD_LOCAL: '1' } });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.log}`);
  assert.match(result.log, /up -d --build/);
  assert.doesNotMatch(result.log, /\bpull\b/);
});

test('BUILD_LOCAL=1 в deploy/.env включает сборку, BUILD_LOCAL=0 в окружении важнее', () => {
  const repo = makeRepo();
  fs.appendFileSync(path.join(repo.work, 'deploy/.env'), 'BUILD_LOCAL=1\n');
  const built = run(repo, 'release.sh', ['v1.0.1']);
  assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
  assert.match(built.log, /--build/);

  fs.writeFileSync(path.join(repo.work, '.release/current'), 'v1.0.0\n');
  const pulled = run(repo, 'release.sh', ['v1.0.1'], { env: { BUILD_LOCAL: '0' } });
  assert.equal(pulled.status, 0, `${pulled.stdout}\n${pulled.stderr}`);
  assert.match(pulled.log, /--no-build/);
  assert.doesNotMatch(pulled.log, /--build/);
});

test('неудачная проверка возвращает предыдущую метку скачиванием, без сборки', () => {
  const repo = makeRepo();
  const result = run(repo, 'release.sh', ['v1.0.1'], { curlId: 'v9.9.9' });
  assert.equal(result.status, 1);
  assert.match(result.log, /multiframe-partner-web:v1\.0\.1/);
  assert.match(result.log, /multiframe-partner-web:v1\.0\.0/);
  assert.doesNotMatch(result.log, /--build/);
  assert.equal(fs.readFileSync(path.join(repo.work, '.release/current'), 'utf8').trim(), 'v1.0.0');
  assert.equal(fs.existsSync(path.join(repo.work, '.release/previous')), false);
});

test('rollback.sh скачивает предыдущую метку', () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo.work, '.release/current'), 'v1.0.1\n');
  fs.writeFileSync(path.join(repo.work, '.release/previous'), 'v1.0.0\n');
  const result = run(repo, 'rollback.sh', [], { curlId: 'v1.0.0' });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.log}`);
  assert.match(result.log, /multiframe-partner-api:v1\.0\.0/);
  assert.match(result.log, /--no-build/);
  assert.doesNotMatch(result.log, /--build/);
  assert.equal(fs.readFileSync(path.join(repo.work, '.release/current'), 'utf8').trim(), 'v1.0.0');
  assert.equal(fs.readFileSync(path.join(repo.work, '.release/previous'), 'utf8').trim(), 'v1.0.1');
});

test('неудачное скачивание новой метки не запускает сборку и не подменяет контейнеры', () => {
  const repo = makeRepo();
  const result = run(repo, 'release.sh', ['v1.0.1'], { env: { DOCKER_PULL_FAIL: '1' } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Не удалось скачать/);
  assert.match(result.log, /PULL_FAIL/);
  assert.doesNotMatch(result.log, /up -d/);
  assert.equal(fs.readFileSync(path.join(repo.work, '.release/current'), 'utf8').trim(), 'v1.0.0');
});

test('откат без образа в реестре поднимает уже собранный и не собирает новый', () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo.work, '.release/current'), 'v1.0.1\n');
  fs.writeFileSync(path.join(repo.work, '.release/previous'), 'v1.0.0\n');
  const result = run(repo, 'rollback.sh', [], { curlId: 'v1.0.0', env: { DOCKER_PULL_FAIL: '1' } });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.log}`);
  assert.match(result.stderr, /уже собранный/);
  assert.match(result.log, /PULL_FAIL/);
  assert.match(result.log, /up -d --no-build/);
  assert.doesNotMatch(result.log, /--build/);
  assert.equal(fs.readFileSync(path.join(repo.work, '.release/current'), 'utf8').trim(), 'v1.0.0');
});

test('правка чужого файла запрещена, правка только скрипта установки — нет', () => {
  const repo = makeRepo();
  fs.appendFileSync(path.join(repo.work, 'deploy/docker-compose.yml'), '\n# local\n');
  const dirty = run(repo, 'release.sh', ['v1.0.1']);
  assert.equal(dirty.status, 1);
  assert.match(dirty.stderr, /правки кода/);

  const clean = makeRepo();
  fs.appendFileSync(path.join(clean.work, 'deploy/release.sh'), '\n# overlay\n');
  const overlaid = run(clean, 'release.sh', ['v1.0.1']);
  assert.equal(overlaid.status, 0, `${overlaid.stdout}\n${overlaid.stderr}`);
  assert.match(fs.readFileSync(path.join(clean.work, 'deploy/release.sh'), 'utf8'), /# overlay/);
});

test('токен реестра не печатается и не попадает в аргументы docker', () => {
  const repo = makeRepo();
  const result = run(repo, 'release.sh', ['v1.0.1'], { env: { REGISTRY_TOKEN: token, REGISTRY_USER: 'paulos99' } });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.log}`);
  assert.match(result.log, /login ghcr\.io/);
  assert.match(result.log, /--password-stdin/);
  assert.match(result.log, /LOGIN_STDIN=yes/);
  assertNoToken(result);
});

test('токен в deploy/.env отклоняется и не печатается', () => {
  const repo = makeRepo();
  fs.appendFileSync(path.join(repo.work, 'deploy/.env'), `REGISTRY_TOKEN=${token}\n`);
  const result = run(repo, 'release.sh', ['v1.0.1']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /нельзя хранить/);
  assertNoToken(result);
  assert.equal(result.log.includes('login'), false);
});

test('ssh-with-registry не печатает токен даже при трассировке', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-ssh-'));
  const argsFile = path.join(dir, 'args');
  const stdinFile = path.join(dir, 'stdin');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'ssh'),
    `#!/bin/sh\nprintf '%s\\n' "$*" > ${JSON.stringify(argsFile)}\ncat > ${JSON.stringify(stdinFile)}\nexit 0\n`,
  );
  fs.chmodSync(path.join(bin, 'ssh'), 0o755);
  const res = spawnSync('bash', ['-x', path.join(root, 'deploy/ssh-with-registry.sh')], {
    input: 'echo remote-ok\n',
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: dir,
      TARGET: 'deploy@10.0.0.5',
      REGISTRY_TOKEN: token,
      REGISTRY_USER: '',
      TAG: 'v1.3.0',
      IMAGE_PREFIX: 'ghcr.io/Paulos99',
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(`${res.stdout}\n${res.stderr}`.includes(token), false, res.stderr);
  const args = fs.readFileSync(argsFile, 'utf8');
  assert.equal(args.includes(token), false);
  assert.match(args, /deploy@10\.0\.0\.5/);
  assert.doesNotMatch(args, /ProxyCommand|REGISTRY_TOKEN/);
  const stdin = fs.readFileSync(stdinFile, 'utf8');
  assert.match(stdin, new RegExp(`REGISTRY_TOKEN=.*${token}`));
  assert.match(stdin, /REGISTRY_USER=paulos99/);
  assert.match(stdin, /IMAGE_PREFIX=ghcr\.io\/paulos99/);
  assert.match(stdin, /echo remote-ok/);

  const bad = spawnSync('bash', [path.join(root, 'deploy/ssh-with-registry.sh')], {
    input: 'echo no\n',
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: dir,
      TARGET: '-oProxyCommand=curl',
      REGISTRY_TOKEN: token,
    },
  });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /Некорректный адрес SSH/);
  assert.equal(`${bad.stdout}\n${bad.stderr}`.includes(token), false);
  assert.equal(`${bad.stdout}\n${bad.stderr}`.includes('ProxyCommand'), false);
});

test('workflow выкладки собирает образы в Actions и не собирает их на ВМ', () => {
  const live = fs.readFileSync(path.join(root, '.github/workflows/deploy-prod.yml'), 'utf8');
  const copy = fs.readFileSync(path.join(root, 'deploy/github-workflows/deploy-prod.yml'), 'utf8');
  assert.equal(live, copy);
  assert.match(live, /id: release[\s\S]*timeout-minutes:\s*15/);
  assert.match(live, /failure\(\) \|\| cancelled\(\)/);
  assert.match(live, /steps\.release\.outcome == 'cancelled'/);
  assert.match(live, /steps\.health\.outcome == 'cancelled'/);
  assert.match(live, /packages:\s*write/);
  assert.match(live, /multiframe-partner-web/);
  assert.match(live, /multiframe-partner-api/);
  assert.match(live, /PROD_REGISTRY_TOKEN/);
  assert.match(live, /password-stdin/);
  assert.match(live, /BUILD_LOCAL=0/);
  assert.match(live, /linux\/amd64/);
  assert.match(live, /provenance=false/);
  assert.match(live, /ssh-with-registry\.sh/);
  assert.match(live, /--build-arg/);
  assert.doesNotMatch(live, /--build(?!-arg)/);
  assert.match(live, /partner\.stp-multiframe\.ru\/cabinet-api\/health/);
  assert.doesNotMatch(live, /echo [^\n]*REGISTRY_TOKEN/);
  assert.doesNotMatch(live, /echo [^\n]*GITHUB_TOKEN/);
  const compose = fs.readFileSync(path.join(root, 'deploy/docker-compose.yml'), 'utf8');
  assert.match(compose, /image: \$\{API_IMAGE:-ghcr\.io\/paulos99\/multiframe-partner-api\}:\$\{BUILD_ID:-local\}/);
  assert.match(compose, /image: \$\{WEB_IMAGE:-ghcr\.io\/paulos99\/multiframe-partner-web\}:\$\{BUILD_ID:-local\}/);
  assert.match(compose, /dockerfile: deploy\/Dockerfile\.api/);
  assert.match(compose, /dockerfile: deploy\/Dockerfile\.web/);
});
