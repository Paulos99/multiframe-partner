/**
 * Справочник городов РФ и остальных стран СНГ + ручной ввод «Город — Страна»
 * для любой страны мира.
 * Данные: packages/shared/data/ru-cities.tsv + cis-cities.tsv
 * Источники: Википедия (CC BY-SA 4.0).
 */
import { canonicalCountry } from './worldCountries.js';

/** @typedef {{ name: string, subject: string, population: number, label: string }} CityRow */

const DASH_SPLIT = /\s*[—–-]\s*/;

/** @type {CityRow[] | null} */
let rows = null;
/** @type {Map<string, CityRow>} */
let byLabel = new Map();
/** @type {Map<string, CityRow | null>} */
let byName = new Map();

export function foldCity(value) {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
    .replace(/\s+/g, ' ');
}

export function cityLabel(name, subject) {
  return `${name} — ${subject}`;
}

export const MANUAL_CITY_HINT =
  'Нет в списке? Впишите город и страну через запятую, например «Берлин, Германия»';

const MANUAL_SPLIT = /\s*,\s*|\s*[—–]\s*|\s+-\s+/;
/** Буквы любого алфавита, пробелы, дефис, апостроф, точка. Начинается и кончается буквой. */
const MANUAL_PART = /^\p{L}(?:[\p{L}\p{M} .'’-]{0,58}\p{L})?$|^\p{L}$/u;
/** Страны СНГ: для них название города из справочника важнее, чем написанная страна. */
const CIS_COUNTRIES = new Set(
  [
    'Россия',
    'Беларусь',
    'Казахстан',
    'Узбекистан',
    'Армения',
    'Азербайджан',
    'Киргизия',
    'Таджикистан',
    'Молдова',
    'Туркменистан',
    'Грузия',
  ].map(foldCity),
);

/** «нью-йорк» → «Нью-Йорк»; если человек уже писал с заглавных, не трогаем. */
function capitalizeLower(part) {
  if (part !== part.toLocaleLowerCase('ru-RU')) return part;
  return part.replace(/(^|[ -])(\p{L})/gu, (_m, sep, ch) => sep + ch.toLocaleUpperCase('ru-RU'));
}

/**
 * Ручной ввод города не из справочника: «Город, Страна» или «Город — Страна».
 * Страна из списка стран мира приводится к каноническому названию,
 * любая другая страна принимается как текст (только буквы, 3–40 знаков).
 * Результат всегда «Город — Страна».
 * @param {string} raw уже нормализованная строка
 * @param {CityRow[] | null} [catalog]
 * @returns {{ ok: true, city: string } | { ok: false, message: string }}
 */
export function parseManualCity(raw, catalog = rows) {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  const bad = { ok: false, message: MANUAL_CITY_HINT };
  if (!text || text.length > 120) return bad;
  const parts = text.split(MANUAL_SPLIT).map((p) => p.trim());
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !p)) return bad;
  if (!parts.every((p) => MANUAL_PART.test(p) && p.length <= 60)) return bad;
  const countryRaw = parts[parts.length - 1];
  const cityParts = parts.slice(0, -1);
  const known = canonicalCountry(countryRaw);
  if (!known && (countryRaw.length < 3 || countryRaw.length > 40)) return bad;
  const country = known ?? countryRaw;
  if (cityParts.length === 1 && catalog && CIS_COUNTRIES.has(foldCity(country))) {
    const key = foldCity(cityParts[0]);
    const matches = catalog.filter((row) => foldCity(row.name) === key);
    if (matches.length === 1) return { ok: true, city: matches[0].label };
    const sameCountry = matches.filter((row) => foldCity(row.subject) === foldCity(country));
    if (sameCountry.length === 1) return { ok: true, city: sameCountry[0].label };
    if (matches.length > 1) {
      return {
        ok: false,
        message: 'Несколько городов с таким названием — выберите с регионом',
      };
    }
  }
  return { ok: true, city: `${cityParts.map(capitalizeLower).join(', ')} — ${country}` };
}

/** @param {string} text */
export function parseCityTsv(text) {
  /** @type {CityRow[]} */
  const list = [];
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const [name, subject, population] = trimmed.split('\t');
    if (!name || !subject) continue;
    list.push({
      name,
      subject,
      population: Number(population) || 0,
      label: cityLabel(name, subject),
    });
  }
  return list;
}

/** @param {string} text */
export function ensureIndexFromTsv(text) {
  rows = parseCityTsv(text);
  byLabel = new Map();
  byName = new Map();
  for (const row of rows) {
    byLabel.set(foldCity(row.label), row);
    const key = foldCity(row.name);
    if (!byName.has(key)) byName.set(key, row);
    else byName.set(key, null);
  }
}

export function citiesReady() {
  return Array.isArray(rows) && rows.length > 0;
}

/**
 * @param {string} query
 * @param {number} [limit]
 * @returns {CityRow[]}
 */
export function searchCities(query, limit = 8) {
  if (!rows) return [];
  const q = foldCity(query);
  if (!q) return [];
  /** @type {Array<{ rank: number, row: CityRow }>} */
  const hits = [];
  for (const row of rows) {
    const name = foldCity(row.name);
    const subject = foldCity(row.subject);
    let rank = 99;
    if (name.startsWith(q)) rank = 0;
    else if (name.includes(q)) rank = 1;
    else if (subject.includes(q)) rank = 2;
    else continue;
    hits.push({ rank, row });
  }
  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.row.population - a.row.population ||
      a.row.name.localeCompare(b.row.name, 'ru'),
  );
  return hits.slice(0, limit).map((hit) => hit.row);
}

/**
 * Пустая строка допустима.
 * Если текст совпадает с уже сохранённым значением — оставляем его,
 * даже когда города нет в справочнике (старые карточки не переписываем).
 * @param {unknown} input
 * @param {unknown} [previous]
 * @returns {{ ok: true, city: string } | { ok: false, message: string }}
 */
export function resolveCity(input, previous) {
  const raw = String(input ?? '').trim().replace(/\s+/g, ' ');
  const prev = previous == null ? null : String(previous).trim();
  if (!raw) return { ok: true, city: '' };
  if (prev != null && raw === prev) return { ok: true, city: prev };
  if (!rows) {
    return { ok: false, message: 'Справочник городов ещё загружается' };
  }
  const folded = foldCity(raw);
  const direct = byLabel.get(folded);
  if (direct) return { ok: true, city: direct.label };

  const parts = raw.split(DASH_SPLIT).filter(Boolean);
  if (parts.length === 2) {
    const nameF = foldCity(parts[0]);
    const subjectF = foldCity(parts[1]);
    const found = rows.find(
      (row) => foldCity(row.name) === nameF && foldCity(row.subject) === subjectF,
    );
    if (found) return { ok: true, city: found.label };
  }

  if (byName.has(folded)) {
    const named = byName.get(folded);
    if (named) return { ok: true, city: named.label };
    return {
      ok: false,
      message: 'Несколько городов с таким названием — выберите с регионом',
    };
  }
  return parseManualCity(raw, rows);
}

/** @param {unknown} input */
export function isKnownCity(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return true;
  const resolved = resolveCity(raw, null);
  return resolved.ok;
}
