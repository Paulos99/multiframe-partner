#!/usr/bin/env node
// Доска SDD: читает openspec/changes (и archive), собирает один HTML-файл docs/sdd/board.html.
// Без зависимостей. Запуск из корня репозитория: node tools/sdd-board.mjs [--out путь]
// Статусы: «Ждёт ок» (предложение без отметки), «Одобрено» (в proposal.md есть строка
// «Одобрено Павлом: дата»), «В работе» (отмечена хотя бы одна задача), «Готово» (все задачи
// отмечены или изменение в архиве).
import { readFileSync, readdirSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const outArg = process.argv.indexOf('--out');
const out = outArg > -1 ? process.argv[outArg + 1] : 'docs/sdd/board.html';
const base = join(root, 'openspec', 'changes');
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');

function lastUpdate(dir) {
  try {
    const d = execFileSync('git', ['log', '-1', '--format=%cI', '--', dir], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (d) return new Date(d);
  } catch {}
  const times = readdirSync(dir, { recursive: true }).map((f) => statSync(join(dir, String(f))).mtimeMs);
  return new Date(Math.max(...times));
}

function section(md, title) {
  const m = md.match(new RegExp(`^##+\\s*${title}[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'mi'));
  return m ? m[1].trim() : '';
}

function parseChange(dir, id, archived) {
  const proposal = read(join(dir, 'proposal.md'));
  const design = read(join(dir, 'design.md'));
  const tasksMd = read(join(dir, 'tasks.md'));
  const title = (proposal.match(/^#\s+(.+)$/m) || [, id])[1].replace(/^Proposal:?\s*/i, '') || id;
  const why = section(proposal, 'Why').split(/\n\s*\n/)[0].replace(/\s+/g, ' ');
  const approved = /^\s*\**Одобрено Павлом:?\**\s*(.+)$/im.exec(proposal);
  const groups = [];
  for (const line of tasksMd.split('\n')) {
    if (/^##\s+Workflow follow-up/i.test(line)) break;
    const g = line.match(/^##\s+(.+)/);
    if (g) groups.push({ name: g[1].replace(/^\d+\.\s*/, ''), tasks: [] });
    const t = line.match(/^\s*-\s\[([^\]]*)\]\s+(.+)/);
    if (t) {
      if (!groups.length) groups.push({ name: 'Задачи', tasks: [] });
      groups.at(-1).tasks.push({ done: /^\s*x\s*$/i.test(t[1]), text: t[2].replace(/^\d+(\.\d+)*\s+/, '') });
    }
  }
  const all = groups.flatMap((g) => g.tasks);
  const done = all.filter((t) => t.done).length;
  const impact = section(design, 'Затронутые модули');
  const total = impact.match(/Итого[^:]*:\s*(\d+)[^(]*(\(([^)]*)\))?/i);
  const modules = total && total[3] ? [...total[3].matchAll(/`([^`]+)`/g)].map((m) => m[1]) : [...new Set([...impact.matchAll(/`([^`]+\.[a-z]{2,4})`/g)].map((m) => m[1]))];
  let status = 'proposal';
  if (archived || (all.length && done === all.length)) status = 'done';
  else if (done > 0) status = 'progress';
  else if (approved) status = 'approved';
  return {
    id, title, why, status, done, total: all.length, groups,
    modules, moduleCount: total ? Number(total[1]) : modules.length,
    hasDesign: Boolean(design), hasTasks: all.length > 0, approvedOn: approved?.[1]?.trim(),
    updated: lastUpdate(dir), archived,
  };
}

const changes = [];
if (existsSync(base)) {
  for (const id of readdirSync(base)) {
    const dir = join(base, id);
    if (id === 'archive' || !statSync(dir).isDirectory()) continue;
    changes.push(parseChange(dir, id, false));
  }
  const arch = join(base, 'archive');
  if (existsSync(arch)) for (const id of readdirSync(arch)) {
    const dir = join(arch, id);
    if (statSync(dir).isDirectory()) changes.push(parseChange(dir, id.replace(/^\d{4}-\d{2}-\d{2}-/, ''), true));
  }
}
const order = { proposal: 0, progress: 1, approved: 2, done: 3 };
changes.sort((a, b) => order[a.status] - order[b.status] || b.updated - a.updated);

const LABEL = { proposal: 'Ждёт твоего «ок»', approved: 'Одобрено', progress: 'В работе', done: 'Готово' };
const STEPS = ['Спека', '«Ок» Павла', 'Задачи', 'Готово'];
const stepIndex = { proposal: 0, approved: 1, progress: 2, done: 3 };
const fmt = (d) => d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
const counts = Object.fromEntries(Object.keys(LABEL).map((k) => [k, changes.filter((c) => c.status === k).length]));
const repo = (() => { try { return execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().replace(/.*github\.com[:/]/, '').replace(/\.git$/, ''); } catch { return ''; } })();

const card = (c) => {
  const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
  const tiles = c.groups.flatMap((g) => g.tasks).map((t) => `<i class="${t.done ? 'on' : ''}"></i>`).join('');
  const nextTask = c.groups.flatMap((g) => g.tasks).find((t) => !t.done);
  const steps = STEPS.map((s, i) => `<li class="${i < stepIndex[c.status] || c.status === 'done' ? 'past' : i === stepIndex[c.status] ? 'now' : ''}">${s}</li>`).join('');
  const groups = c.groups.map((g) => `<div class="grp"><h4>${inline(g.name)}</h4><ul>${g.tasks.map((t) => `<li class="${t.done ? 'ok' : ''}">${inline(t.text)}</li>`).join('')}</ul></div>`).join('');
  return `<article class="chg s-${c.status}">
  <header><span class="badge">${LABEL[c.status]}</span><time>${fmt(c.updated)}</time></header>
  <h2>${inline(c.title)}</h2>
  <p class="id"><code>${esc(c.id)}</code></p>
  ${c.why ? `<p class="why">${inline(c.why.length > 260 ? c.why.slice(0, 257) + '…' : c.why)}</p>` : ''}
  <ol class="steps">${steps}</ol>
  <div class="meter"><div class="tiles" style="--n:${Math.max(c.total, 1)}">${tiles || '<i></i>'}</div><b>${c.done}<span> из ${c.total} задач</span></b><em>${pct}%</em></div>
  ${nextTask && c.status !== 'proposal' ? `<p class="next"><span>Дальше:</span> ${inline(nextTask.text)}</p>` : ''}
  <div class="mods"><h3>Graphify: затронуто ${c.moduleCount} ${plural(c.moduleCount)}</h3>${c.modules.length ? `<ul>${c.modules.map((m) => `<li><code>${esc(m)}</code></li>`).join('')}</ul>` : '<p class="muted">Раздел «Затронутые модули (Graphify)» в design.md ещё не заполнен</p>'}</div>
  <details${c.status === 'done' ? '' : ' open'}><summary>План задач</summary>${groups || '<p class="muted">tasks.md ещё нет</p>'}</details>
</article>`;
};
function plural(n) { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'модуль' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'модуля' : 'модулей'; }

const now = new Date();
const html = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Доска SDD${repo ? ' · ' + esc(repo) : ''}</title>
<style>
:root{--plaster:#f4f1ea;--sheet:#fffdf8;--ink:#22252a;--graphite:#5b5f66;--felt:#d9d3c7;--seam:#e8e3d8;--panel:#3f5d55;--panel-soft:#dfe8e3;--amber:#b7791f;--amber-soft:#f6ead2;--clay:#8a4b3a;
--sans:"Golos Text","Segoe UI",system-ui,-apple-system,Roboto,sans-serif;--mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--plaster);color:var(--ink);font:15px/1.5 var(--sans);font-variant-numeric:tabular-nums}
.wrap{max-width:1180px;margin:0 auto;padding:28px 18px 48px}
.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px 24px;border-bottom:1px solid var(--felt);padding-bottom:18px}
.top h1{margin:0;font-size:28px;line-height:1.15;letter-spacing:-.01em;font-weight:700}
.top p{margin:4px 0 0;color:var(--graphite);font-size:13px}
.tally{display:flex;gap:6px;flex-wrap:wrap;margin:0;padding:0;list-style:none}
.tally li{background:var(--sheet);border:1px solid var(--seam);border-radius:8px;padding:6px 10px;font-size:12px;color:var(--graphite)}
.tally b{display:block;font-size:20px;line-height:1.1;color:var(--ink)}
.tally .hot{border-color:var(--amber);background:var(--amber-soft)}
.grid{display:grid;align-items:start;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:16px;margin-top:22px}
.chg{background:var(--sheet);border:1px solid var(--seam);border-radius:12px;padding:18px 18px 14px;box-shadow:0 1px 0 rgba(34,37,42,.04)}
.chg.s-proposal{border-color:#e2c48f;box-shadow:inset 4px 0 0 var(--amber)}
.chg header{display:flex;justify-content:space-between;align-items:center;gap:8px}
.badge{font-size:12px;font-weight:600;padding:3px 9px;border-radius:999px;background:var(--seam);color:var(--graphite)}
.s-proposal .badge{background:var(--amber-soft);color:#7a4f10}.s-progress .badge,.s-approved .badge{background:var(--panel-soft);color:var(--panel)}.s-done .badge{background:var(--panel);color:#fff}
time{font-size:12px;color:var(--graphite)}
h2{font-size:18px;line-height:1.3;margin:10px 0 2px}
.id{margin:0;font-size:12px;color:var(--graphite)}
code{font-family:var(--mono);font-size:.86em;background:#f1ede4;border-radius:4px;padding:1px 4px;word-break:break-word}
.why{margin:10px 0 0;color:#3a3e45;font-size:14px}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;list-style:none;margin:16px 0 0;padding:0;counter-reset:s}
.steps li{counter-increment:s;font-size:11px;color:var(--graphite);border-top:3px solid var(--seam);padding-top:6px}
.steps li::before{content:counter(s) " ";font-family:var(--mono);opacity:.6}
.steps li.past{border-color:var(--panel);color:var(--ink)}.steps li.now{border-color:var(--amber);color:var(--ink);font-weight:600}
.s-done .steps li{border-color:var(--panel)}
.meter{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:10px;margin-top:16px}
.tiles{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:3px;height:22px}
.tiles i{border-radius:3px;background:repeating-linear-gradient(90deg,#ebe6db 0 2px,#e3ddd0 2px 4px)}
.tiles i.on{background:repeating-linear-gradient(90deg,#46665d 0 2px,var(--panel) 2px 4px)}
.meter b{font-size:20px}.meter b span{font-size:12px;font-weight:400;color:var(--graphite)}
.meter em{font-style:normal;font-size:12px;color:var(--graphite);min-width:34px;text-align:right}
.next{margin:10px 0 0;font-size:13px}.next span{color:var(--graphite)}
.mods{margin-top:14px;border-top:1px dashed var(--felt);padding-top:10px}
.mods h3{margin:0 0 6px;font-size:13px;font-weight:600}
.mods ul{margin:0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:4px}
.muted{color:var(--graphite);font-size:13px;margin:0}
details{margin-top:12px;font-size:13px}summary{cursor:pointer;color:var(--panel);font-weight:600}
.grp h4{margin:10px 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--graphite)}
.grp ul{margin:0;padding:0;list-style:none}.grp li{padding:3px 0 3px 22px;position:relative}
.grp li::before{content:"";position:absolute;left:2px;top:7px;width:11px;height:11px;border:1.5px solid var(--felt);border-radius:3px}
.grp li.ok{color:var(--graphite)}.grp li.ok::before{background:var(--panel);border-color:var(--panel)}
.empty{margin-top:24px;padding:24px;border:1px dashed var(--felt);border-radius:12px;color:var(--graphite)}
footer{margin-top:26px;font-size:12px;color:var(--graphite)}
@media (max-width:480px){.wrap{padding:20px 14px 36px}.top h1{font-size:24px}.grid{grid-template-columns:1fr}.tally li{padding:5px 8px}}
</style></head><body><div class="wrap">
<div class="top"><div><h1>Разработка по спекам</h1><p>${repo ? esc(repo) + ' · ' : ''}обновлено ${fmt(now)} (МСК)</p></div>
<ul class="tally"><li class="${counts.proposal ? 'hot' : ''}"><b>${counts.proposal}</b>ждут «ок»</li><li><b>${counts.approved}</b>одобрено</li><li><b>${counts.progress}</b>в работе</li><li><b>${counts.done}</b>готово</li></ul></div>
${changes.length ? `<div class="grid">${changes.map(card).join('\n')}</div>` : '<p class="empty">Изменений пока нет. Новое начинается с <code>openspec new change &lt;имя&gt;</code>.</p>'}
<footer>Собрано из <code>openspec/changes</code> командой <code>node tools/sdd-board.mjs</code>. Модули берутся из раздела «Затронутые модули (Graphify)» в design.md.</footer>
</div></body></html>`;
mkdirSync(dirname(join(root, out)), { recursive: true });
writeFileSync(join(root, out), html);
console.log(`Доска: ${out} · изменений ${changes.length} · ждут «ок» ${counts.proposal}, в работе ${counts.progress}, готово ${counts.done}`);
