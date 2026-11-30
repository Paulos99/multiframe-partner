import { kpStamp } from './kp/kpStamp';
import { kpNumber } from './kp/kpModel';
/**
 * Client-side mirror of apps/api/demoSeed.js for offline / local fallback.
 */
import { boostCapitalEvents } from '../../../../packages/shared/demoAnalyticsBoost.js';
import { DEMO_PERSONAL_NAMES } from '../../../../packages/shared/personName.js';
import {
  DEFAULT_DOWEL_PRICE_RUB,
  DEFAULT_INSTALL_PRICE_PER_M2,
  OFFICIAL_PANEL_PRICE_RUB,
  OFFICIAL_PRICE_PER_M2,
  PANEL_AREA_M2,
  type JobObject,
  type JobObjectStatus,
  type OrgSettings,
  type UserRole,
} from '../../../../packages/shared/partner';

type DemoUser = {
  id: string;
  login: string;
  password: string;
  role: UserRole;
  displayName: string;
  phone?: string;
  orgId: string | null;
  createdAt: string;
};

type DemoOrg = {
  id: string;
  settings: OrgSettings;
  createdAt: string;
  createdBy: string;
};

export type DemoAccount = {
  login: string;
  password: string;
  role: UserRole | 'admin';
  company: string;
  label: string;
};

export const DEMO_ACCOUNTS: DemoAccount[] = [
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
    login: 'crew1b',
    password: 'exec1234',
    role: 'crew',
    company: 'Потолки Столицы',
    label: 'Монтажник 2 · Потолки Столицы',
  },
];

/** Реальное «сейчас» минус n суток. Час берётся из Date.now(), не из выдуманных демо-часов. */
function daysAgo(n: number, _hour?: number, _minute?: number): string {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
}

/** Полдень локального дня: повторная сборка в те же сутки даёт те же отметки. */
function analyticsAt(day: number): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - day);
  return date.toISOString();
}

export const DEMO_HISTORY_SCHEMA = 3;

/**
 * Вторая демо-компания («Северный Потолок») убрана из витрины.
 * Скрытая точка отсчёта для подъёма показателей, в выдачу не попадает.
 * Тот же id чистится из уже сохранённых в браузере данных.
 */
export const RETIRED_DEMO_ORG_ID = 'org_demo_spb';
const REFERENCE_ORG_ID = RETIRED_DEMO_ORG_ID;

/** День отсчёта, а не день недели: одни и те же цифры в любой день календаря. */
const DEMO_HISTORY_DAYS = 371;

function includeDemoDay(day: number): boolean {
  if (day < 28) return true;
  if (day < 100) return day % 4 === 0;
  return day % 14 === 0;
}

const DEMO_PEOPLE: Record<string, { login: string; name: string }> = {
  u_partner1: { login: 'partner1', name: 'Владелец · Потолки Столицы' },
  u_sales1: { login: 'sales1', name: 'Менеджер · Потолки Столицы' },
  u_exec1: { login: 'exec1', name: 'Замерщик · Потолки Столицы' },
  u_crew1: { login: 'crew1', name: 'Монтажник · Потолки Столицы' },
  u_crew1b: { login: 'crew1b', name: 'Монтажник 2 · Потолки Столицы' },
};

function historyStamp(userId: string, at: string, action: string, detail?: string) {
  const person = DEMO_PEOPLE[userId] || { login: 'system', name: 'Сотрудник' };
  return { at, userId, login: person.login, authorName: person.name, action, detail };
}

function orgSettings(companyName: string, city: string): OrgSettings {
  return {
    companyName,
    city,
    panelPriceRub: OFFICIAL_PANEL_PRICE_RUB,
    pricePerM2: OFFICIAL_PRICE_PER_M2,
    installPricePerM2: DEFAULT_INSTALL_PRICE_PER_M2,
    dowelsPerPanel: 2,
    dowelPriceRub: DEFAULT_DOWEL_PRICE_RUB,
  };
}

function estimate(areaM2: number) {
  const panels = Math.ceil(areaM2 / PANEL_AREA_M2);
  const dowels = Math.ceil(panels * 2 * 1.15);
  const panelsCost = panels * OFFICIAL_PANEL_PRICE_RUB;
  const installCost = Math.round(areaM2 * DEFAULT_INSTALL_PRICE_PER_M2);
  const dowelsCost = Math.round(dowels * DEFAULT_DOWEL_PRICE_RUB);
  return {
    panels,
    dowels,
    panelsCost,
    installCost,
    dowelsCost,
    totalCost: panelsCost + installCost + dowelsCost,
  };
}

const ROOM_TYPES = ['living', 'bedroom', 'kids', 'kitchen', 'office'] as const;
const HOUSE_TYPES = ['panel', 'block', 'brick', 'monolith'] as const;
const STAGES = ['newbuild', 'renovation', 'occupied'] as const;
/**
 * Demo «было → с MultiFrame» pairs. Only transitions the problem meter can really
 * produce (the ceiling never lowers the class). Mirrors apps/api/demoSeed.js.
 */
export const DEMO_CLASS_PAIRS = [
  ['below', 'V'],
  ['V', 'B'],
  ['below', 'V'],
  ['B', 'A'],
] as const;

function pick<T>(arr: readonly T[], i: number): T {
  return arr[i % arr.length]!;
}

type Spec = {
  id: string;
  status: JobObjectStatus;
  clientName: string;
  phone: string;
  address: string;
  area: number;
  day: number;
  rt: number;
  ht: number;
  st: number;
  /** Закрыта с отказом — для плиток «Отказы, %» в аналитике. */
  refusalKey?: string;
};

const SPECS_A: Spec[] = [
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

function makeObject(
  spec: Spec,
  orgId: string,
  city: string,
  createdBy: string,
  measurer: string,
  crew: string,
  sales: string,
): JobObject {
  const createdAt = daysAgo(spec.day, 9, 30);
  const quoteAt = daysAgo(Math.max(0, spec.day - 3), 14, 0);
  const installAt = daysAgo(Math.max(0, spec.day - 10), 10, 0);
  const closedAt = daysAgo(Math.max(0, spec.day - 14), 16, 0);
  const history = [historyStamp(createdBy, createdAt, 'create', 'measured')];
  let updatedAt = createdAt;
  if (['quote_sent', 'install', 'closed'].includes(spec.status)) {
    history.unshift(historyStamp(createdBy, quoteAt, 'status', 'measured→quote_sent'));
    updatedAt = quoteAt;
  }
  if (['install', 'closed'].includes(spec.status)) {
    history.unshift(historyStamp(createdBy, installAt, 'status', 'quote_sent→install'));
    updatedAt = installAt;
  }
  if (spec.status === 'closed') {
    history.unshift(historyStamp(createdBy, closedAt, 'status', 'install→closed'));
    updatedAt = closedAt;
  }
  const roomType = pick(ROOM_TYPES, spec.rt);
  const houseType = pick(HOUSE_TYPES, spec.ht);
  const objectStage = pick(STAGES, spec.st);
  const refusal =
    spec.status === 'closed' && spec.refusalKey
      ? { reasonKey: spec.refusalKey, comment: '', at: closedAt, by: createdBy }
      : null;
  return {
    id: spec.id,
    orgId,
    createdAt,
    updatedAt,
    createdBy,
    assignedTo: ['install', 'closed'].includes(spec.status)
      ? crew
      : spec.status === 'measured'
        ? measurer
        : spec.status === 'quote_sent'
          ? sales
          : null,
    status: spec.status,
    clientName: spec.clientName,
    clientPhone: spec.phone,
    address: spec.address,
    city,
    room: {
      roomType,
      areaM2: spec.area,
      houseType,
      objectStage,
      classBefore: pick(DEMO_CLASS_PAIRS, spec.day)[0],
      classAfter: pick(DEMO_CLASS_PAIRS, spec.day)[1],
      answers: { roomType, ceilingAreaM2: spec.area, houseType, objectStage },
    },
    estimate: estimate(spec.area),
    clientSummary: `${spec.clientName} · ${spec.area} м² · ${spec.address}`,
    history,
    refusal,
    photoCounts:
      (spec.status === 'install' || spec.status === 'closed') && !refusal
        ? { before: 1, progress: 1, after: spec.status === 'closed' ? 1 : 0 }
        : { before: 0, progress: 0, after: 0 },
  };
}

export function buildLocalDemoUsers(): DemoUser[] {
  const now = new Date().toISOString();
  return [
    { id: 'u_admin', login: 'admin', password: 'admin1234', role: 'admin', displayName: DEMO_PERSONAL_NAMES.u_admin, orgId: null, createdAt: now },
    { id: 'u_stpmgr1', login: 'stpmgr1', password: 'exec1234', role: 'stp_manager', displayName: DEMO_PERSONAL_NAMES.u_stpmgr1, orgId: 'org_stp', createdAt: now },
    { id: 'u_partner1', login: 'partner1', password: 'demo1234', role: 'owner', displayName: DEMO_PERSONAL_NAMES.u_partner1, orgId: 'org_demo', createdAt: now },
    { id: 'u_sales1', login: 'sales1', password: 'exec1234', role: 'sales', displayName: DEMO_PERSONAL_NAMES.u_sales1, phone: '+7 495 111-00-21', orgId: 'org_demo', createdAt: now },
    { id: 'u_exec1', login: 'exec1', password: 'exec1234', role: 'measurer', displayName: DEMO_PERSONAL_NAMES.u_exec1, orgId: 'org_demo', createdAt: now },
    { id: 'u_crew1', login: 'crew1', password: 'exec1234', role: 'crew', displayName: DEMO_PERSONAL_NAMES.u_crew1, orgId: 'org_demo', createdAt: now },
    { id: 'u_crew1b', login: 'crew1b', password: 'exec1234', role: 'crew', displayName: DEMO_PERSONAL_NAMES.u_crew1b, orgId: 'org_demo', createdAt: now },
  ];
}

export function buildLocalDemoOrgs(): DemoOrg[] {
  return [
    {
      id: 'org_stp',
      createdAt: daysAgo(41),
      createdBy: 'u_admin',
      settings: orgSettings('StP', ''),
    },
    {
      id: 'org_demo',
      createdAt: daysAgo(40),
      createdBy: 'u_admin',
      settings: orgSettings('Потолки Столицы', 'Москва'),
    },
  ];
}

/**
 * Демо-комнаты без живого исполнителя получают текущего сотрудника своей компании.
 * Уже назначенная роль не переписывается. Вызывается и для нового сида, и для записанного v5.
 */
export function assignDemoRoomStaff<T extends { id?: string; orgId?: string | null; status?: string | null; assignedTo?: string | null }>(
  objects: T[],
  users: Array<{ id: string; role: string; orgId?: string | null }>,
): T[] {
  const byOrg = new Map<string, { crew: string[]; sales?: string; measurer?: string }>();
  for (const user of users) {
    if (user.orgId !== 'org_demo') continue;
    const slot = byOrg.get(user.orgId) || { crew: [] };
    if (user.role === 'crew') slot.crew.push(user.id);
    if (user.role === 'sales' && !slot.sales) slot.sales = user.id;
    if (user.role === 'measurer' && !slot.measurer) slot.measurer = user.id;
    byOrg.set(user.orgId, slot);
  }
  for (const slot of byOrg.values()) slot.crew.sort();
  return objects.map((object) => {
    const slot = object.orgId ? byOrg.get(object.orgId) : undefined;
    if (!slot) return object;
    const current = users.find((user) => user.id === object.assignedTo);
    let next: string | undefined;
    if (object.status === 'install' || object.status === 'closed') {
      if (current?.role === 'crew') return object;
      if (!slot.crew.length) return object;
      const index = [...String(object.id || '')].reduce((sum, char) => sum + char.charCodeAt(0), 0) % slot.crew.length;
      next = slot.crew[index];
    } else if (object.status === 'quote_sent') {
      if (current?.role === 'sales') return object;
      next = slot.sales;
    } else if (object.status === 'measured') {
      if (current?.role === 'measurer') return object;
      next = slot.measurer;
    } else {
      return object;
    }
    if (!next || next === object.assignedTo) return object;
    return { ...object, assignedTo: next };
  });
}

/** Ответы Проблемомера для квартиры Чернова: те же, что в утверждённом образце КП. */
export const DEMO_KP_ANSWERS = {
  slabType: 'hollow',
  slabThickness: 'about_160_200',
  houseType: 'block',
  plannedCeiling: 'stretch',
  objectStage: 'newbuild',
  floorAbove: 'ordinary',
} as const;

const KP_ROOMS: Array<{ id: string; roomName: string; roomType: string; area: number }> = [
  { id: 'obj_a11', roomName: 'Кабинет', roomType: 'office', area: 22 },
  { id: 'obj_a11b', roomName: 'Спальня', roomType: 'bedroom', area: 14 },
  { id: 'obj_a11c', roomName: 'Гостиная', roomType: 'living', area: 26 },
];

/** Проект Чернова: три комнаты и демо-КП по ним (файл собирается в браузере). */
function withDemoKpProject(objects: JobObject[]): JobObject[] {
  const base = objects.find((o) => o.id === 'obj_a11');
  if (!base) return objects;
  const rooms: JobObject[] = KP_ROOMS.map((spec) => ({
    ...base,
    id: spec.id,
    roomName: spec.roomName,
    room: {
      ...base.room,
      roomType: spec.roomType,
      areaM2: spec.area,
      houseType: DEMO_KP_ANSWERS.houseType,
      objectStage: DEMO_KP_ANSWERS.objectStage,
      answers: { ...DEMO_KP_ANSWERS, roomType: spec.roomType, ceilingAreaM2: spec.area },
    },
    estimate: estimate(spec.area),
    clientSummary: `${base.clientName} · ${spec.area} м² · ${base.address}`,
    history: base.history.map((h) => ({ ...h })),
  }));
  const at = daysAgo(0, 10, 0);
  rooms[0] = {
    ...rooms[0]!,
    documents: [
      {
        id: 'doc_kp_demo',
        versionId: 'ver_kp_demo',
        createdAt: at,
        createdBy: 'u_sales1',
        kind: 'offer',
        filename: `Коммерческое предложение — Чернов А. — ${kpNumber({ id: 'prj_chernov' }, false, new Date())}.pdf`,
        hasScheme: false,
        panels: rooms.reduce((n, r) => n + (r.estimate?.panels || 0), 0),
        areaM2: rooms.reduce((n, r) => n + (r.room.areaM2 || 0), 0),
        demo: true,
        stamp: kpStamp(rooms),
      },
    ],
  };
  return [...objects.filter((o) => o.id !== 'obj_a11'), ...rooms];
}

export function buildLocalDemoObjects(): JobObject[] {
  const moscow = SPECS_A.map((s) =>
    makeObject(s, 'org_demo', 'Москва', 'u_partner1', 'u_exec1', s.id === 'obj_a04' ? 'u_crew1b' : 'u_crew1', 'u_sales1'),
  );
  return withDemoKpProject(moscow);
}

export type LocalAnalyticsEvent = {
  id: string;
  at: string;
  orgId: string | null;
  userId: string | null;
  login: string;
  role: string;
  companyName: string;
  city?: string;
  tool: 'problemomer' | 'calculator' | 'cabinet';
  action: 'login' | 'open' | 'result' | 'pdf' | 'share' | 'calc_done' | 'schema' | 'survey_done' | 'panel_view' | 'calc_input' | 'offer' | 'client_agreed' | 'quote_accepted' | 'install_done';
  schema?: number;
  object?: Record<string, unknown> | null;
};

export function buildLocalDemoAnalytics(): LocalAnalyticsEvent[] {
  const events: LocalAnalyticsEvent[] = [];
  /**
   * Витрина показывает одну компанию. «Северный Потолок» остаётся только невидимой точкой отсчёта:
   * по ней считается подъём показателей «Потолков Столицы», сами события в выдачу не попадают.
   */
  const orgs = [
    {
      orgId: 'org_demo',
      companyName: 'Потолки Столицы',
      city: 'Москва',
      owner: { id: 'u_partner1', login: 'partner1', role: 'owner' },
      sales: { id: 'u_sales1', login: 'sales1', role: 'sales' },
      measurer: { id: 'u_exec1', login: 'exec1', role: 'measurer' },
      crew: { id: 'u_crew1', login: 'crew1', role: 'crew' },
    },
    {
      orgId: 'org_demo_spb',
      companyName: 'Северный Потолок',
      city: 'Санкт-Петербург',
      owner: { id: 'u_partner2', login: 'partner2', role: 'owner' },
      sales: { id: 'u_sales2', login: 'sales2', role: 'sales' },
      measurer: { id: 'u_exec2', login: 'exec2', role: 'measurer' },
      crew: { id: 'u_crew2', login: 'crew2', role: 'crew' },
    },
  ];

  for (let day = DEMO_HISTORY_DAYS - 1; day >= 0; day -= 1) {
    if (!includeDemoDay(day)) continue;
    const isWeekend = day % 7 === 5 || day % 7 === 6;
    const intensity = isWeekend ? 0.35 : 1;

    for (const org of orgs) {
      for (const u of [org.owner, org.sales, org.measurer, org.crew]) {
        if (u.role !== 'owner' && (day + u.login.length) % 5 === 0) continue;
        if (u.role === 'owner' && day % 3 !== 0) continue;
        events.push({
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
        events.push({
          id: `ev_open_${org.orgId}_${day}_${i}`,
          at: analyticsAt(day),
          orgId: org.orgId,
          userId: u.id,
          login: u.login,
          role: u.role,
          companyName: org.companyName,
          city: org.city,
          tool: i % 3 === 0 ? 'calculator' : 'problemomer',
          action: 'open',
        });
      }

      const results = Math.round((isWeekend ? 1 : 2 + (day % 2)) * intensity);
      for (let i = 0; i < results; i += 1) {
        const u = i % 2 === 0 ? org.measurer : org.sales;
        const area = 12 + ((day + i) % 18);
        const object = {
          roomType: pick(ROOM_TYPES, day + i),
          areaM2: area,
          houseType: pick(HOUSE_TYPES, day + i * 2),
          objectStage: pick(STAGES, day + i),
          classBefore: pick(DEMO_CLASS_PAIRS, day)[0],
          classAfter: pick(DEMO_CLASS_PAIRS, day)[1],
          city: org.city,
          panels: Math.ceil(area / PANEL_AREA_M2),
        };
        events.push({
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
          events.push({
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
      }

      const calcs = Math.round((isWeekend ? 1 : 2) * intensity);
      for (let i = 0; i < calcs; i += 1) {
        const area = 14 + ((day + i * 3) % 20);
        const object = {
          areaM2: area,
          panels: Math.ceil(area / PANEL_AREA_M2),
          mode: i % 2 === 0 ? 'area' : 'dims',
          city: org.city,
        };
        events.push({
          id: `ev_calc_${org.orgId}_${day}_${i}`,
          at: analyticsAt(day),
          orgId: org.orgId,
          userId: org.sales.id,
          login: org.sales.login,
          role: org.sales.role,
          companyName: org.companyName,
          city: org.city,
          tool: 'calculator',
          action: 'calc_done',
          object,
        });
      }
    }
  }

  // 7 шагов воронки, раньше «нет данных».
  for (let day = DEMO_HISTORY_DAYS - 1; day >= 0; day -= 1) {
    if (!includeDemoDay(day)) continue;
    const isWeekend = day % 7 === 5 || day % 7 === 6;
    if (isWeekend && day % 2 === 0) continue;
    for (const org of orgs) {
      const base = {
        at: analyticsAt(day),
        orgId: org.orgId,
        companyName: org.companyName,
        city: org.city,
      };
      const add = (id: string, tool: LocalAnalyticsEvent['tool'], action: string, user: { id: string; login: string; role: string }) => {
        events.push({
          id: `${id}_${org.orgId}_${day}`,
          ...base,
          userId: user.id,
          login: user.login,
          role: user.role as LocalAnalyticsEvent['role'],
          tool,
          action: action as LocalAnalyticsEvent['action'],
        });
      };
      if (day % 2 === 0) add('ev_survey', 'problemomer', 'survey_done', org.measurer);
      if (day % 3 === 0) add('ev_panel', 'problemomer', 'panel_view', org.sales);
      if (day % 2 === 1) add('ev_calc_input', 'calculator', 'calc_input', org.sales);
      if (day % 5 === 0) add('ev_offer', 'cabinet', 'offer', org.sales);
      if (day % 6 === 0) add('ev_agreed', 'cabinet', 'client_agreed', org.sales);
      if (day % 7 === 0) add('ev_quote_ok', 'cabinet', 'quote_accepted', org.sales);
      if (day % 8 === 0) add('ev_install_done', 'cabinet', 'install_done', org.crew);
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
  });

  const boosted = boostCapitalEvents(events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
  return boosted.filter((event: LocalAnalyticsEvent) => event.orgId !== REFERENCE_ORG_ID);
}
