import { useId, useMemo, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { AnimatedNumber, useStaggerIn } from '../ui/gsapMotion';
import { ROLE_LABELS, normalizeRole, type UserRole } from '../../../../packages/shared/partner';
import { formatRub, previousRange } from '../../../../packages/shared/periodSummary';
import { refusalStats } from '../../../../packages/shared/refusal.js';
import {
  activeStaffIds,
  buildNetworkSignals,
  companyActivity,
  computeRoomFunnel,
  formatShift,
  moneySnapshot,
  ownerTodayItems,
  fieldWeekSummary,
  reachedInstallRate,
  resultsTotal,
  roleMetric,
  roomVolume,
  tileAreaBreakdown,
  trainerRouteForRefusal,
  weeklySpark,
  type RoomFunnel,
} from '../../../../packages/shared/roomFunnel.js';
import { demoTrainingFor } from '../../../../packages/shared/trainingDemo.js';
import { summarizeUserTraining } from '../../../../packages/shared/trainingStats.js';
import type { TrainerRoute } from '../trainer/route';
import styles from './RoleInsights.module.css';

type Room = {
  id: string;
  orgId?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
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

type EventRow = { at?: string; tool?: string; action?: string; userId?: string | null; login?: string; orgId?: string | null; object?: { areaM2?: number; objectId?: string; roomId?: string } | null };

const HELP_KEY = 'mf-help-journal';

export function recordHelpNote(note: { orgId: string; name: string; kind: 'call' | 'remind'; text: string }) {
  if (typeof localStorage === 'undefined') return;
  const prev = JSON.parse(localStorage.getItem(HELP_KEY) || '[]');
  const list = Array.isArray(prev) ? prev : [];
  list.unshift({ ...note, id: `${Date.now()}`, at: new Date().toISOString() });
  localStorage.setItem(HELP_KEY, JSON.stringify(list.slice(0, 100)));
}

function roomTitle(room: Room): string {
  return room.clientName || room.roomName || room.address || 'Комната';
}

function withTraining(people: Person[]): Array<Person & { trainingKnown: boolean; trainingSets: number; levelTitle: string }> {
  return people.map((person) => {
    const demo = person.login ? demoTrainingFor(person.login) : { attempts: [], materials: [] };
    const known = demo.attempts.length > 0 || demo.materials.length > 0;
    const summary = summarizeUserTraining(demo.attempts, demo.materials);
    return { ...person, trainingKnown: known, trainingSets: summary.sets, levelTitle: known ? summary.level.title : '—' };
  });
}

function Spark({ points }: { points: number[] }) {
  const max = Math.max(1, ...points);
  const d = points
    .map((value, index) => {
      const x = points.length <= 1 ? 0 : (index / (points.length - 1)) * 100;
      const y = 26 - (value / max) * 22;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg className={styles.spark} viewBox="0 0 100 28" aria-hidden="true">
      <path className={styles.sparkLine} pathLength={100} d={d} fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function Stack({
  children,
  stamp,
  ...rest
}: {
  children: ReactNode;
  stamp: string;
} & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  useStaggerIn(ref, ':scope > *', stamp, { y: 10, stagger: 0.06, duration: 0.42, max: 0.32 });
  return (
    <div ref={ref} className={styles.stack} {...rest}>
      {children}
    </div>
  );
}

function Shift({ current, previous, points = false }: { current: number; previous: number | null; points?: boolean }) {
  const shift = formatShift(current, previous, { points });
  const tipId = useId();
  if (!shift) return <span className={styles.flat}>—</span>;
  const cls = shift.dir === 'up' ? styles.up : shift.dir === 'down' ? styles.down : styles.flat;
  return (
    <span className={`${styles.shift} ${cls}`} data-testid="kpi-delta" title="к предыдущему периоду" aria-describedby={tipId}>
      {shift.text}
      <span id={tipId} role="tooltip" className={styles.shiftTip}>к предыдущему периоду</span>
    </span>
  );
}

function Hero({
  label,
  value,
  figure,
  figureFormat,
  hint,
  help,
  current,
  previous,
  points,
  spark,
  company,
  onClick,
}: {
  label: string;
  value: ReactNode;
  /** Число для счётчика. Если не задано, показывается value как есть. */
  figure?: number | null;
  figureFormat?: (n: number) => string;
  hint?: string;
  help: string;
  current: number;
  previous: number | null;
  points?: boolean;
  spark?: number[];
  company?: string;
  onClick?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const body = (
    <>
      <span className={styles.tileTop}>
        <span className={styles.label}>{label}</span>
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
          <span className={styles.helpText} role="tooltip">{help}</span>
        </button>
      </span>
      <strong className={styles.value}>
        {figure != null && Number.isFinite(figure) ? (
          <AnimatedNumber value={figure} format={figureFormat ?? ((n) => String(Math.round(n)))} />
        ) : (
          value
        )}
      </strong>
      {hint ? <span className={styles.sub}>{hint}</span> : null}
      <Shift current={current} previous={previous} points={points} />
      {spark ? <Spark points={spark} /> : null}
      {company ? <span className={styles.company}>{company}</span> : null}
    </>
  );
  if (!onClick) return <div className={styles.tile}>{body}</div>;
  return (
    <button type="button" className={styles.tile} aria-pressed={false} onClick={onClick}>
      {body}
    </button>
  );
}

function FunnelView({
  current,
  previous,
  rooms,
  onOpenRoom,
}: {
  current: RoomFunnel;
  previous: RoomFunnel | null;
  rooms: Room[];
  onOpenRoom?: (id: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const base = Math.max(1, current.stages[0]?.count || 0);
  const picked = current.stages.find((stage) => stage.id === open);
  const pickedRooms = picked ? rooms.filter((room) => picked.roomIds.includes(room.id)) : [];
  return (
    <div data-journey-funnel data-funnel-compact>
      <h3 className={styles.label}>Путь клиента</h3>
      <p className={styles.sentence}>{current.sentence}</p>
      <ol className={styles.funnel}>
        {current.stages.map((stage, index) => {
          const prevCount = previous?.stages[index]?.count ?? null;
          const mark = prevCount == null ? null : Math.min(100, Math.round((prevCount / base) * 100));
          const bottleneck = current.bottleneck?.toId === stage.id;
          return (
            <li key={stage.id}>
              <button
                type="button"
                className={styles.stage}
                data-funnel-group={stage.id}
                data-expanded={open === stage.id ? '1' : '0'}
                data-bottleneck={bottleneck ? '1' : '0'}
                aria-label={`${index + 1}. ${stage.label}`}
                onClick={() => setOpen(stage.id === open ? null : stage.id)}
              >
                <span className={styles.stageHead}>
                  <span>{stage.label}</span>
                  <strong>
                    <AnimatedNumber value={stage.count} />
                    {index > 0 && stage.fromPrevPct != null ? ` · ${stage.fromPrevPct}%` : ''}
                  </strong>
                </span>
                <span className={styles.track}>
                  <span className={styles.fill} style={{ width: `${Math.round((stage.count / base) * 100)}%` }} />
                  {mark != null ? <span className={styles.mark} style={{ left: `${mark}%` }} title="Прошлый период" /> : null}
                </span>
              </button>
              {bottleneck ? (
                <button type="button" className={styles.act} onClick={() => setOpen(stage.id)}>
                  открыть список
                </button>
              ) : null}
            </li>
          );
        })}
      </ol>
      {picked ? (
        <ul className={styles.list} aria-label={picked.label}>
          {pickedRooms.length ? pickedRooms.map((room) => (
            <li key={room.id}>
              <button type="button" className={styles.row} onClick={() => onOpenRoom?.(room.id)}>
                <span>{roomTitle(room)}</span>
                <span>{room.room?.areaM2 ? `${room.room.areaM2} м²` : ''}</span>
              </button>
            </li>
          )) : <li className={styles.sub}>Комнат на этом этапе нет</li>}
        </ul>
      ) : null}
    </div>
  );
}

export function OwnerInsights({
  rooms,
  events,
  people,
  from,
  to,
  kpi,
  kpiPrev,
  onOpenRoom,
  onDrill,
  onOpenLesson,
}: {
  rooms: Room[];
  events: EventRow[];
  people: Person[];
  from: string | null;
  to: string | null;
  kpi: { problemomerResults: number; calculatorDone: number; pdf: number; executors: number; areaM2: number; panels: number };
  kpiPrev: { problemomerResults: number; calculatorDone: number; pdf: number; executors: number; areaM2: number; panels: number } | null;
  onOpenRoom?: (id: string) => void;
  onDrill?: (metric: string) => void;
  onOpenLesson?: (route: TrainerRoute) => void;
}) {
  const trained = useMemo(() => withTraining(people), [people]);
  const prevRange = previousRange(from, to);
  const funnel = useMemo(() => computeRoomFunnel({ rooms, events, from, to }), [rooms, events, from, to]);
  const prevFunnel = useMemo(
    () => (prevRange ? computeRoomFunnel({ rooms, events, from: prevRange.from, to: prevRange.to }) : null),
    [rooms, events, prevRange],
  );
  const money = moneySnapshot(rooms, { from, to });
  const prevMoney = prevRange ? moneySnapshot(rooms, { from: prevRange.from, to: prevRange.to }) : null;
  const install = reachedInstallRate(rooms, { from, to });
  const prevInstall = prevRange ? reachedInstallRate(rooms, { from: prevRange.from, to: prevRange.to }) : null;
  const sparkEnd = to;
  const salesSpark = weeklySpark(rooms.filter((room) => room.status === 'closed' && !room.refusal), { end: sparkEnd });
  const today = ownerTodayItems({
    rooms,
    events,
    users: trained,
    from,
    to,
  });
  const refusals = refusalStats(rooms as never, { from, to });
  const prevRefusals = prevRange ? refusalStats(rooms as never, { from: prevRange.from, to: prevRange.to }) : null;
  const staff = trained.filter((person) => ['sales', 'measurer', 'crew'].includes(normalizeRole(person.role)));
  const staffActive = activeStaffIds({ users: people, rooms, events, from, to });
  const top = rooms
    .filter((room) => room.status === 'closed' && !room.refusal)
    .slice()
    .sort((a, b) => Number(b.room?.areaM2 || 0) - Number(a.room?.areaM2 || 0))
    .slice(0, 5);
  const areaBasis = tileAreaBreakdown(events, rooms, { from, to });

  return (
    <Stack stamp={`${from}|${to}`} data-owner-insights>
      <div className={styles.hero} data-analytics-kpi-row>
        <Hero
          label="Завершено, ₽"
          value={formatRub(money.completedRub)}
          figure={money.completedRub}
          figureFormat={formatRub}
          hint={`${money.completedRooms} комнат · ${String(money.completedArea).replace('.', ',')} м²`}
          help="Сумма по комнатам, закрытым без отказа в выбранном периоде. Срок и площадь — по этим же комнатам."
          current={money.completedRub}
          previous={prevMoney?.completedRub ?? null}
          spark={salesSpark}
          onClick={() => onDrill?.('area')}
        />
        <Hero
          label="В работе, ₽"
          value={formatRub(money.pipelineRub)}
          figure={money.pipelineRub}
          figureFormat={formatRub}
          help="Сумма комнат на этапах «КП отправлено» и «Монтаж». Это ещё не закрытые деньги."
          current={money.pipelineRub}
          previous={prevMoney?.pipelineRub ?? null}
        />
        <Hero
          label="Дошли до монтажа, %"
          value={install.pct == null ? '—' : `${install.pct}%`}
          figure={install.pct}
          figureFormat={(n) => `${Math.round(n)}%`}
          hint={install.rooms ? `${install.reached} из ${install.rooms}` : 'комнат за период нет'}
          help="Комнаты периода, которые дошли до монтажа, делённые на все комнаты периода. Это не доля закрытых без отказа."
          current={install.pct ?? 0}
          previous={prevInstall?.pct ?? null}
          points
        />
        <Hero
          label="Срок сделки, дней"
          value={money.avgCycleDays == null ? '—' : String(money.avgCycleDays).replace('.', ',')}
          figure={money.avgCycleDays}
          figureFormat={(n) => String(Math.round(n * 10) / 10).replace('.', ',')}
          help="Сколько дней в среднем проходит от создания комнаты до завершения без отказа."
          current={money.avgCycleDays ?? 0}
          previous={prevMoney?.avgCycleDays ?? null}
        />
      </div>

      <FunnelView current={funnel} previous={prevFunnel} rooms={rooms} onOpenRoom={onOpenRoom} />

      <section aria-label="Что сделать сегодня">
        <h3>Что сделать сегодня</h3>
        <ul className={styles.list}>
          <li className={styles.row}>
            <span>КП без ответа больше 3 дней: {today.staleQuotes.length}</span>
            {today.staleQuotes[0] ? (
              <a className={styles.act} href={`tel:${(today.staleQuotes[0] as Room).clientPhone || ''}`}>Позвонить</a>
            ) : null}
          </li>
          <li className={styles.row}>
            <span>Проекты без движения 7 дней и больше: {today.stale.length}</span>
            {today.stale[0] ? (
              <button type="button" className={styles.act} onClick={() => onOpenRoom?.((today.stale[0] as Room).id)}>Открыть</button>
            ) : null}
          </li>
          <li className={styles.row}>
            <span>Не начали тренажёр: {today.notStarted.length}</span>
            {today.notStarted.length ? (
              <button type="button" className={styles.act} onClick={() => onOpenLesson?.({ page: 'home' })}>Напомнить</button>
            ) : null}
          </li>
          {today.problemomerDrop ? (
            <li className={styles.row}>
              <span>Проблемомер просели: было {today.problemomerDrop.previous}, стало {today.problemomerDrop.current}</span>
              <button type="button" className={styles.act} onClick={() => onOpenLesson?.({ page: 'scenarios' })}>Напомнить</button>
            </li>
          ) : null}
        </ul>
      </section>

      <section aria-label="Почему отказываются">
        <h3>Почему отказываются</h3>
        <p className={styles.sub}>
          Сейчас {refusals.total}
          {prevRefusals ? `, в прошлом периоде ${prevRefusals.total}` : ''}
        </p>
        <ul className={styles.list}>
          {refusals.byReason.length ? refusals.byReason.slice(0, 4).map((row) => (
            <li key={row.key} className={styles.row}>
              <span>{row.title}: {row.count}</span>
              <button type="button" className={styles.act} onClick={() => onOpenLesson?.(trainerRouteForRefusal(row.key) as TrainerRoute)}>
                Сценарий в обучении
              </button>
            </li>
          )) : <li className={styles.sub}>Отказов за период нет</li>}
        </ul>
      </section>

      <section aria-label="Команда">
        <h3>Команда</h3>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Сотрудник</th>
                <th>Роль</th>
                <th>Показатель</th>
                <th>Сейчас</th>
                <th>Сдвиг</th>
                <th>Обучение</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((person) => {
                const nowMetric = roleMetric(person, rooms, { from, to });
                const prevMetric = prevRange ? roleMetric(person, rooms, { from: prevRange.from, to: prevRange.to }) : null;
                return (
                  <tr key={person.id}>
                    <td>{person.displayName || person.login}</td>
                    <td>{ROLE_LABELS[normalizeRole(person.role) as UserRole] || person.role}</td>
                    <td>{nowMetric.label}</td>
                    <td>{nowMetric.value}{nowMetric.points ? '%' : ''} <span className={styles.sub}>{nowMetric.note}</span></td>
                    <td><Shift current={nowMetric.value} previous={prevMetric?.value ?? null} points={Boolean(nowMetric.points)} /></td>
                    <td>{person.levelTitle}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Топ завершённых">
        <h3>Топ-5 завершённых по м²</h3>
        <ul className={styles.list}>
          {top.map((room) => (
            <li key={room.id}>
              <button type="button" className={styles.row} onClick={() => onOpenRoom?.(room.id)}>
                <span>{roomTitle(room)}</span>
                <strong>{room.room?.areaM2 ?? 0} м²</strong>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <p className={styles.sub}>
        Площадь на плитке {kpi.areaM2} м². В детализации та же сумма по событиям: {areaBasis.areaM2} м², комнат {areaBasis.roomCount}.
      </p>
      <ToolsStrip kpi={{ ...kpi, executors: Math.max(kpi.executors, staffActive.length) }} kpiPrev={kpiPrev} rooms={rooms} from={from} to={to} onDrill={onDrill} />
    </Stack>
  );
}

function ToolsStrip({
  kpi,
  kpiPrev,
  rooms,
  from,
  to,
  onDrill,
}: {
  kpi: { problemomerResults: number; calculatorDone: number; pdf: number; executors: number; areaM2: number; panels: number };
  kpiPrev: { problemomerResults: number; calculatorDone: number; pdf: number; executors: number; areaM2: number; panels: number } | null;
  rooms: Room[];
  from: string | null;
  to: string | null;
  onDrill?: (metric: string) => void;
}) {
  const volume = roomVolume(rooms, { from, to });
  const prevRange = previousRange(from, to);
  const prevVolume = prevRange ? roomVolume(rooms, { from: prevRange.from, to: prevRange.to }) : null;
  const results = resultsTotal(kpi.problemomerResults, kpi.calculatorDone);
  const prevResults = kpiPrev ? resultsTotal(kpiPrev.problemomerResults, kpiPrev.calculatorDone) : null;
  return (
    <section aria-label="Работа с инструментами">
      <h3>Работа с инструментами</h3>
      <div className={styles.tools}>
        <Tool label="Проблемомер" value={kpi.problemomerResults} prev={kpiPrev?.problemomerResults ?? null} onClick={() => onDrill?.('problemomer')} />
        <Tool label="Расчёты в калькуляторе" value={kpi.calculatorDone} prev={kpiPrev?.calculatorDone ?? null} onClick={() => onDrill?.('calculator')} />
        <Tool label="PDF" value={kpi.pdf} prev={kpiPrev?.pdf ?? null} onClick={() => onDrill?.('pdf')} />
        <Tool label="Сотрудники в работе" value={kpi.executors} prev={kpiPrev?.executors ?? null} onClick={() => onDrill?.('staff')} />
        <Tool label="Посчитано м²" value={kpi.areaM2} prev={kpiPrev?.areaM2 ?? null} onClick={() => onDrill?.('area')} />
        <Tool label="Панели" value={kpi.panels} prev={kpiPrev?.panels ?? null} onClick={() => onDrill?.('panels')} />
        <Tool label="Средняя комната" value={volume.areaM2Avg} prev={prevVolume?.areaM2Avg ?? null} onClick={() => onDrill?.('avg')} />
        <Tool label="Результатов всего" value={results.total} prev={prevResults?.total ?? null} caption={results.caption} onClick={() => onDrill?.('done')} />
      </div>
    </section>
  );
}

function Tool({
  label,
  value,
  prev,
  caption,
  onClick,
}: {
  label: string;
  value: number;
  prev: number | null;
  caption?: string;
  onClick?: () => void;
}) {
  return (
    <button type="button" className={styles.tool} aria-pressed={false} onClick={onClick}>
      <span className={styles.label}>{label}</span>
      <strong>
        <AnimatedNumber
          value={value}
          format={(n) => (Number.isInteger(value) ? String(Math.round(n)) : String(Math.round(n * 10) / 10).replace('.', ','))}
        />
      </strong>
      <Shift current={value} previous={prev} />
      {caption ? <span className={styles.sub}>{caption}</span> : null}
    </button>
  );
}

export function ManagerInsights({
  rooms,
  companyRooms,
  events,
  userId,
  from,
  to,
  kpi,
  kpiPrev,
  onOpenRoom,
  onOpenLesson,
  onDrill,
}: {
  rooms: Room[];
  companyRooms: Room[];
  events: EventRow[];
  userId: string;
  from: string | null;
  to: string | null;
  kpi: { problemomerResults: number; calculatorDone: number; pdf: number; executors: number; areaM2: number; panels: number };
  kpiPrev: { problemomerResults: number; calculatorDone: number; pdf: number; executors: number; areaM2: number; panels: number } | null;
  onOpenRoom?: (id: string) => void;
  onOpenLesson?: (route: TrainerRoute) => void;
  onDrill?: (metric: string) => void;
}) {
  const mineRooms = rooms.filter((room) => room.createdBy === userId || room.assignedTo === userId);
  const prevRange = previousRange(from, to);
  const mine = computeRoomFunnel({ rooms: mineRooms, events, from, to, userId });
  const prev = prevRange ? computeRoomFunnel({ rooms: mineRooms, events, from: prevRange.from, to: prevRange.to, userId }) : null;
  const company = computeRoomFunnel({ rooms: companyRooms, events, from, to });
  const money = moneySnapshot(mineRooms, { from, to, userId });
  const prevMoney = prevRange ? moneySnapshot(mineRooms, { from: prevRange.from, to: prevRange.to, userId }) : null;
  const companyMoney = moneySnapshot(companyRooms, { from, to });
  const quote = mine.stages.find((stage) => stage.id === 'quote')?.count || 0;
  const install = mine.stages.find((stage) => stage.id === 'install')?.count || 0;
  const consults = mine.stages.find((stage) => stage.id === 'problemomer')?.count || 0;
  const offerPct = mine.total ? Math.round((quote / mine.total) * 100) : 0;
  const passPct = quote ? Math.round((install / quote) * 100) : 0;
  const companyOffer = company.total ? Math.round(((company.stages.find((stage) => stage.id === 'quote')?.count || 0) / company.total) * 100) : 0;
  const nowMs = Date.now();
  const callbacks = mineRooms.filter((room) => room.status === 'quote_sent');
  const noOffer = mineRooms.filter((room) => (room.status === 'draft' || room.status === 'measured') && room.room);
  const soon = mineRooms.filter((room) => room.status === 'measured' || room.status === 'draft').slice(0, 5);
  const refusals = refusalStats(mineRooms as never, { from, to });
  const topReason = refusals.byReason[0];
  void nowMs;
  return (
    <Stack stamp={`${from}|${to}|${userId}`} data-manager-insights>
      <h3>Моя аналитика</h3>
      <div className={styles.hero}>
        <Hero label="Консультации" value={String(consults)} figure={consults} help="Комнаты периода, где пройден Проблемомер или клиент ушёл дальше по пути." current={consults} previous={prev?.stages[1]?.count ?? null} company={`по компании ${company.stages[1]?.count ?? 0}`} />
        <Hero label="Предложили MultiFrame, %" value={`${offerPct}%`} figure={offerPct} figureFormat={(n) => `${Math.round(n)}%`} help="Доля ваших комнат периода, дошедших до отправленного КП." current={offerPct} previous={prev && prev.total ? Math.round(((prev.stages.find((stage) => stage.id === 'quote')?.count || 0) / prev.total) * 100) : null} points company={`по компании ${companyOffer}%`} />
        <Hero label="КП → монтаж" value={quote ? `${passPct}%` : '—'} figure={quote ? passPct : null} figureFormat={(n) => `${Math.round(n)}%`} help="Из комнат с отправленным КП сколько дошло до монтажа." current={passPct} previous={prev ? (() => { const q = prev.stages.find((stage) => stage.id === 'quote')?.count || 0; const i = prev.stages.find((stage) => stage.id === 'install')?.count || 0; return q ? Math.round((i / q) * 100) : null; })() : null} points />
        <Hero label="Мои продажи, ₽" value={formatRub(money.completedRub)} figure={money.completedRub} figureFormat={formatRub} help="Сумма ваших комнат, закрытых без отказа за период." current={money.completedRub} previous={prevMoney?.completedRub ?? null} company={`по компании ${formatRub(companyMoney.completedRub)}`} />
      </div>
      <section aria-label="Кому перезвонить">
        <h3>Кому перезвонить</h3>
        <ul className={styles.list}>
          <li className={styles.row}><span>КП без ответа: {callbacks.length}</span>{callbacks[0]?.clientPhone ? <a className={styles.act} href={`tel:${callbacks[0].clientPhone}`}>Позвонить</a> : null}</li>
          <li className={styles.row}><span>Проблемомер был, предложения не было: {noOffer.length}</span>{noOffer[0] ? <button type="button" className={styles.act} onClick={() => onOpenRoom?.(noOffer[0].id)}>Открыть</button> : null}</li>
          <li className={styles.row}><span>Ближайшие замеры: {soon.length}</span>{soon[0] ? <button type="button" className={styles.act} onClick={() => onOpenRoom?.(soon[0].id)}>Открыть</button> : null}</li>
        </ul>
      </section>
      <FunnelView current={mine} previous={prev} rooms={mineRooms} onOpenRoom={onOpenRoom} />
      <section aria-label="Мои причины отказов">
        <h3>Мои причины отказов</h3>
        {topReason ? (
          <p className={styles.sentence}>
            Чаще всего «{topReason.title}». Разберите это в тренажёре, прежде чем снова называть цену.
            <button type="button" className={styles.act} onClick={() => onOpenLesson?.(trainerRouteForRefusal(topReason.key) as TrainerRoute)}>Открыть сценарий</button>
          </p>
        ) : <p className={styles.sub}>Отказов за период нет</p>}
      </section>
      <ToolsStrip kpi={kpi} kpiPrev={kpiPrev} rooms={mineRooms} from={from} to={to} onDrill={onDrill} />
    </Stack>
  );
}

export function AdminInsights({
  orgs,
  rooms,
  events,
  people,
  from,
  to,
  onOpenPartner,
}: {
  orgs: Array<{ id: string; name: string; city?: string }>;
  rooms: Room[];
  events: EventRow[];
  people: Person[];
  from: string | null;
  to: string | null;
  onOpenPartner: (orgId: string) => void;
}) {
  const trained = useMemo(() => withTraining(people), [people]);
  const byOrg: Record<string, { staffTotal: number; passed: number; tried: number }> = {};
  for (const person of trained) {
    if (!person.orgId) continue;
    const row = byOrg[person.orgId] || { staffTotal: 0, passed: 0, tried: 0 };
    row.staffTotal += 1;
    if (person.trainingSets > 0) row.tried += 1;
    if (person.levelTitle === 'Уверенный' || person.levelTitle === 'Мастер') row.passed += 1;
    byOrg[person.orgId] = row;
  }
  const activity = companyActivity({ orgs, rooms, events, from, to });
  const signals = buildNetworkSignals({ orgs, rooms, events, training: byOrg, from, to });
  const passed = Object.values(byOrg).reduce((sum, row) => sum + row.passed, 0);
  const total = Object.values(byOrg).reduce((sum, row) => sum + row.staffTotal, 0);
  const [note, setNote] = useState<string | null>(null);
  return (
    <Stack stamp={`${from}|${to}`} data-admin-insights>
      <div className={styles.hero}>
        <Hero
          label="Компании в работе"
          value={<><AnimatedNumber value={activity.activeOrgIds.length} />{` из ${orgs.length}`}</>}
          help="Компания в работе, если за период есть комната, вход или другое событие. Касание сегодня тоже считается."
          current={activity.activeOrgIds.length}
          previous={null}
        />
        <Hero
          label="Обучение пройдено"
          value={<><AnimatedNumber value={passed} />{` из ${total || '—'}`}</>}
          help="Прошли те, чей уровень «Уверенный» или «Мастер»: доля верных с первой попытки от 75%. Кто только открыл тренажёр — «попробовали», в эту цифру не входят."
          current={passed}
          previous={null}
        />
      </div>
      <section aria-label="Сигналы сети">
        <h3>Сигналы сети</h3>
        <ul className={styles.list}>
          {signals.length ? signals.slice(0, 8).map((signal) => (
            <li key={signal.id} className={styles.signal} data-tone={signal.tone}>
              <strong>{signal.title}</strong>
              <span>{signal.text}</span>
              <span className={styles.actions}>
                <button type="button" className={styles.act} onClick={() => onOpenPartner(signal.orgId)}>Карточка</button>
                <button
                  type="button"
                  className={styles.act}
                  onClick={() => {
                    recordHelpNote({ orgId: signal.orgId, name: signal.name, kind: 'remind', text: signal.text });
                    setNote(`Напоминание для «${signal.name}» записано в журнал помощи`);
                  }}
                >
                  Напомнить
                </button>
              </span>
            </li>
          )) : <li className={styles.sub}>Сигналов за период нет</li>}
        </ul>
        {note ? <p role="status">{note}</p> : null}
      </section>
    </Stack>
  );
}

export function AdminTools({
  kpi,
  kpiPrev,
  rooms,
  from,
  to,
  onDrill,
}: {
  kpi: { problemomerResults: number; calculatorDone: number; pdf: number; executors: number; areaM2: number; panels: number };
  kpiPrev: { problemomerResults: number; calculatorDone: number; pdf: number; executors: number; areaM2: number; panels: number } | null;
  rooms: Room[];
  from: string | null;
  to: string | null;
  onDrill?: (metric: string) => void;
}) {
  return <ToolsStrip kpi={kpi} kpiPrev={kpiPrev} rooms={rooms} from={from} to={to} onDrill={onDrill} />;
}

export function FieldWeekCard({ rooms, userId, role }: { rooms: object[]; userId: string; role: 'measurer' | 'crew' }) {
  const summary = useMemo(() => fieldWeekSummary(rooms, { userId, role }), [rooms, userId, role]);
  return (
    <section className={styles.week} aria-label="Мои итоги недели" data-testid="week-summary">
      <div>
        <p className={styles.label}>Мои итоги недели</p>
        {role === 'measurer' ? (
          <strong>
            Замеров: {summary.measures ?? 0}
            {summary.avgDays == null ? '' : summary.avgDays < 1 ? ' · в тот же день' : ` · до замера ${String(summary.avgDays).replace('.', ',')} дн.`}
          </strong>
        ) : (
          <strong>Монтажей: {summary.installs ?? 0} · фотоотчётов: {summary.photos ?? 0}</strong>
        )}
      </div>
    </section>
  );
}
