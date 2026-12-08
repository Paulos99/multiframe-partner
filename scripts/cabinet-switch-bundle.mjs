/**
 * Прод-сборка не должна содержать переключатель демо-кабинетов.
 * Ищет строки, которые есть только в apps/web/src/partner/cabinetSwitch/CabinetSwitcher.tsx.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CABINET_SWITCH_MARKERS = [
  'mf-cabinet-switch-marker',
  'Партнёр (владелец компании)',
  'Менеджер партнёра',
  'Монтажник/бригада',
  'Демо-кабинеты',
];

const TEXT_EXT = new Set(['.js', '.mjs', '.css', '.html', '.json', '.map', '.txt', '.svg']);

/** @param {string} dir */
export function findCabinetSwitchMarkers(dir) {
  /** @type {{ file: string, marker: string }[]} */
  const hits = [];
  const walk = (path) => {
    for (const name of readdirSync(path)) {
      const full = join(path, name);
      const info = statSync(full);
      if (info.isDirectory()) {
        walk(full);
        continue;
      }
      if (!TEXT_EXT.has(extname(name)) || info.size > 20_000_000) continue;
      const text = readFileSync(full, 'utf8');
      for (const marker of CABINET_SWITCH_MARKERS) {
        if (text.includes(marker)) hits.push({ file: full, marker });
      }
    }
  };
  walk(dir);
  return hits;
}

const invokedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Укажите каталог сборки: node scripts/cabinet-switch-bundle.mjs <dist>');
    process.exit(1);
  }
  let hits;
  try {
    hits = findCabinetSwitchMarkers(dir);
  } catch (error) {
    console.error(`Не удалось прочитать сборку ${dir}: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
  if (hits.length) {
    console.error('В прод-сборке найден переключатель кабинетов:');
    for (const hit of hits) console.error(`  ${hit.marker} — ${hit.file}`);
    process.exit(1);
  }
  console.log('Переключателя кабинетов в сборке нет.');
}
