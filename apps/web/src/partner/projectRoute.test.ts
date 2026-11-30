import assert from 'node:assert/strict';
import test from 'node:test';
import {
  companyHash,
  portfolioShowing,
  isCalendarHash,
  isLegacyStaffList,
  parseCompanyHash,
  parseProjectHash,
  parseStaffHash,
  projectHash,
  staffHash,
} from './projectRoute.ts';

test('адрес проекта: вкладка по умолчанию «Обзор», комната отдельно', () => {
  assert.deepEqual(parseProjectHash(''), { kind: 'desk' });
  assert.deepEqual(parseProjectHash('#project/ui_project'), {
    kind: 'project',
    projectId: 'ui_project',
    tab: 'overview',
  });
  assert.deepEqual(parseProjectHash('#project/ui_project/work'), {
    kind: 'project',
    projectId: 'ui_project',
    tab: 'work',
  });
  assert.deepEqual(parseProjectHash('#project/ui_project/нет'), {
    kind: 'project',
    projectId: 'ui_project',
    tab: 'overview',
  });
  assert.deepEqual(parseProjectHash('#project/prj%201/room/room%2F1'), {
    kind: 'room',
    projectId: 'prj 1',
    roomId: 'room/1',
  });
  assert.equal(projectHash({ kind: 'desk' }), '');
  assert.equal(projectHash({ kind: 'project', projectId: 'ui_project', tab: 'overview' }), '#project/ui_project/overview');
  assert.equal(
    projectHash({ kind: 'room', projectId: 'ui_project', roomId: 'ui_room' }),
    '#project/ui_project/room/ui_room',
  );
  assert.deepEqual(parseStaffHash('#project/ui_project/overview'), { kind: 'list' });
  assert.deepEqual(parseStaffHash('#staff/ui%20sales'), { kind: 'person', staffId: 'ui sales' });
  assert.equal(staffHash({ kind: 'person', staffId: 'ui sales' }), '#staff/ui%20sales');
  assert.equal(staffHash({ kind: 'list' }), '#company/staff');
});

test('раздел «Компания»: вкладки в адресе и старый адрес списка сотрудников', () => {
  assert.equal(parseCompanyHash('#company/staff'), 'staff');
  assert.equal(parseCompanyHash('#company/about'), 'about');
  assert.equal(parseCompanyHash('#company'), 'about');
  assert.equal(parseCompanyHash('#company/unknown'), 'about');
  assert.equal(parseCompanyHash('#company/portfolio'), 'portfolio');
  assert.equal(parseCompanyHash('#company/portfolio/show'), 'portfolio');
  assert.equal(companyHash('portfolio'), '#company/portfolio');
  assert.equal(portfolioShowing('#company/portfolio'), null);
  assert.equal(portfolioShowing('#company/portfolio/show'), '');
  assert.equal(portfolioShowing('#company/portfolio/show/room%201'), 'room 1');
  assert.equal(parseCompanyHash('#staff/ui_sales'), null);
  assert.equal(parseCompanyHash('#project/p1/overview'), null);
  assert.equal(parseCompanyHash(''), null);
  assert.equal(companyHash('about'), '#company/about');
  assert.equal(isLegacyStaffList('#staff'), true);
  assert.equal(isLegacyStaffList('#staff/'), true);
  assert.equal(isLegacyStaffList('#staff/ui_sales'), false);
  assert.equal(isLegacyStaffList('#company/staff'), false);
  assert.deepEqual(parseStaffHash('#company/staff'), { kind: 'list' });
});

test('адрес сохранённого расчёта комнаты: результаты проблемомера и калькулятора', () => {
  const profile = parseProjectHash('#project/p1/room/r1/result/profile');
  assert.deepEqual(profile, { kind: 'room', projectId: 'p1', roomId: 'r1', view: 'profile' });
  assert.equal(projectHash(profile), '#project/p1/room/r1/result/profile');
  assert.deepEqual(parseProjectHash('#project/p1/room/r1/result/estimate'), {
    kind: 'room',
    projectId: 'p1',
    roomId: 'r1',
    view: 'estimate',
  });
  // Лишнее в адресе не ломает комнату: открывается обычная карточка.
  assert.deepEqual(parseProjectHash('#project/p1/room/r1/result/нет'), { kind: 'room', projectId: 'p1', roomId: 'r1' });
});

test('старый адрес календаря: #calendar', () => {
  assert.equal(isCalendarHash('#calendar'), true);
  assert.equal(isCalendarHash('#calendar/'), true);
  assert.equal(isCalendarHash('#project/p1/overview'), false);
  assert.equal(isCalendarHash(''), false);
});
