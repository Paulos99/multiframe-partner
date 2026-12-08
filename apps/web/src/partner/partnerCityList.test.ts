import assert from 'node:assert/strict';
import test from 'node:test';
import { cityOptions, compareCity, filterByCityAndName, sortRows, type SortColumn } from './partnerCityList.ts';

type Row = { name: string; city: string; rooms: number | null };

const rows: Row[] = [
  { name: 'Ярославль Потолки', city: 'Ярославль', rooms: 2 },
  { name: 'Потолки Столицы', city: 'Москва', rooms: null },
  { name: 'Северный Потолок', city: '', rooms: 5 },
  { name: 'Казань Строй', city: 'Казань', rooms: 1 },
  { name: 'Вторая Москва', city: 'Москва', rooms: 3 },
];

const columns: SortColumn<Row>[] = [
  { key: 'name', kind: 'text', value: (row) => row.name },
  { key: 'city', kind: 'city', value: (row) => row.city },
  { key: 'rooms', kind: 'number', value: (row) => row.rooms },
];

test('города по-русски, пустой город в конце при любом направлении', () => {
  assert.deepEqual(
    sortRows(rows, columns, 'city', 'asc').map((row) => row.city),
    ['Казань', 'Москва', 'Москва', 'Ярославль', ''],
  );
  assert.deepEqual(
    sortRows(rows, columns, 'city', 'desc').map((row) => row.city),
    ['Ярославль', 'Москва', 'Москва', 'Казань', ''],
  );
  assert.equal(compareCity('', 'Москва', 'desc'), 1);
  assert.equal(compareCity('Москва', '', 'asc'), -1);
});

test('названия сортируются по-русски, пустое число остаётся в конце', () => {
  assert.deepEqual(sortRows(rows, columns, 'name', 'asc').map((row) => row.name)[0], 'Вторая Москва');
  assert.deepEqual(
    sortRows(rows, columns, 'rooms', 'asc').map((row) => row.rooms),
    [1, 2, 3, 5, null],
  );
  assert.deepEqual(
    sortRows(rows, columns, 'rooms', 'desc').map((row) => row.rooms),
    [5, 3, 2, 1, null],
  );
});

test('фильтр города считает партнёров и ищет по названию', () => {
  assert.deepEqual(cityOptions(rows.map((row) => row.city)), [
    { name: 'Казань', count: 1 },
    { name: 'Москва', count: 2 },
    { name: 'Ярославль', count: 1 },
  ]);
  assert.deepEqual(
    filterByCityAndName(rows, 'Москва', '', (row) => row.city, (row) => row.name).map((row) => row.name),
    ['Потолки Столицы', 'Вторая Москва'],
  );
  assert.deepEqual(
    filterByCityAndName(rows, '', 'ПОТОЛКИ', (row) => row.city, (row) => row.name).map((row) => row.name),
    ['Ярославль Потолки', 'Потолки Столицы'],
  );
  assert.deepEqual(
    filterByCityAndName(rows, '', 'север', (row) => row.city, (row) => row.name).map((row) => row.name),
    ['Северный Потолок'],
  );
  assert.deepEqual(
    filterByCityAndName(rows, 'Казань', 'москва', (row) => row.city, (row) => row.name),
    [],
  );
});
