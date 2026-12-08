import assert from 'node:assert/strict';
import test from 'node:test';
import { cityCatalog } from './partnerCityList.ts';
import { managerDeleteLead } from './stpManagers.ts';
import { assembleToolCompanies } from './toolCompanies.ts';

test('компания с комнатами, но без событий инструментов, остаётся в городах и в списке', () => {
  const orgs = [
    { id: 'a', name: 'Альфа', city: 'Москва' },
    { id: 'b', name: 'Бета', city: 'Москва' },
    { id: 'c', name: 'Гамма', city: 'Москва' },
    { id: 'd', name: 'Дельта', city: 'Москва' },
  ];
  const partners = ['a', 'b', 'c'].map((id) => ({
    orgId: id,
    companyName: id,
    city: '',
    logins: 1,
  }));
  // Дельта есть в комнатах, companyActivity считает её активной, в dash.partners её нет.
  const roster = assembleToolCompanies({ orgs, partners, inactive: [] });
  assert.deepEqual(
    roster.quiet.map((row) => row.name),
    ['Дельта'],
  );
  assert.equal(roster.rows.length, 3);
  assert.equal(roster.rows[0]?.city, 'Москва');
  const catalog = cityCatalog(roster.cities);
  assert.deepEqual(catalog.cities, [{ name: 'Москва', count: 4 }]);
});

test('компания без активности за период не дублируется в списке инструментов', () => {
  const orgs = [{ id: 'e', name: 'Ель', city: 'Казань' }];
  const roster = assembleToolCompanies({
    orgs,
    partners: [],
    inactive: [{ orgId: 'e' }],
  });
  assert.deepEqual(roster.quiet, []);
  assert.deepEqual(cityCatalog(roster.cities).cities, [{ name: 'Казань', count: 1 }]);
});

test('удаление менеджера не повторяет «Менеджер StP», если имя уже с этого начинается', () => {
  assert.equal(
    managerDeleteLead('Виктор Руднев', 'stpmgr1'),
    'Менеджер StP Виктор Руднев (stpmgr1) будет удалён навсегда. Восстановить нельзя.',
  );
  assert.equal(
    managerDeleteLead('Менеджер StP Виктор', 'stpmgr1'),
    'Менеджер StP Виктор (stpmgr1) будет удалён навсегда. Восстановить нельзя.',
  );
});
