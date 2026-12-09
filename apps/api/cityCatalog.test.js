import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ensureIndexFromTsv,
  isKnownCity,
  MANUAL_CITY_HINT,
  resolveCity,
  searchCities,
} from '../../packages/shared/cityCatalog.js';
import ruCitiesTsv from '../../packages/shared/data/ru-cities.js';
import cisCitiesTsv from '../../packages/shared/data/cis-cities.js';

const ruFile = readFileSync(new URL('../../packages/shared/data/ru-cities.tsv', import.meta.url), 'utf8');
const cisFile = readFileSync(new URL('../../packages/shared/data/cis-cities.tsv', import.meta.url), 'utf8');
assert.equal(ruCitiesTsv.replace(/\r\n/g, '\n'), ruFile.replace(/\r\n/g, '\n'));
assert.equal(cisCitiesTsv.replace(/\r\n/g, '\n'), cisFile.replace(/\r\n/g, '\n'));
ensureIndexFromTsv(`${ruCitiesTsv}\n${cisCitiesTsv}`);

test('Шуя находится с регионом', () => {
  const hits = searchCities('Шуя');
  assert.equal(hits[0]?.label, 'Шуя — Ивановская область');
  assert.equal(resolveCity('Шуя').city, 'Шуя — Ивановская область');
  assert.equal(resolveCity('шуя').city, 'Шуя — Ивановская область');
  assert.equal(resolveCity('Шуя — Ивановская область').city, 'Шуя — Ивановская область');
});

test('города Беларуси, Казахстана и Узбекистана находятся', () => {
  assert.equal(resolveCity('Минск').city, 'Минск — Минск');
  assert.equal(resolveCity('Алматы').city, 'Алматы — Алматы');
  assert.equal(resolveCity('Ташкент').city, 'Ташкент — Ташкент');
  assert.ok(searchCities('Минск').some((row) => row.name === 'Минск'));
  assert.ok(searchCities('Алматы').some((row) => row.name === 'Алматы'));
  assert.ok(searchCities('Ташкент').some((row) => row.name === 'Ташкент'));
});

test('произвольный текст не принимается', () => {
  const bad = resolveCity('ГГ');
  assert.equal(bad.ok, false);
  assert.equal(bad.message, MANUAL_CITY_HINT);
  assert.equal(isKnownCity('ГГ'), false);
  assert.equal(isKnownCity(''), true);
  assert.equal(isKnownCity('Москва'), true);
  assert.equal(isKnownCity('1'), false);
  const one = resolveCity('1');
  assert.equal(one.ok, false);
  assert.equal(one.message, MANUAL_CITY_HINT);
});

test('одноимённые города требуют регион', () => {
  const ambiguous = resolveCity('Киров');
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.message, /регион/);
  assert.equal(resolveCity('Киров — Кировская область').city, 'Киров — Кировская область');
  const hits = searchCities('Киров');
  assert.ok(hits.length >= 2);
  assert.ok(hits.every((row) => row.label.includes('—')));
});

test('уже сохранённый невалидный город не переписывается', () => {
  assert.deepEqual(resolveCity('ГГ', 'ГГ'), { ok: true, city: 'ГГ' });
  assert.equal(resolveCity('Москва', 'Москва').city, 'Москва');
});

test('города Армении, Азербайджана, Кыргызстана, Таджикистана, Молдовы, Туркменистана и Грузии находятся', () => {
  const expected = [
    ['Ереван', 'Армения'],
    ['Баку', 'Азербайджан'],
    ['Бишкек', 'Кыргызстан'],
    ['Душанбе', 'Таджикистан'],
    ['Кишинёв', 'Молдова'],
    ['Ашхабад', 'Туркменистан'],
    ['Тбилиси', 'Грузия'],
  ];
  for (const [name, country] of expected) {
    assert.equal(resolveCity(name).city, `${name} — ${country}`);
    assert.ok(searchCities(name).some((row) => row.label === `${name} — ${country}`));
  }
  // Ё не обязательна, страна находит города.
  assert.equal(resolveCity('кишинев').city, 'Кишинёв — Молдова');
  assert.ok(searchCities('Грузия', 30).length >= 20);
  assert.ok(searchCities('Армения', 100).filter((r) => r.subject === 'Армения').length >= 25);
});

test('«Город, Страна» из справочника приводится к его подписи', () => {
  assert.equal(resolveCity('Ереван, Армения').city, 'Ереван — Армения');
  assert.equal(resolveCity('Минск, Беларусь').city, 'Минск — Минск');
  assert.equal(resolveCity('Москва, Россия').city, 'Москва — Москва');
  // Одноимённый город в двух странах требует уточнения региона или страны.
  assert.equal(resolveCity('Армавир, Армения').city, 'Армавир — Армения');
  assert.equal(resolveCity('Армавир').ok, false);
  assert.equal(resolveCity('Киров, Россия').ok, false);
});

test('город мира вводится вручную вместе со страной', () => {
  assert.deepEqual(resolveCity('Берлин, Германия'), { ok: true, city: 'Берлин — Германия' });
  assert.deepEqual(resolveCity('  берлин ,  германия  '), { ok: true, city: 'Берлин — Германия' });
  assert.deepEqual(resolveCity('Нью-Йорк — США'), { ok: true, city: 'Нью-Йорк — США' });
  assert.equal(resolveCity('нью-йорк, сша').city, 'Нью-Йорк — США');
  assert.deepEqual(resolveCity('Париж, Франция'), { ok: true, city: 'Париж — Франция' });
  assert.deepEqual(resolveCity('Дубай, Эмираты'), { ok: true, city: 'Дубай — ОАЭ' });
  assert.deepEqual(resolveCity('Урумчи, Китай'), { ok: true, city: 'Урумчи — Китай' });
  assert.deepEqual(resolveCity('Сан-Франциско, Калифорния, США'), {
    ok: true,
    city: 'Сан-Франциско, Калифорния — США',
  });
  // Страны нет в списке: принимаем как текст.
  assert.equal(resolveCity('Тунис-Сити, Атлантида').ok, true);
  assert.equal(isKnownCity('Берлин, Германия'), true);
  // Невалидные старые значения по-прежнему не считаются «из справочника».
  assert.equal(isKnownCity('Берлин'), false);
  // Деревня в стране СНГ, которой нет в справочнике, тоже принимается.
  assert.deepEqual(resolveCity('Новая Деревня, Россия'), { ok: true, city: 'Новая Деревня — Россия' });
});

test('мусор в ручном городе отклоняется', () => {
  for (const junk of [
    'Берлин',
    'Берлин,',
    ',Германия',
    'Берлин, Г',
    '123, Германия',
    'Берлин1, Германия',
    '<script>alert(1)</script>, Германия',
    'Берлин; DROP TABLE, Германия',
    `${'А'.repeat(70)}, Германия`,
    'Берлин, Германия, Земля, Космос',
    'Берлин, 12345',
    '--, Германия',
  ]) {
    const result = resolveCity(junk);
    assert.equal(result.ok, false, junk);
  }
});
