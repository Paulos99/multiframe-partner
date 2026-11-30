/**
 * Full demo dataset for leadership pitch: two ceiling partners + ~30 days of work.
 * Used by defaultPlatform() and POST /admin/demo/reset.
 * «Потолки Столицы» получают отдельные демо-события и одного сотрудника без входа,
 * чтобы агрегаты были round(Северный Потолок × 1.3).
 */
import bcrypt from 'bcryptjs';
import { boostCapitalEvents, boostCapitalStaff } from '../../packages/shared/demoAnalyticsBoost.js';
import { demoHistoryReady, supplementDemoHistory } from '../../packages/shared/demoHistory.js';
import { applyAutoArchive } from '../../packages/shared/autoArchive.js';
import { groupOrphanRooms } from '../../packages/shared/groupProjects.js';
import { DEMO_PERSONAL_NAMES } from '../../packages/shared/personName.js';
import { STP_MANAGER_ROLE, STP_ORG_ID, STP_ORG_NAME } from '../../packages/shared/rolePermissions.js';
import { sealDisabledDemoUsers } from './sealDemoUsers.js';

const OFFICIAL_PANEL = 2396;
const OFFICIAL_M2 = 5990;
const DEFAULT_INSTALL = 1500;
const DEFAULT_DOWEL = 25;
const PANEL_AREA = 0.75 * 0.55;

export const DEMO_ACCOUNTS = [
  { login: 'admin', password: 'admin1234', role: 'admin', company: 'StP', label: 'Admin StP' },
  { login: 'stpmgr1', password: 'exec1234', role: 'stp_manager', company: 'StP', label: 'Менеджер StP' },
  {
    login: 'partner1',
    password: 'demo1234',
    role: 'owner',
    company: 'Потолки Столицы',
    label: 'Владелец · Потолки Столицы',
  },
  {
    login: 'sales1',
    password: 'exec1234',
    role: 'sales',
    company: 'Потолки Столицы',
    label: 'Менеджер · Потолки Столицы',
  },
  {
    login: 'exec1',
    password: 'exec1234',
    role: 'measurer',
    company: 'Потолки Столицы',
    label: 'Замерщик · Потолки Столицы',
  },
  {
    login: 'crew1',
    password: 'exec1234',
    role: 'crew',
    company: 'Потолки Столицы',
    label: 'Монтажник · Потолки Столицы',
  },
  {
    login: 'partner2',
    password: 'demo1234',
    role: 'owner',
    company: 'Северный Потолок',
    label: 'Владелец · Северный Потолок',
  },
  {
    login: 'sales2',
    password: 'exec1234',
    role: 'sales',
    company: 'Северный Потолок',
    label: 'Менеджер · Северный Потолок',
  },
  {
    login: 'exec2',
    password: 'exec1234',
    role: 'measurer',
    company: 'Северный Потолок',
    label: 'Замерщик · Северный Потолок',
  },
  {
    login: 'crew2',
    password: 'exec1234',
    role: 'crew',
    company: 'Северный Потолок',
    label: 'Монтажник · Северный Потолок',
  },
];

/** Реальное «сейчас» минус n суток. Час — из Date.now(), без сдвига пояса. */
function daysAgo(n, _hour, _minute) {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
}

/** Полдень локального дня: повторная сборка в те же сутки даёт те же отметки. */
function analyticsAt(day) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - day);
  return date.toISOString();
}

export const DEMO_HISTORY_SCHEMA = 3;

const DEMO_PEOPLE = {
  u_partner1: { login: 'partner1', name: 'Владелец · Потолки Столицы' },
  u_sales1: { login: 'sales1', name: 'Менеджер · Потолки Столицы' },
  u_measurer1: { login: 'exec1', name: 'Замерщик · Потолки Столицы' },
  u_crew1: { login: 'crew1', name: 'Монтажник · Потолки Столицы' },
  u_partner2: { login: 'partner2', name: 'Владелец · Северный Потолок' },
  u_sales2: { login: 'sales2', name: 'Менеджер · Северный Потолок' },
  u_measurer2: { login: 'exec2', name: 'Замерщик · Северный Потолок' },
  u_crew2: { login: 'crew2', name: 'Монтажник · Северный Потолок' },
};

function historyStamp(userId, at, action, detail) {
  const person = DEMO_PEOPLE[userId] || { login: 'system', name: 'Сотрудник' };
  return { at, userId, login: person.login, authorName: person.name, action, detail };
}

function estimate(areaM2) {
  const panels = Math.ceil(areaM2 / PANEL_AREA);
  const dowels = Math.ceil(panels * 2 * 1.15);
  const panelsCost = panels * OFFICIAL_PANEL;
  const installCost = Math.round(areaM2 * DEFAULT_INSTALL);
  const dowelsCost = Math.round(dowels * DEFAULT_DOWEL);
  return {
    panels,
    dowels,
    panelsCost,
    installCost,
    dowelsCost,
    totalCost: panelsCost + installCost + dowelsCost,
  };
}

function orgSettings(companyName, city) {
  return {
    companyName,
    city,
    panelPriceRub: OFFICIAL_PANEL,
    pricePerM2: OFFICIAL_M2,
    installPricePerM2: DEFAULT_INSTALL,
    dowelsPerPanel: 2,
    dowelPriceRub: DEFAULT_DOWEL,
  };
}

const ROOM_TYPES = ['living', 'bedroom', 'kids', 'kitchen', 'office'];
const HOUSE_TYPES = ['panel', 'block', 'brick', 'monolith'];
const STAGES = ['newbuild', 'renovation', 'occupied'];
/**
 * Demo «было → с MultiFrame» pairs. Only transitions the problem meter can really
 * produce (the ceiling never lowers the class). Mirrors apps/web/src/partner/demoSeed.ts.
 * Before: classBefore/classAfter rotated the same list with an offset of 2, which
 * produced impossible pairs like «А → В» and «Б → Дискомфорт» in analytics.
 */
export const DEMO_CLASS_PAIRS = [
  ['below', 'V'],
  ['V', 'B'],
  ['below', 'V'],
  ['B', 'A'],
];

function pick(arr, i) {
  return arr[i % arr.length];
}

function makeObject(spec) {
  const {
    id,
    orgId,
    createdBy,
    assignedTo,
    status,
    clientName,
    clientPhone,
    address,
    city,
    areaM2,
    dayOffset,
    roomType,
    houseType,
    objectStage,
    refusalKey = null,
  } = spec;
  const createdAt = daysAgo(dayOffset, 9, 30);
  const quoteAt = daysAgo(Math.max(0, dayOffset - 3), 14, 0);
  const installAt = daysAgo(Math.max(0, dayOffset - 10), 10, 0);
  const closedAt = daysAgo(Math.max(0, dayOffset - 14), 16, 0);
  const quoteAuthor = orgId === 'org_demo_spb' ? 'u_sales2' : 'u_sales1';
  const moveAuthor = orgId === 'org_demo_spb' ? 'u_partner2' : 'u_partner1';
  const est = estimate(areaM2);
  const classBefore = pick(DEMO_CLASS_PAIRS, dayOffset)[0];
  const classAfter = pick(DEMO_CLASS_PAIRS, dayOffset)[1];
  const history = [historyStamp(createdBy, createdAt, 'create', 'measured')];
  let updatedAt = createdAt;
  if (['quote_sent', 'install', 'closed'].includes(status)) {
    history.unshift(historyStamp(quoteAuthor, quoteAt, 'status', 'measured→quote_sent'));
    updatedAt = quoteAt;
  }
  if (['install', 'closed'].includes(status)) {
    history.unshift(historyStamp(moveAuthor, installAt, 'status', 'quote_sent→install'));
    updatedAt = installAt;
  }
  if (status === 'closed') {
    history.unshift(historyStamp(moveAuthor, closedAt, 'status', 'install→closed'));
    updatedAt = closedAt;
  }
  const refusal =
    status === 'closed' && refusalKey
      ? { reasonKey: refusalKey, comment: '', at: closedAt, by: moveAuthor }
      : null;
  return {
    id,
    orgId,
    createdAt,
    updatedAt,
    createdBy,
    assignedTo: assignedTo || null,
    status,
    clientName,
    clientPhone,
    address,
    city,
    room: {
      roomType,
      areaM2,
      houseType,
      objectStage,
      classBefore: `${classBefore}`,
      classAfter: `${classAfter}`,
      answers: { roomType, ceilingAreaM2: areaM2, houseType, objectStage },
    },
    estimate: est,
    clientSummary: `${clientName} · ${areaM2} м² · ${address}`,
    history,
    refusal,
    photoCounts:
      (status === 'install' || status === 'closed') && !refusal
        ? { before: 1, progress: 1, after: status === 'closed' ? 1 : 0 }
        : { before: 0, progress: 0, after: 0 },
  };
}

const OBJECT_SPECS_A = [
  { id: 'obj_a01', status: 'closed', clientName: 'Иванова А.', phone: '+7 495 111-01-01', address: 'ул. Арбат, 12', area: 18, day: 3, rt: 0, ht: 0, st: 2 },
  { id: 'obj_a02', status: 'closed', clientName: 'Петров С.', phone: '+7 495 111-01-02', address: 'Ленинский пр., 45', area: 22, day: 2, rt: 1, ht: 1, st: 1 },
  { id: 'obj_a12', status: 'closed', clientName: 'Романова К.', phone: '+7 495 111-01-12', address: 'ул. Новая, 1', area: 15, day: 4, rt: 2, ht: 0, st: 1, refusalKey: 'price_too_high' },
  { id: 'obj_a03', status: 'install', clientName: 'Сидорова М.', phone: '+7 495 111-01-03', address: 'ул. Тверская, 8', area: 16, day: 18, rt: 2, ht: 2, st: 0 },
  { id: 'obj_a04', status: 'install', clientName: 'Козлов Д.', phone: '+7 495 111-01-04', address: 'пр. Мира, 70', area: 28, day: 15, rt: 0, ht: 3, st: 1 },
  { id: 'obj_a05', status: 'quote_sent', clientName: 'Вася', phone: '+7 495 111-01-05', address: 'ул. Смирнова, 74', area: 13, day: 8, rt: 1, ht: 1, st: 2 },
  { id: 'obj_a06', status: 'quote_sent', clientName: 'Морозова Е.', phone: '+7 495 111-01-06', address: 'ул. Покровка, 3', area: 20, day: 6, rt: 3, ht: 0, st: 1 },
  { id: 'obj_a07', status: 'quote_sent', clientName: 'Никитин И.', phone: '+7 495 111-01-07', address: 'ул. Ордынка, 19', area: 24, day: 5, rt: 4, ht: 2, st: 0 },
  { id: 'obj_a08', status: 'measured', clientName: 'Фёдорова О.', phone: '+7 495 111-01-08', address: 'ул. Маросейка, 5', area: 15, day: 3, rt: 1, ht: 1, st: 2 },
  { id: 'obj_a09', status: 'measured', clientName: 'Громов П.', phone: '+7 495 111-01-09', address: 'ул. Таганская, 11', area: 19, day: 2, rt: 0, ht: 3, st: 1 },
  { id: 'obj_a10', status: 'measured', clientName: 'Белова Н.', phone: '+7 495 111-01-10', address: 'ул. Солянка, 2', area: 12, day: 1, rt: 2, ht: 0, st: 2 },
  { id: 'obj_a11', status: 'draft', clientName: 'Чернов А.', phone: '+7 495 111-01-11', address: 'ул. Бауманская, 33', area: 17, day: 0, rt: 3, ht: 2, st: 0 },
];

const OBJECT_SPECS_B = [
  { id: 'obj_b01', status: 'closed', clientName: 'Смирнов В.', phone: '+7 812 222-01-01', address: 'Невский пр., 28', area: 21, day: 4, rt: 0, ht: 2, st: 1, refusalKey: 'not_needed' },
  { id: 'obj_b02', status: 'closed', clientName: 'Кузнецова Л.', phone: '+7 812 222-01-02', address: 'Литейный пр., 14', area: 14, day: 1, rt: 1, ht: 0, st: 2 },
  { id: 'obj_b03', status: 'install', clientName: 'Орлов К.', phone: '+7 812 222-01-03', address: 'ул. Рубинштейна, 9', area: 26, day: 16, rt: 0, ht: 3, st: 0 },
  { id: 'obj_b04', status: 'install', clientName: 'Павлова Т.', phone: '+7 812 222-01-04', address: 'Васильевский остр., 7-я линия, 22', area: 18, day: 12, rt: 2, ht: 1, st: 1 },
  { id: 'obj_b05', status: 'quote_sent', clientName: 'Волков Р.', phone: '+7 812 222-01-05', address: 'ул. Садовая, 40', area: 23, day: 9, rt: 4, ht: 2, st: 2 },
  { id: 'obj_b06', status: 'quote_sent', clientName: 'Лебедева И.', phone: '+7 812 222-01-06', address: 'Московский пр., 55', area: 16, day: 7, rt: 1, ht: 0, st: 1 },
  { id: 'obj_b07', status: 'measured', clientName: 'Соколов Д.', phone: '+7 812 222-01-07', address: 'ул. Гороховая, 18', area: 20, day: 4, rt: 3, ht: 1, st: 0 },
  { id: 'obj_b08', status: 'measured', clientName: 'Зайцева М.', phone: '+7 812 222-01-08', address: 'пр. Просвещения, 80', area: 15, day: 2, rt: 0, ht: 0, st: 2 },
  { id: 'obj_b09', status: 'measured', clientName: 'Медведев Ю.', phone: '+7 812 222-01-09', address: 'ул. Оптиков, 4', area: 29, day: 1, rt: 1, ht: 3, st: 1 },
  { id: 'obj_b10', status: 'draft', clientName: 'Егорова С.', phone: '+7 812 222-01-10', address: 'ул. Казанская, 6', area: 11, day: 0, rt: 2, ht: 2, st: 0 },
];

function buildObjects() {
  const mapSpec = (spec, orgId, city, creator, measurer, sales, crew) => {
    let assignedTo = null;
    if (['install', 'closed'].includes(spec.status)) assignedTo = crew;
    else if (spec.status === 'measured') assignedTo = measurer;
    else if (spec.status === 'quote_sent') assignedTo = sales;
    // draft: unassigned — видит менеджер (старое objectVisibleTo: !assignedTo)
    return makeObject({
      id: spec.id,
      orgId,
      createdBy: spec.status === 'measured' ? measurer : creator,
      assignedTo,
      status: spec.status,
      clientName: spec.clientName,
      clientPhone: spec.phone,
      address: spec.address,
      city,
      areaM2: spec.area,
      dayOffset: spec.day,
      roomType: pick(ROOM_TYPES, spec.rt),
      houseType: pick(HOUSE_TYPES, spec.ht),
      objectStage: pick(STAGES, spec.st),
      refusalKey: spec.refusalKey || null,
    });
  };

  return [
    ...OBJECT_SPECS_A.map((s) =>
      mapSpec(s, 'org_demo', 'Москва', 'u_partner1', 'u_measurer1', 'u_sales1', 'u_crew1'),
    ),
    ...OBJECT_SPECS_B.map((s) =>
      mapSpec(s, 'org_demo_spb', 'Санкт-Петербург', 'u_partner2', 'u_measurer2', 'u_sales2', 'u_crew2'),
    ),
  ];
}

/**
 * @param {{ withHashes?: boolean }} opts
 * withHashes=true for API (bcrypt); false returns plaintext password field for localStore shape helpers.
 */
export function buildDemoPlatform(opts = {}) {
  const withHashes = opts.withHashes !== false;
  const now = new Date().toISOString();
  const adminHash = withHashes ? bcrypt.hashSync('admin1234', 10) : null;
  const ownerHash = withHashes ? bcrypt.hashSync('demo1234', 10) : null;
  const staffHash = withHashes ? bcrypt.hashSync('exec1234', 10) : null;

  const user = (row) => {
    if (withHashes) {
      const { password: _p, ...rest } = row;
      return {
        ...rest,
        passwordHash:
          row.role === 'admin' ? adminHash : row.role === 'owner' ? ownerHash : staffHash,
        createdAt: now,
      };
    }
    return { ...row, createdAt: now };
  };

  const users = [
    user({
      id: 'u_admin',
      login: 'admin',
      password: 'admin1234',
      role: 'admin',
      displayName: DEMO_PERSONAL_NAMES.u_admin,
      orgId: null,
    }),
    user({
      id: 'u_stpmgr1',
      login: 'stpmgr1',
      password: 'exec1234',
      role: STP_MANAGER_ROLE,
      displayName: DEMO_PERSONAL_NAMES.u_stpmgr1,
      orgId: STP_ORG_ID,
    }),
    user({
      id: 'u_partner1',
      login: 'partner1',
      password: 'demo1234',
      role: 'owner',
      displayName: DEMO_PERSONAL_NAMES.u_partner1,
      orgId: 'org_demo',
    }),
    user({
      id: 'u_sales1',
      login: 'sales1',
      password: 'exec1234',
      role: 'sales',
      displayName: DEMO_PERSONAL_NAMES.u_sales1,
      orgId: 'org_demo',
    }),
    user({
      id: 'u_measurer1',
      login: 'exec1',
      password: 'exec1234',
      role: 'measurer',
      displayName: DEMO_PERSONAL_NAMES.u_measurer1,
      orgId: 'org_demo',
    }),
    user({
      id: 'u_crew1',
      login: 'crew1',
      password: 'exec1234',
      role: 'crew',
      displayName: DEMO_PERSONAL_NAMES.u_crew1,
      orgId: 'org_demo',
    }),
    user({
      id: 'u_partner2',
      login: 'partner2',
      password: 'demo1234',
      role: 'owner',
      displayName: DEMO_PERSONAL_NAMES.u_partner2,
      orgId: 'org_demo_spb',
    }),
    user({
      id: 'u_sales2',
      login: 'sales2',
      password: 'exec1234',
      role: 'sales',
      displayName: DEMO_PERSONAL_NAMES.u_sales2,
      orgId: 'org_demo_spb',
    }),
    user({
      id: 'u_measurer2',
      login: 'exec2',
      password: 'exec1234',
      role: 'measurer',
      displayName: DEMO_PERSONAL_NAMES.u_measurer2,
      orgId: 'org_demo_spb',
    }),
    user({
      id: 'u_crew2',
      login: 'crew2',
      password: 'exec1234',
      role: 'crew',
      displayName: DEMO_PERSONAL_NAMES.u_crew2,
      orgId: 'org_demo_spb',
    }),
  ];

  const orgs = [
    {
      id: STP_ORG_ID,
      createdAt: daysAgo(40),
      createdBy: 'u_admin',
      internal: true,
      settings: orgSettings(STP_ORG_NAME, ''),
    },
    {
      id: 'org_demo',
      createdAt: daysAgo(40),
      createdBy: 'u_admin',
      settings: orgSettings('Потолки Столицы', 'Москва'),
    },
    {
      id: 'org_demo_spb',
      createdAt: daysAgo(38),
      createdBy: 'u_admin',
      settings: orgSettings('Северный Потолок', 'Санкт-Петербург'),
    },
  ];

  const platform = {
    version: 2,
    users,
    orgs,
    objects: buildObjects(),
    activity: [
      {
        id: 'act_seed_1',
        at: daysAgo(40),
        orgId: null,
        userId: 'u_admin',
        login: 'admin',
        action: 'seed_demo',
        detail: 'Демо-сеть для показа руководству',
      },
    ],
  };
  const seeded = opts.boostCapital === false ? platform : sealDisabledDemoUsers(boostCapitalStaff(platform));
  groupOrphanRooms(seeded);
  if (!Array.isArray(seeded.projects)) seeded.projects = [];
  applyAutoArchive(seeded.projects, seeded.objects || [], Date.now());
  return seeded;
}

function pushEvent(list, e) {
  list.push({
    id: e.id,
    at: e.at,
    orgId: e.orgId,
    userId: e.userId,
    login: e.login,
    role: e.role,
    companyName: e.companyName,
    city: e.city,
    tool: e.tool,
    action: e.action,
    object: e.object || null,
  });
}

/** День отсчёта, а не день недели: одни и те же цифры в любой день календаря. */
const DEMO_HISTORY_DAYS = 371;

function includeDemoDay(day) {
  if (day < 28) return true;
  if (day < 100) return day % 4 === 0;
  return day % 14 === 0;
}

/** Год истории. Столица поднимается до round(север × 1.3). */
export function buildDemoAnalyticsEvents(opts = {}) {
  const events = [];
  const orgs = [
    {
      orgId: 'org_demo',
      companyName: 'Потолки Столицы',
      city: 'Москва',
      owner: { id: 'u_partner1', login: 'partner1', role: 'owner' },
      sales: { id: 'u_sales1', login: 'sales1', role: 'sales' },
      measurer: { id: 'u_measurer1', login: 'exec1', role: 'measurer' },
      crew: { id: 'u_crew1', login: 'crew1', role: 'crew' },
    },
    {
      orgId: 'org_demo_spb',
      companyName: 'Северный Потолок',
      city: 'Санкт-Петербург',
      owner: { id: 'u_partner2', login: 'partner2', role: 'owner' },
      sales: { id: 'u_sales2', login: 'sales2', role: 'sales' },
      measurer: { id: 'u_measurer2', login: 'exec2', role: 'measurer' },
      crew: { id: 'u_crew2', login: 'crew2', role: 'crew' },
    },
  ];

  let n = 0;
  for (let day = DEMO_HISTORY_DAYS - 1; day >= 0; day -= 1) {
    if (!includeDemoDay(day)) continue;
    const isWeekend = day % 7 === 5 || day % 7 === 6;
    const intensity = isWeekend ? 0.35 : 1;

    for (const org of orgs) {
      const staff = [org.owner, org.sales, org.measurer, org.crew];
      for (const u of staff) {
        if (u.role !== 'owner' && (day + u.login.length) % 3 === 0 && intensity < 1) continue;
        if (u.role !== 'owner' && (day + u.login.length) % 5 === 0) continue;
        if (u.role === 'owner' && day % 3 !== 0) continue;
        n += 1;
        pushEvent(events, {
          id: `ev_login_${org.orgId}_${day}_${u.login}`,
          at: analyticsAt(day),
          orgId: org.orgId,
          userId: u.id,
          login: u.login,
          role: u.role,
          companyName: org.companyName,
          city: org.city,
          tool: 'cabinet',
          action: 'login',
        });
      }

      const opens = Math.round((isWeekend ? 1 : 3) * intensity);
      for (let i = 0; i < opens; i += 1) {
        const u = i % 2 === 0 ? org.measurer : org.sales;
        const tool = i % 3 === 0 ? 'calculator' : 'problemomer';
        n += 1;
        pushEvent(events, {
          id: `ev_open_${org.orgId}_${day}_${i}`,
          at: analyticsAt(day),
          orgId: org.orgId,
          userId: u.id,
          login: u.login,
          role: u.role,
          companyName: org.companyName,
          city: org.city,
          tool,
          action: 'open',
        });
      }

      const results = Math.round((isWeekend ? 1 : 2 + (day % 2)) * intensity);
      for (let i = 0; i < results; i += 1) {
        const u = i % 2 === 0 ? org.measurer : org.sales;
        const area = 12 + ((day + i) % 18);
        const roomType = pick(ROOM_TYPES, day + i);
        const houseType = pick(HOUSE_TYPES, day + i * 2);
        const objectStage = pick(STAGES, day + i);
        const classBefore = pick(DEMO_CLASS_PAIRS, day)[0];
        const classAfter = pick(DEMO_CLASS_PAIRS, day)[1];
        const object = {
          roomType,
          areaM2: area,
          houseType,
          objectStage,
          classBefore,
          classAfter,
          city: org.city,
          panels: Math.ceil(area / PANEL_AREA),
        };
        n += 1;
        pushEvent(events, {
          id: `ev_result_${org.orgId}_${day}_${i}`,
          at: analyticsAt(day),
          orgId: org.orgId,
          userId: u.id,
          login: u.login,
          role: u.role,
          companyName: org.companyName,
          city: org.city,
          tool: 'problemomer',
          action: 'result',
          object,
        });
        if (i % 2 === 0) {
          pushEvent(events, {
            id: `ev_pdf_${org.orgId}_${day}_${i}`,
            at: analyticsAt(day),
            orgId: org.orgId,
            userId: u.id,
            login: u.login,
            role: u.role,
            companyName: org.companyName,
            city: org.city,
            tool: 'problemomer',
            action: 'pdf',
            object,
          });
        }
        if (i === 0 && day % 4 === 0) {
          pushEvent(events, {
            id: `ev_share_${org.orgId}_${day}_${i}`,
            at: analyticsAt(day),
            orgId: org.orgId,
            userId: u.id,
            login: u.login,
            role: u.role,
            companyName: org.companyName,
            city: org.city,
            tool: 'problemomer',
            action: 'share',
            object,
          });
        }
      }

      const calcs = Math.round((isWeekend ? 1 : 2) * intensity);
      for (let i = 0; i < calcs; i += 1) {
        const u = org.sales;
        const area = 14 + ((day + i * 3) % 20);
        const object = {
          areaM2: area,
          panels: Math.ceil(area / PANEL_AREA),
          mode: i % 2 === 0 ? 'area' : 'dims',
          city: org.city,
        };
        pushEvent(events, {
          id: `ev_calc_${org.orgId}_${day}_${i}`,
          at: analyticsAt(day),
          orgId: org.orgId,
          userId: u.id,
          login: u.login,
          role: u.role,
          companyName: org.companyName,
          city: org.city,
          tool: 'calculator',
          action: 'calc_done',
          object,
        });
        if (i === 0) {
          pushEvent(events, {
            id: `ev_calcpdf_${org.orgId}_${day}_${i}`,
            at: analyticsAt(day),
            orgId: org.orgId,
            userId: u.id,
            login: u.login,
            role: u.role,
            companyName: org.companyName,
            city: org.city,
            tool: 'calculator',
            action: 'pdf',
            object,
          });
        }
      }
    }
  }

  // Добиваем 7 шагов воронки, раньше «нет данных», согласованно по дням.
  for (let day = DEMO_HISTORY_DAYS - 1; day >= 0; day -= 1) {
    if (!includeDemoDay(day)) continue;
    const isWeekend = day % 7 === 5 || day % 7 === 6;
    if (isWeekend && day % 2 === 0) continue;
    for (const org of orgs) {
      const sales = org.sales;
      const crew = org.crew;
      const measurer = org.measurer;
      const base = {
        at: analyticsAt(day),
        orgId: org.orgId,
        companyName: org.companyName,
        city: org.city,
      };
      const add = (id, tool, action, user, extra = {}) => {
        pushEvent(events, {
          id: `${id}_${org.orgId}_${day}`,
          ...base,
          userId: user.id,
          login: user.login,
          role: user.role,
          tool,
          action,
          ...extra,
        });
      };
      if (day % 2 === 0) add('ev_survey', 'problemomer', 'survey_done', measurer);
      if (day % 3 === 0) add('ev_panel', 'problemomer', 'panel_view', sales);
      if (day % 2 === 1) add('ev_calc_input', 'calculator', 'calc_input', sales);
      if (day % 5 === 0) add('ev_offer', 'cabinet', 'offer', sales);
      if (day % 6 === 0) add('ev_agreed', 'cabinet', 'client_agreed', sales);
      if (day % 7 === 0) add('ev_quote_ok', 'cabinet', 'quote_accepted', sales);
      if (day % 8 === 0) add('ev_install_done', 'cabinet', 'install_done', crew);
    }
  }

  events.push({
    id: 'ev_demo_history_schema',
    schema: DEMO_HISTORY_SCHEMA,
    at: analyticsAt(DEMO_HISTORY_DAYS - 1),
    orgId: 'org_demo',
    userId: 'u_partner1',
    login: 'partner1',
    role: 'owner',
    companyName: 'Потолки Столицы',
    city: 'Москва',
    tool: 'cabinet',
    action: 'schema',
    object: null,
  });

  // Admin logins
  for (let day = DEMO_HISTORY_DAYS - 1; day >= 0; day -= 14) {
    pushEvent(events, {
      id: `ev_admin_login_${day}`,
      at: analyticsAt(day),
      orgId: null,
      userId: 'u_admin',
      login: 'admin',
      role: 'admin',
      companyName: 'StP',
      city: '',
      tool: 'cabinet',
      action: 'login',
    });
  }

  const sorted = events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (opts.boostCapital === false) return sorted;
  const platform = buildDemoPlatform({ withHashes: false });
  const demoStaff = platform.users.filter((user) => user.demo && user.loginDisabled);
  return boostCapitalEvents(sorted, demoStaff, platform);
}

const DEMO_ORG_IDS = new Set(['org_demo', 'org_demo_spb']);

export function demoHistorySchema(events) {
  const list = Array.isArray(events) ? events : [];
  const marker = list.find((event) => event && event.id === 'ev_demo_history_schema');
  const schema = Number(marker?.schema);
  return Number.isFinite(schema) ? schema : 0;
}

/**
 * При чтении добирает только ту часть года, которой нет в сохранённой пачке.
 * Недавние события остаются как есть: от них не зависит запись в хранилище.
 */
export function extendDemoAnalyticsHistory(events) {
  const list = Array.isArray(events) ? events : [];
  if (!list.some((event) => event && DEMO_ORG_IDS.has(event.orgId))) return list;
  if (demoHistoryReady(list)) return list;
  return supplementDemoHistory(list, buildDemoAnalyticsEvents());
}

/**
 * Демо-менеджер StP для уже развёрнутой демо-сети: добавляется один раз, данные партнёров не трогаются.
 * Только если в платформе есть демо-компании; настоящие данные без демо этим не меняются.
 * Возвращает true, если платформа изменилась.
 */
export function ensureDemoStpManager(platform, now = new Date().toISOString()) {
  if (!platform?.users || !platform?.orgs) return false;
  if (!platform.orgs.some((org) => org.id === 'org_demo')) return false;
  if (platform.users.some((user) => user.id === 'u_stpmgr1' || user.login === 'stpmgr1')) return false;
  if (!platform.orgs.some((org) => org.id === STP_ORG_ID)) {
    platform.orgs.push({
      id: STP_ORG_ID,
      createdAt: now,
      createdBy: 'u_admin',
      internal: true,
      settings: orgSettings(STP_ORG_NAME, ''),
    });
  }
  platform.users.push({
    id: 'u_stpmgr1',
    login: 'stpmgr1',
    passwordHash: bcrypt.hashSync('exec1234', 10),
    role: STP_MANAGER_ROLE,
    displayName: DEMO_PERSONAL_NAMES.u_stpmgr1,
    orgId: STP_ORG_ID,
    createdAt: now,
  });
  return true;
}

/**
 * Пара примеров обратной связи для демо-сети: админ StP сразу видит раздел не пустым.
 * Добавляется один раз, пока в документе нет списка feedback. На боевом (без org_demo) не срабатывает.
 */
export function ensureDemoFeedback(platform, now = Date.now()) {
  if (!platform?.orgs || !platform?.users) return false;
  if (Array.isArray(platform.feedback)) return false;
  const org = platform.orgs.find((item) => item.id === 'org_demo');
  if (!org) return false;
  const company = org.settings?.companyName || 'Потолки Столицы';
  const person = (id) => platform.users.find((user) => user.id === id) || null;
  const at = (hoursAgo) => new Date(now - hoursAgo * 60 * 60 * 1000).toISOString();
  const item = (id, userId, type, status, text, hoursAgo, extra = {}) => {
    const u = person(userId);
    return {
      id,
      type,
      status,
      text,
      createdAt: at(hoursAgo),
      updatedAt: at(extra.repliedHoursAgo ?? hoursAgo),
      orgId: 'org_demo',
      companyName: company,
      userId,
      authorName: u?.displayName || u?.login || 'Сотрудник',
      authorLogin: u?.login || '',
      authorRole: u?.role || 'sales',
      context: {
        page: extra.page || '/cabinet/#projects',
        pageTitle: extra.pageTitle || 'Проекты',
        device: extra.device || 'Телефон · Android · Chrome',
        screen: extra.screen || '412×915',
        appVersion: 'v1.2.0',
        online: true,
      },
      photos: [],
      reply: extra.reply || '',
      repliedAt: extra.reply ? at(extra.repliedHoursAgo ?? 1) : null,
      repliedBy: extra.reply ? 'u_admin' : null,
      replyAuthorName: extra.reply ? person('u_admin')?.displayName || 'Администратор StP' : '',
    };
  };
  platform.feedback = [
    item(
      'fb_demo_1',
      'u_crew1',
      'bug',
      'new',
      'На телефоне в карточке комнаты кнопка «Добавить фото» уезжает под нижнее меню, приходится прокручивать.',
      3,
      { page: '/cabinet/#projects/room', pageTitle: 'Карточка комнаты' },
    ),
    item(
      'fb_demo_2',
      'u_sales1',
      'idea',
      'in_progress',
      'Хорошо бы в КП добавить строку со сроком монтажа, клиенты часто спрашивают.',
      30,
      {
        page: '/cabinet/#projects',
        device: 'Компьютер · Windows · Edge',
        screen: '1920×1080',
        reply: 'Спасибо, взяли в работу: добавим срок монтажа в следующий выпуск.',
        repliedHoursAgo: 20,
      },
    ),
    item(
      'fb_demo_3',
      'u_partner1',
      'question',
      'fixed',
      'Где посмотреть, кто из сотрудников прошёл обучение?',
      72,
      {
        page: '/cabinet/#help',
        pageTitle: 'Обучение',
        device: 'Компьютер · macOS · Safari',
        screen: '1440×900',
        reply: 'Аналитика → вкладка «Обучение»: там таблица по каждому сотруднику.',
        repliedHoursAgo: 70,
      },
    ),
  ];
  return true;
}
