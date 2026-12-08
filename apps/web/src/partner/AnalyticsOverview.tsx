import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ROLE_LABELS, normalizeRole, type UserRole } from '../../../../packages/shared/partner';
import { formatRub, buildPartnerComparison, previousRange, type PartnerComparisonRow } from '../../../../packages/shared/periodSummary';
import { refusalStats } from '../../../../packages/shared/refusal.js';
import {
  ROOM_FUNNEL_STAGES,
  buildNetworkSignals,
  companyActivity,
  computeRoomFunnel,
  formatShift,
  moneySnapshot,
  ownerTodayItems,
  roleMetric,
  trainerRouteForRefusal,
  weeklySpark,
} from '../../../../packages/shared/roomFunnel.js';
import { demoTrainingFor } from '../../../../packages/shared/trainingDemo.js';
import { summarizeUserTraining } from '../../../../packages/shared/trainingStats.js';
import type { TrainerRoute } from '../trainer/route';
import { AnimatedNumber, useStaggerIn } from '../ui/gsapMotion';
import { PartnerCityBar, SortableTh } from './PartnerCityBar';
import { usePartnerDirectory } from './usePartnerDirectory';
import styles from './AnalyticsOverview.module.css';

type Room = {
  id: string;
  orgId?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  quoteSentAt?: string;
  createdBy?: string;
  assignedTo?: string;
  clientName?: string;
  clientPhone?: string;
  address?: string;
  roomName?: string;
  room?: { areaM2?: number | null };
  estimate?: { totalCost?: number | null; panels?: number | null } | null;
  refusal?: { reasonKey?: string; at?: string } | null;
};

type Person = { id: string; login?: string; displayName?: string; role: string; orgId?: string | null };
type EventRow = { at?: string; tool?: string; action?: string; userId?: string | null; login?: string; orgId?: string | null };
type Org = { id: string; name: string; city?: string };

const SHORT: Record<string, string> = {
  room: 'Комната',
  problemomer: 'Проблемомер',
  calc: 'Расчёт/PDF',
  quote: 'КП',
  install: 'Монтаж',
  completed: 'Завершено',
};

function withTraining(people: Person[]) {
  return people.map((person) => {
    const demo = person.login ? demoTrainingFor(person.login) : { attempts: [], materials: [] };
    const known = demo.attempts.length > 0 || demo.materials.length > 0;
    const summary = summarizeUserTraining(demo.attempts, demo.materials);
    return { ...person, trainingKnown: known, trainingSets: summary.sets, levelTitle: known ? summary.level.title : '—', passed: summary.level.title === 'Уверенный' || summary.level.title === 'Мастер' };
  });
}

function Spark({ points }: { points: number[] }) {
  if (points.length < 2 || points.every((value) => value <= 0)) return null;
  const max = Math.max(1, ...points);
  const d = points
    .map((value, index) => {
      const x = (index / (points.length - 1)) * 100;
      const y = 20 - (value / max) * 16;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const down = points[points.length - 1] < points[0];
  return (
    <svg className={styles.spark} viewBox="0 0 100 22" preserveAspectRatio="none" aria-hidden="true" style={{ color: down ? 'var(--cab-warn)' : undefined }}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Meter({ value }: { value: number }) {
  return (
    <span className={styles.meter} aria-hidden="true">
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </span>
  );
}

function Help({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className={styles.help}
      aria-label={`Что значит: ${label}`}
      data-open={open ? '1' : '0'}
      onClick={(event) => {
        event.stopPropagation();
        setOpen((value) => !value);
      }}
    >
      ?
      <span className={styles.helpText} role="tooltip">{text}</span>
    </button>
  );
}

const DELTA_HINT = 'к предыдущему периоду';

/** Дельта к прошлому периоду: подсказка «к предыдущему периоду» видна при наведении, отдельной подписи нет. */
function DeltaBox({ dir, children }: { dir: 'up' | 'down' | 'flat'; children: ReactNode }) {
  const tipId = useId();
  return (
    <span className={styles.delta} data-dir={dir} data-testid="kpi-delta" title={DELTA_HINT} aria-describedby={tipId} tabIndex={0}>
      {children}
      <span id={tipId} role="tooltip" className={styles.deltaTip}>{DELTA_HINT}</span>
    </span>
  );
}

function Delta({ current, previous, points = false, absolute = false }: { current: number; previous: number | null; points?: boolean; absolute?: boolean }) {
  if (previous == null) return null;
  if (absolute) {
    const delta = Math.round(current - previous);
    if (delta === 0) return <DeltaBox dir="flat">без изменений</DeltaBox>;
    const up = delta > 0;
    return (
      <DeltaBox dir={up ? 'up' : 'down'}>
        <span className={styles.chip}>{up ? '▲' : '▼'} {Math.abs(delta)}</span>
        <span className={styles.was}>было {previous}</span>
      </DeltaBox>
    );
  }
  const shift = formatShift(current, previous, { points });
  if (!shift) return null;
  if (shift.dir === 'flat') return <DeltaBox dir="flat">без изменений</DeltaBox>;
  return (
    <DeltaBox dir={shift.dir}>
      <span className={styles.chip}>{shift.text}</span>
    </DeltaBox>
  );
}

function Funnel({
  title,
  lead,
  current,
  marks,
  markTitle,
  tone,
}: {
  title: string;
  lead: string;
  current: ReturnType<typeof computeRoomFunnel>;
  marks: ReturnType<typeof computeRoomFunnel> | null;
  markTitle: string;
  tone: 'good' | 'bad';
}) {
  const [open, setOpen] = useState<string | null>(null);
  const base = Math.max(1, current.stages[0]?.count || 0);
  return (
    <section className={styles.panel} data-journey-funnel data-funnel-compact>
      <h3>{title}</h3>
      <p className={styles.lead}>{lead}</p>
      <ol className={styles.funnel}>
        {current.stages.map((stage, index) => {
          const width = Math.round((stage.count / base) * 100);
          const markCount = marks?.stages[index]?.count;
          const markBase = Math.max(1, marks?.stages[0]?.count || 0);
          const mark = markCount == null ? null : Math.min(100, Math.round((markCount / markBase) * 100));
          const bad = current.bottleneck?.toId === stage.id;
          const label = SHORT[stage.id] || stage.label;
          return (
            <li key={stage.id}>
              <button
                type="button"
                className={styles.stage}
                data-funnel-group={stage.id}
                data-expanded={open === stage.id ? '1' : '0'}
                data-bad={bad ? '1' : '0'}
                aria-label={`${index + 1}. ${ROOM_FUNNEL_STAGES[index]?.label || stage.label}`}
                onClick={() => setOpen(stage.id === open ? null : stage.id)}
              >
                <span className={styles.stageName}>{label}</span>
                <span className={styles.track}>
                  <span className={styles.fill} data-bad={bad ? '1' : '0'} data-zero={stage.count ? '0' : '1'} style={{ width: `${width}%` }} />
                  {mark != null ? <span className={styles.mark} style={{ left: `${mark}%` }} title={markTitle} /> : null}
                </span>
                <span className={styles.count}><AnimatedNumber value={stage.count} /></span>
                <span className={styles.pct}>{index === 0 ? '100%' : stage.fromPrevPct == null ? '—' : `${stage.fromPrevPct}%`}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {current.sentence ? (
        <p className={`${styles.note} ${styles.noteStack}`} data-tone={tone}>
          <b>Вывод:</b>
          <span>{current.sentence}</span>
        </p>
      ) : null}
    </section>
  );
}

const MORE_KEY = 'mfp.analytics.more';

function readMore(): boolean {
  try {
    return sessionStorage.getItem(MORE_KEY) === '1';
  } catch {
    return false;
  }
}

function signalTone(id: string): 'bad' | 'warn' | 'good' {
  if (id.endsWith(':refusal')) return 'bad';
  if (id.endsWith(':example')) return 'good';
  return 'warn';
}

function signalAction(id: string): string {
  if (id.endsWith(':training')) return 'Напомнить';
  if (id.endsWith(':stuck')) return 'Открыть';
  if (id.endsWith(':example')) return 'Подробнее';
  return 'Карточка';
}

const NETWORK_SORT = [
  { key: 'name', label: 'Компания' },
  { key: 'city', label: 'Город' },
  { key: 'rooms', label: 'Комнаты' },
  { key: 'quote', label: 'До КП' },
  { key: 'sales', label: 'Завершено, ₽' },
  { key: 'refusals', label: 'Отказы' },
  { key: 'spark', label: '8 недель' },
  { key: 'training', label: 'Обучение' },
  { key: 'activity', label: 'Последняя активность' },
  { key: 'status', label: 'Статус' },
] as const;

function NetworkPartnersTable({
  rows,
  onOpen,
  onRows,
}: {
  rows: PartnerComparisonRow[];
  onOpen?: (orgId: string) => void;
  /** Сколько строк уже на экране и сколько их в текущем списке (после фильтра). */
  onRows?: (shown: number, total: number) => void;
}) {
  const dir = usePartnerDirectory(rows, {
    name: (row) => row.name,
    city: (row) => row.city || '',
    columns: [
      { key: 'name', kind: 'text', value: (row) => row.name },
      { key: 'city', kind: 'city', value: (row) => row.city || '' },
      { key: 'rooms', kind: 'number', value: (row) => row.rooms },
      { key: 'quote', kind: 'number', value: (row) => row.quotePct },
      { key: 'sales', kind: 'number', value: (row) => row.salesSum },
      { key: 'refusals', kind: 'number', value: (row) => row.refusedPct },
      { key: 'spark', kind: 'number', value: (row) => (row.spark || []).reduce((sum, value) => sum + value, 0) },
      { key: 'training', kind: 'number', value: (row) => (row.trainingTotal ? (row.trainingPassed ?? 0) / row.trainingTotal : null) },
      { key: 'activity', kind: 'number', value: (row) => row.inactiveDays },
      { key: 'status', kind: 'text', value: (row) => (row.status === 'help' ? 'Нужна помощь' : 'Растёт') },
    ],
  });
  useEffect(() => {
    onRows?.(dir.rows.length, dir.matched);
  }, [dir.rows.length, dir.matched, onRows]);
  if (!rows.length) return null;
  return (
    <section className={styles.panel} data-stagger aria-label="Компании" data-testid="analytics-partners">
      <h3>Компании</h3>
      <p className={styles.lead}>Строка открывает карточку партнёра: воронка, команда, обучение, журнал помощи.</p>
      <PartnerCityBar
        cities={dir.cities}
        withoutCity={dir.withoutCity}
        city={dir.city}
        onCity={dir.setCity}
        query={dir.query}
        onQuery={dir.setQuery}
        sort={dir.sort}
        sortColumns={NETWORK_SORT}
        onSort={dir.pickSort}
      />
      {dir.rows.length ? (
        <div className={`${styles.tableWrap} ${styles.cards}`}>
          <table className={styles.table}>
            <thead>
              <tr>
                {NETWORK_SORT.map((column) => (
                  <SortableTh key={column.key} label={column.label} column={column.key} sort={dir.sort} onSort={dir.toggleSort} />
                ))}
              </tr>
            </thead>
            <tbody>
              {dir.rows.map((row) => (
                <tr key={row.orgId}>
                  <td data-label="Компания">
                    <button type="button" className={styles.action} onClick={() => onOpen?.(row.orgId)}>
                      <span className={styles.who}>{row.name}</span>
                    </button>
                  </td>
                  <td data-label="Город">{row.city || '—'}</td>
                  <td data-label="Комнаты">{row.rooms} {row.trendRooms === 'up' ? <span className={styles.up}>▲</span> : row.trendRooms === 'down' ? <span className={styles.down}>▼</span> : null}</td>
                  <td data-label="До КП">{row.quotePct == null ? '—' : `${row.quotePct}%`}</td>
                  <td data-label="Завершено, ₽">{formatRub(row.salesSum)} {row.trendSales === 'up' ? <span className={styles.up}>▲</span> : row.trendSales === 'down' ? <span className={styles.down}>▼</span> : null}</td>
                  <td data-label="Отказы" className={row.refusedPct != null && row.refusedPct >= 40 ? styles.down : undefined}>{row.refusedPct == null ? '—' : `${row.refusedPct}%`}</td>
                  <td data-label="8 недель">{row.spark ? <Spark points={row.spark} /> : '—'}</td>
                  <td data-label="Обучение">{row.trainingTotal ? `${row.trainingPassed ?? 0} из ${row.trainingTotal}` : '—'}</td>
                  <td data-label="Последняя активность">{row.inactiveDays == null ? 'нет данных' : row.inactiveDays <= 0 ? 'сегодня' : `${row.inactiveDays} дн. назад`}</td>
                  <td data-label="Статус">{row.status === 'help' ? <span className={styles.badge} data-status="help">Нужна помощь</span> : <span className={styles.badge} data-status="growing">Растёт</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.lead}>Ничего не найдено</p>
      )}
      <p className={styles.foot}>Колонки «Входы · Проблемомер · Калькулятор · PDF · Шаринг · м² · Панели» остаются на вкладке «Компании», раздел «Работа с инструментами».</p>
    </section>
  );
}

export function AnalyticsOverview({
  variant,
  rooms,
  events,
  people,
  orgs,
  userId,
  from,
  to,
  onOpenRoom,
  onOpenPartner,
  onOpenLesson,
  onDrill,
  extra,
}: {
  variant: 'network' | 'company' | 'mine';
  rooms: Room[];
  events: EventRow[];
  people: Person[];
  orgs: Org[];
  userId?: string;
  from: string | null;
  to: string | null;
  onOpenRoom?: (id: string) => void;
  onOpenPartner?: (orgId: string) => void;
  onOpenLesson?: (route: TrainerRoute) => void;
  onDrill?: (metric: string) => void;
  extra?: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useStaggerIn(rootRef, ':scope > [data-stagger]', `${variant}|${from}|${to}`, { y: 10, stagger: 0.06, duration: 0.4, max: 0.3 });
  // «Показать ещё» помнится до конца сессии: после перехода в разбор и «Назад» подробности остаются открытыми.
  const [more, setMoreState] = useState(readMore);
  const setMore = (update: (value: boolean) => boolean) => {
    setMoreState((value) => {
      const next = update(value);
      try {
        sessionStorage.setItem(MORE_KEY, next ? '1' : '0');
      } catch {
        // хранилище недоступно: просто не запоминаем
      }
      return next;
    });
  };
  const helpId = useId();
  const [rowWindow, setRowWindow] = useState<{ shown: number; total: number } | null>(null);
  const reportRows = useCallback((shown: number, total: number) => {
    setRowWindow((prev) => (prev && prev.shown === shown && prev.total === total ? prev : { shown, total }));
  }, []);
  const allRowsShown = rowWindow != null && rowWindow.shown >= rowWindow.total;
  const trained = withTraining(people);
  const prev = previousRange(from, to);
  const mineRooms = variant === 'mine'
    ? rooms.filter((room) => room.createdBy === userId || room.assignedTo === userId)
    : rooms;
  const funnel = computeRoomFunnel({
    rooms: variant === 'mine' ? mineRooms : rooms,
    events,
    from,
    to,
    userId: variant === 'mine' ? userId : null,
  });
  const prevFunnel = prev
    ? computeRoomFunnel({
        rooms: variant === 'mine' ? mineRooms : rooms,
        events,
        from: prev.from,
        to: prev.to,
        userId: variant === 'mine' ? userId : null,
      })
    : null;
  const companyFunnel = variant === 'mine' ? computeRoomFunnel({ rooms, events, from, to }) : null;
  const money = moneySnapshot(variant === 'mine' ? mineRooms : rooms, { from, to, userId: variant === 'mine' ? userId : null });
  const prevMoney = prev ? moneySnapshot(variant === 'mine' ? mineRooms : rooms, { from: prev.from, to: prev.to, userId: variant === 'mine' ? userId : null }) : null;
  const activity = companyActivity({ orgs, rooms, events, from, to });
  const prevActivity = prev ? companyActivity({ orgs, rooms, events, from: prev.from, to: prev.to }) : null;
  const quote = funnel.stages.find((stage) => stage.id === 'quote');
  const quotePct = funnel.total ? Math.round(((quote?.count || 0) / funnel.total) * 100) : null;
  const prevQuote = prevFunnel?.stages.find((stage) => stage.id === 'quote');
  const prevQuotePct = prevFunnel?.total ? Math.round(((prevQuote?.count || 0) / prevFunnel.total) * 100) : null;
  const install = funnel.stages.find((stage) => stage.id === 'install');
  const consults = funnel.stages.find((stage) => stage.id === 'problemomer')?.count || 0;
  const prevConsults = prevFunnel?.stages.find((stage) => stage.id === 'problemomer')?.count ?? null;
  const trainingByOrg: Record<string, { staffTotal: number; passed: number; tried: number }> = {};
  for (const person of trained) {
    if (!person.orgId) continue;
    const row = trainingByOrg[person.orgId] || { staffTotal: 0, passed: 0, tried: 0 };
    row.staffTotal += 1;
    if (person.trainingSets > 0) row.tried += 1;
    if (person.passed) row.passed += 1;
    trainingByOrg[person.orgId] = row;
  }
  const tried = Object.values(trainingByOrg).reduce((sum, row) => sum + row.tried, 0) || trained.filter((person) => person.trainingSets > 0).length;
  const staffTotal = Object.values(trainingByOrg).reduce((sum, row) => sum + row.staffTotal, 0) || trained.length;
  const signals = variant === 'network'
    ? buildNetworkSignals({ orgs, rooms, events, training: trainingByOrg, from, to })
    : [];
  const today = ownerTodayItems({ rooms: variant === 'mine' ? mineRooms : rooms, events, users: trained, from, to });
  const partners = variant === 'network'
    ? buildPartnerComparison({ orgs, rooms, events, training: trainingByOrg, from, to }).rows
    : [];
  let best: { name: string; pct: number } | null = null;
  if (variant === 'network') {
    const rated = orgs
      .map((org) => {
        const local = computeRoomFunnel({ rooms: rooms.filter((room) => room.orgId === org.id), events, from, to, orgId: org.id });
        const reached = local.stages.find((stage) => stage.id === 'quote')?.count || 0;
        return local.total ? { name: org.name, pct: Math.round((reached / local.total) * 100), total: local.total } : null;
      })
      .filter((row): row is { name: string; pct: number; total: number } => Boolean(row));
    if (rated.length >= 2) {
      rated.sort((a, b) => b.pct - a.pct);
      best = rated[0];
    }
  }
  const companyQuote = companyFunnel?.total
    ? Math.round((((companyFunnel.stages.find((stage) => stage.id === 'quote')?.count || 0) / companyFunnel.total) * 100))
    : null;
  const companyInstall = companyFunnel && (companyFunnel.stages.find((stage) => stage.id === 'quote')?.count || 0)
    ? Math.round((((companyFunnel.stages.find((stage) => stage.id === 'install')?.count || 0) / (companyFunnel.stages.find((stage) => stage.id === 'quote')?.count || 1)) * 100))
    : null;
  const refusals = refusalStats((variant === 'mine' ? mineRooms : rooms) as never, { from, to });
  const topReason = refusals.byReason[0];
  const maxReason = Math.max(1, ...refusals.byReason.map((row) => row.count));
  const sparkEnd = to;
  const salesSpark = weeklySpark(variant === 'mine' ? mineRooms : rooms, { end: sparkEnd });
  const roomTitle = (room: Room) => room.clientName || room.roomName || room.address || 'Комната';
  const callbacks = mineRooms.filter((room) => room.status === 'quote_sent');
  const noOffer = mineRooms.filter((room) => (room.status === 'draft' || room.status === 'measured') && room.room);
  const soon = mineRooms.filter((room) => room.status === 'measured' || room.status === 'draft').slice(0, 5);
  const callRows = [
    ...callbacks.map((room) => ({
      id: room.id,
      tone: 'bad' as const,
      title: roomTitle(room),
      text: 'КП отправлено, ответа нет',
      action: room.clientPhone ? 'Позвонить' : 'Открыть',
      href: room.clientPhone ? `tel:${room.clientPhone}` : null,
    })),
    ...noOffer.filter((room) => !callbacks.some((item) => item.id === room.id)).map((room) => ({
      id: room.id,
      tone: 'bad' as const,
      title: roomTitle(room),
      text: 'Проблемомер пройден, предложения не было',
      action: 'Предложить',
      href: null,
    })),
    ...soon.filter((room) => room.status === 'measured').map((room) => ({
      id: `soon-${room.id}`,
      tone: 'good' as const,
      title: roomTitle(room),
      text: 'Ближайший замер',
      action: 'Открыть',
      href: null,
    })),
  ].slice(0, 6);
  const staff = trained.filter((person) => ['sales', 'measurer', 'crew', 'owner'].includes(normalizeRole(person.role)));
  const attr = variant === 'network' ? 'data-admin-insights' : variant === 'mine' ? 'data-manager-insights' : 'data-owner-insights';

  return (
    <div {...{ [attr]: '' }}>
    <div ref={rootRef} className={styles.root}>
      <div className={styles.kpis} data-analytics-kpi-row data-stagger>
        {variant === 'network' ? (
          <article className={styles.kpi}>
            <span className={styles.kicker}>Компании в работе <Help label="Компании в работе" text="Компания в работе, если за период есть комната, вход или другое событие." /></span>
            <strong className={styles.figure}><AnimatedNumber value={activity.activeOrgIds.length} /><span className={styles.unit}> из {orgs.length}</span></strong>
            <Delta current={activity.activeOrgIds.length} previous={prevActivity ? prevActivity.activeOrgIds.length : null} absolute />
            <Meter value={orgs.length ? (activity.activeOrgIds.length / orgs.length) * 100 : 0} />
            <span className={styles.hint}>создавали комнаты или входили за период</span>
          </article>
        ) : variant === 'company' ? (
          <article className={styles.kpi}>
            <span className={styles.kicker}>Комнаты за период <Help label="Комнаты за период" text="Комнаты, созданные в выбранном периоде." /></span>
            <strong className={styles.figure}><AnimatedNumber value={funnel.total} /></strong>
            <Delta current={funnel.total} previous={prevFunnel ? prevFunnel.total : null} absolute />
            <span className={styles.hint}>{money.completedRooms} завершено без отказа</span>
          </article>
        ) : (
          <article className={styles.kpi}>
            <span className={styles.kicker}>Консультации <Help label="Консультации" text="Комнаты периода, где пройден Проблемомер или клиент ушёл дальше." /></span>
            <strong className={styles.figure}><AnimatedNumber value={consults} /></strong>
            <Delta current={consults} previous={prevConsults} absolute />
            <Spark points={salesSpark} />
            <span className={styles.hint}>пройден Проблемомер с клиентом</span>
          </article>
        )}

        {variant === 'mine' ? (
          <article className={styles.kpi}>
            <span className={styles.kicker}>Предложили MultiFrame <Help label="Предложили MultiFrame" text="Доля ваших комнат периода, дошедших до отправленного КП." /></span>
            <strong className={styles.figure}>{quotePct == null ? '—' : <><AnimatedNumber value={quotePct} /><span className={styles.unit}>%</span></>}</strong>
            <Delta current={quotePct ?? 0} previous={prevQuotePct} points />
            {companyQuote != null ? <span className={styles.hint}>в среднем по компании {companyQuote}%</span> : null}
          </article>
        ) : (
          <article className={styles.kpi} onClick={() => onDrill?.('area')}>
            <span className={styles.kicker}>{variant === 'network' ? 'Завершено по сети' : 'Завершено'} <Help label="Завершено" text="Сумма по комнатам, закрытым без отказа в выбранном периоде." /></span>
            <button type="button" className={styles.figureBtn} aria-pressed={false} onClick={(event) => { event.stopPropagation(); onDrill?.('area'); }}>
              <strong className={styles.figure}><AnimatedNumber value={money.completedRub} format={formatRub} /></strong>
            </button>
            <Delta current={money.completedRub} previous={prevMoney ? prevMoney.completedRub : null} />
            <span className={styles.hint}>{String(money.completedArea).replace('.', ',')} м²</span>
            <Spark points={salesSpark} />
            {money.pipelineRub > 0 ? <span className={styles.hint}>ещё {formatRub(money.pipelineRub)} в работе</span> : null}
          </article>
        )}

        {variant === 'mine' ? (
          <article className={styles.kpi}>
            <span className={styles.kicker}>КП → монтаж <Help label="КП → монтаж" text="Из комнат с отправленным КП сколько дошло до монтажа." /></span>
            <strong className={styles.figure}>{(quote?.count || 0) ? <><AnimatedNumber value={install?.count || 0} /><span className={styles.unit}> из {quote?.count}</span></> : '—'}</strong>
            {(quote?.count || 0) > 0 ? <Meter value={((install?.count || 0) / (quote?.count || 1)) * 100} /> : null}
            {companyInstall != null ? <span className={styles.hint}>по компании {companyInstall}%</span> : null}
          </article>
        ) : (
          <article className={styles.kpi}>
            <span className={styles.kicker}>Дошли до КП <Help label="Дошли до КП" text="Комнаты периода, дошедшие до отправленного коммерческого предложения." /></span>
            <strong className={styles.figure}>{quotePct == null ? '—' : <><AnimatedNumber value={quotePct} /><span className={styles.unit}>%</span></>}</strong>
            <Delta current={quotePct ?? 0} previous={prevQuotePct} points />
            <span className={styles.hint}>{quote?.count || 0} из {funnel.total}</span>
            {quotePct != null ? <Meter value={quotePct} /> : null}
            {best ? <span className={styles.hint}>лучшая компания {best.pct}%</span> : null}
          </article>
        )}

        {variant === 'mine' ? (
          <article className={styles.kpi} onClick={() => onDrill?.('area')}>
            <span className={styles.kicker}>Мои продажи <Help label="Мои продажи" text="Сумма ваших комнат, закрытых без отказа за период." /></span>
            <button type="button" className={styles.figureBtn} aria-pressed={false} onClick={(event) => { event.stopPropagation(); onDrill?.('area'); }}>
              <strong className={styles.figure}><AnimatedNumber value={money.completedRub} format={formatRub} /></strong>
            </button>
            <Delta current={money.completedRub} previous={prevMoney ? prevMoney.completedRub : null} />
            <span className={styles.hint}>{String(money.completedArea).replace('.', ',')} м²</span>
            <Spark points={weeklySpark(mineRooms, { end: sparkEnd })} />
            {money.pipelineRub > 0 ? <span className={styles.hint}>ещё {formatRub(money.pipelineRub)} в работе</span> : null}
          </article>
        ) : (
          <article className={styles.kpi}>
            <span className={styles.kicker}>Обучение пройдено <Help label="Обучение пройдено" text="Сотрудники, которые сдали хотя бы один сценарий тренажёра." /></span>
            <strong className={styles.figure}>{staffTotal ? <><AnimatedNumber value={tried} /><span className={styles.unit}> из {staffTotal}</span></> : '—'}</strong>
            {staffTotal ? <Meter value={(tried / staffTotal) * 100} /> : null}
            <span className={styles.hint}>сдали хотя бы один сценарий тренажёра</span>
          </article>
        )}
      </div>

      <div className={styles.pair} data-stagger>
        {variant === 'network' ? (
          <section className={styles.panel} aria-label="Сигналы сети">
            <h3>Сигналы сети</h3>
            <p className={styles.lead}>Кому из партнёров нужна помощь. Звонок отмечается в журнале помощи.</p>
            <ul className={styles.signals}>
              {signals.length ? signals.slice(0, 4).map((signal) => (
                <li key={signal.id} className={styles.signal}>
                  <i className={styles.dot} data-tone={signalTone(signal.id)} />
                  <div>
                    <strong>{signal.name}: {signal.title.toLowerCase()}</strong>
                    <span>{signal.text}</span>
                  </div>
                  <button type="button" className={styles.action} onClick={() => {
                    if (signal.id.endsWith(':training')) {
                      onOpenLesson?.({ page: 'home' });
                      return;
                    }
                    onOpenPartner?.(signal.orgId);
                  }}>
                    {signalAction(signal.id)} →
                  </button>
                </li>
              )) : <li className={styles.emptyRow}>Сигналов за период нет, всё спокойно</li>}
            </ul>
          </section>
        ) : variant === 'company' ? (
          <section className={styles.panel} aria-label="Что сделать сегодня">
            <h3>Что сделать сегодня</h3>
            <p className={styles.lead}>Сначала то, что ждёт ответа или движения.</p>
            <ul className={styles.signals}>
              <li className={styles.signal}>
                <i className={styles.dot} data-tone={today.staleQuotes.length ? 'bad' : 'good'} />
                <div>
                  <strong>КП без ответа больше 3 дней: {today.staleQuotes.length}</strong>
                  <span>{today.staleQuotes[0] ? roomTitle(today.staleQuotes[0] as Room) : 'таких комнат нет'}</span>
                </div>
                {today.staleQuotes[0] ? (
                  <a className={styles.action} href={`tel:${(today.staleQuotes[0] as Room).clientPhone || ''}`}>Позвонить →</a>
                ) : null}
              </li>
              <li className={styles.signal}>
                <i className={styles.dot} data-tone={today.stale.length ? 'warn' : 'good'} />
                <div>
                  <strong>Без движения 7 дней: {today.stale.length}</strong>
                  <span>{today.stale[0] ? roomTitle(today.stale[0] as Room) : 'таких комнат нет'}</span>
                </div>
                {today.stale[0] ? (
                  <button type="button" className={styles.action} onClick={() => onOpenRoom?.((today.stale[0] as Room).id)}>Открыть →</button>
                ) : null}
              </li>
              <li className={styles.signal}>
                <i className={styles.dot} data-tone={today.notStarted.length ? 'warn' : 'good'} />
                <div>
                  <strong>Не начали тренажёр: {today.notStarted.length}</strong>
                  <span>{today.notStarted[0] ? ((today.notStarted[0] as Person).displayName || (today.notStarted[0] as Person).login) : 'все, у кого есть тренажёр, уже открывали его'}</span>
                </div>
                {today.notStarted.length ? (
                  <button type="button" className={styles.action} onClick={() => onOpenLesson?.({ page: 'home' })}>Напомнить →</button>
                ) : null}
              </li>
            </ul>
          </section>
        ) : (
          <section className={styles.panel} aria-label="Кому перезвонить">
            <h3>Кому перезвонить</h3>
            <p className={styles.lead}>Сначала самые старые. Нажмите — откроется комната.</p>
            <ul className={styles.signals}>
              {callRows.length ? callRows.map((row) => (
                <li key={row.id} className={styles.signal}>
                  <i className={styles.dot} data-tone={row.tone} />
                  <div>
                    <strong>{row.title}</strong>
                    <span>{row.text}</span>
                  </div>
                  {row.href ? (
                    <a className={styles.action} href={row.href}>{row.action} →</a>
                  ) : (
                    <button type="button" className={styles.action} onClick={() => onOpenRoom?.(row.id.replace(/^soon-/, ''))}>{row.action} →</button>
                  )}
                </li>
              )) : <li className={styles.emptyRow}>Сейчас перезванивать некому</li>}
            </ul>
          </section>
        )}

        <Funnel
          title={variant === 'mine' ? 'Моя воронка' : variant === 'network' ? 'Путь клиента по сети' : 'Путь клиента'}
          lead={variant === 'mine' ? 'Мои комнаты за период. Пунктир — средняя по компании.' : 'Комнаты за период, пунктир — прошлый период той же длины.'}
          current={funnel}
          marks={variant === 'mine' ? companyFunnel : prevFunnel}
          markTitle={variant === 'mine' ? 'Средняя по компании' : 'Прошлый период'}
          tone={variant === 'mine' && funnel.bottleneck ? 'bad' : 'good'}
        />
      </div>

      {variant === 'mine' ? (
        <section className={styles.panel} data-stagger aria-label="Почему отказываются мои клиенты">
          <h3>Почему отказываются мои клиенты</h3>
          {refusals.total ? <p className={styles.lead}>{refusals.total} за период</p> : null}
          {!refusals.total ? (
            <div className={styles.empty}>
              <span className={styles.emptyIcon} aria-hidden="true">✓</span>
              <div>
                <strong>Отказов за период нет</strong>
                <span>Если клиент откажется, здесь появится причина и сценарий из тренажёра.</span>
              </div>
            </div>
          ) : null}
          {refusals.byReason.length ? (
            <ul className={styles.reasons}>
              {refusals.byReason.slice(0, 4).map((row) => (
                <li key={row.key} className={styles.reason}>
                  <span>{row.title}</span>
                  <strong>{row.count}</strong>
                  <span className={styles.track} style={{ gridColumn: '1 / -1' }}>
                    <span className={styles.fill} style={{ width: `${Math.round((row.count / maxReason) * 100)}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {topReason ? (
            <p className={styles.note}>
              <b>Совет:</b> чаще всего звучит «{topReason.title}». В тренажёре есть сценарий на это возражение.{' '}
              <button type="button" onClick={() => onOpenLesson?.(trainerRouteForRefusal(topReason.key) as TrainerRoute)}>Открыть тренажёр →</button>
            </p>
          ) : null}
        </section>
      ) : null}

      {variant === 'network' ? (
        <NetworkPartnersTable rows={partners} onOpen={onOpenPartner} onRows={reportRows} />
      ) : null}

      {variant === 'company' && staff.length ? (
        <section className={styles.panel} data-stagger aria-label="Команда">
          <h3>Команда</h3>
          <p className={styles.lead}>Показатель роли за период. Стрелка — к прошлому периоду той же длины.</p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Сотрудник</th>
                  <th>Роль</th>
                  <th>Сейчас</th>
                  <th>Сдвиг</th>
                  <th>Обучение</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {staff.map((person) => {
                  const nowMetric = roleMetric(person, rooms, { from, to });
                  const prevMetric = prev ? roleMetric(person, rooms, { from: prev.from, to: prev.to }) : null;
                  const shift = formatShift(nowMetric.value, prevMetric?.value ?? null, { points: Boolean(nowMetric.points) });
                  const help = person.trainingSets <= 0 || shift?.dir === 'down';
                  return (
                    <tr key={person.id}>
                      <td className={styles.who}>{person.displayName || person.login}</td>
                      <td>{ROLE_LABELS[normalizeRole(person.role) as UserRole] || person.role}</td>
                      <td>{nowMetric.value}{nowMetric.points ? '%' : ''}</td>
                      <td>{shift ? <span className={shift.dir === 'up' ? styles.up : shift.dir === 'down' ? styles.down : styles.flat}>{shift.dir === 'flat' ? 'без изменений' : shift.text}</span> : '—'}</td>
                      <td>{person.levelTitle}</td>
                      <td>{help ? <span className={styles.badge} data-status="help">Нужна помощь</span> : shift?.dir === 'up' ? <span className={styles.badge} data-status="growing">Растёт</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {extra && !allRowsShown ? (
        <button type="button" className={styles.more} aria-expanded={more} id={helpId} onClick={() => setMore((value) => !value)}>
          {more ? 'Свернуть' : 'Показать ещё'}
        </button>
      ) : null}
    </div>
    {extra && (more || allRowsShown) ? <div className={styles.foldInner}>{extra}</div> : null}
    </div>
  );
}
