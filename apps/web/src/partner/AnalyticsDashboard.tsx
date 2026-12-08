import { Skeleton } from './Skeleton';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type {
  AnalyticsBreakdownItem,
  AnalyticsDashboard as DashData,
  AnalyticsKpi,
  AnalyticsPartnerRow,
  AnalyticsSeriesPoint,
} from '../../../../packages/shared/partner';
import {
  HOUSE_TYPE_OPTIONS,
  OBJECT_STAGE_OPTIONS,
  ROOM_TYPE_LABELS,
  type HouseTypeOption,
  type ObjectStageOption,
  type RoomType,
} from '../state/types';
import { comfortTransitionLabel, comfortTransitionRank, mergeComfortTransitions } from '../state/simulation';
import type { DrillPeriod } from '../../../../packages/shared/staffDrill.js';
import { goAnalytics, OVERVIEW_LOCATION, useAnalyticsRoute } from './analyticsRoute';
import {
  analyticsStaffTotal,
  applyDashboardProbe,
  localDemoAllowed,
  composeCabinetAnalytics,
  loadSharedAnalyticsEvents,
  probeAnalyticsDashboard,
  roomsForCabinet,
  shownTileNumbers,
  type AnalyticsTileModel,
  formatPeriodLabel,
  getAnalyticsFocusOrg,
  getAnalyticsPeriod,
  monthLabel,
  presetRange,
  rangeFromYmd,
  setAnalyticsFocusOrg,
  setAnalyticsPeriod,
  subscribeAnalyticsFocusOrg,
  subscribeAnalyticsPeriod,
} from './analytics';
import { isDemoModeEnabled } from './demoMode';
import { calcModeLabel } from './calcModeLabel';
import { JournalDownload } from './JournalDownload';
import { spansMoreThanTwoMonths } from './periodSpan';
import { AnimatedNumber, useGrow, useStaggerIn } from '../ui/gsapMotion';
import { Segmented } from '../ui/Segmented';
import { PeriodCalendar } from './PeriodCalendar';
import { PhotoCases } from './photos/PhotoCases';
import { usePartner } from './PartnerContext';
import { StaffDrillDrawer } from './StaffDrillDrawer';
import { previousRange } from '../../../../packages/shared/periodSummary';
import { refusalStats } from '../../../../packages/shared/refusal.js';
import { computeClientJourney } from '../../../../packages/shared/clientJourney';
import { TrainingCompanyPage, TrainingTab, TrainingUserPage } from './TrainingAnalytics';
import { ROLE_LABELS, normalizeRole } from '../../../../packages/shared/partner';
import { JourneyFunnel } from './JourneyFunnel';
import { AdminTools } from './RoleInsights';
import { AnalyticsOverview } from './AnalyticsOverview';
import { companyActivity, tileAreaBreakdown } from '../../../../packages/shared/roomFunnel.js';
import type { TrainerRoute } from '../trainer/route';
import { StaffPersonalAnalytics } from './StaffPersonalAnalytics';
import { listStaffForOrg } from './localStore';
import { PartnerCityBar, SortableTh } from './PartnerCityBar';
import { filterByCityAndName } from './partnerCityList';
import { assembleToolCompanies } from './toolCompanies';
import { PartnerComparisonTable, PeriodSummaryBlock, usePeriodSummary } from './PeriodSummary';
import { usePartnerDirectory } from './usePartnerDirectory';
import { PartnerRating } from './PartnerRating';
import { analyticsFiltersKey, analyticsSectionTitle, shouldFlashAnalyticsReload } from './analyticsReload';
import { AnimatePresence, m, usePrefersReducedMotion } from './motionBits';
import styles from './partner.module.css';

const HOUSE_LABELS = Object.fromEntries(
  HOUSE_TYPE_OPTIONS.map((o) => [o.id, o.label]),
) as Record<HouseTypeOption, string>;

const STAGE_LABELS = Object.fromEntries(
  OBJECT_STAGE_OPTIONS.map((o) => [o.id, o.label]),
) as Record<ObjectStageOption, string>;

const TOOL_SORT = [
  { key: 'name', label: 'Компания' },
  { key: 'city', label: 'Город' },
  { key: 'logins', label: 'Входы' },
  { key: 'problemomer', label: 'Пробл.' },
  { key: 'calculator', label: 'Кальк.' },
  { key: 'pdf', label: 'PDF' },
  { key: 'shares', label: 'Шаринг' },
  { key: 'area', label: 'м²' },
  { key: 'panels', label: 'Пан.' },
  { key: 'activity', label: 'Активность' },
] as const;

function PartnerToolsTable({
  partners,
  inactive,
  orgs,
}: {
  partners: AnalyticsPartnerRow[];
  inactive: Array<{ orgId: string; name: string; city?: string }>;
  orgs: Array<{ id: string; name: string; city: string }>;
}) {
  const roster = assembleToolCompanies({ orgs, partners, inactive });
  const dir = usePartnerDirectory(roster.rows, {
    name: (row) => row.companyName,
    city: (row) => row.city || '',
    catalogCities: roster.cities,
    columns: [
      { key: 'name', kind: 'text', value: (row) => row.companyName },
      { key: 'city', kind: 'city', value: (row) => row.city || '' },
      { key: 'logins', kind: 'number', value: (row) => row.logins },
      { key: 'problemomer', kind: 'number', value: (row) => row.problemomer },
      { key: 'calculator', kind: 'number', value: (row) => row.calculator },
      { key: 'pdf', kind: 'number', value: (row) => row.pdf },
      { key: 'shares', kind: 'number', value: (row) => row.shares },
      { key: 'area', kind: 'number', value: (row) => row.areaM2 },
      { key: 'panels', kind: 'number', value: (row) => row.panels },
      { key: 'activity', kind: 'number', value: (row) => (row.lastActiveAt ? Date.parse(row.lastActiveAt) : null) },
    ],
  });
  const idle = filterByCityAndName(inactive, dir.city, dir.query, (row) => row.city || '', (row) => row.name);
  const quiet = filterByCityAndName(roster.quiet, dir.city, dir.query, (row) => row.city || '', (row) => row.name);
  if (!roster.rows.length && !inactive.length && !roster.quiet.length) return <p className={styles.lead}>Пока нет данных</p>;
  return (
    <>
      <PartnerCityBar
        cities={dir.cities}
        withoutCity={dir.withoutCity}
        city={dir.city}
        onCity={dir.setCity}
        query={dir.query}
        onQuery={dir.setQuery}
        sort={dir.sort}
        sortColumns={TOOL_SORT}
        onSort={dir.pickSort}
      />
      {dir.rows.length ? (
        <div className={styles.dashTableScroll}>
          <table className={styles.dashTable}>
            <thead>
              <tr>
                {TOOL_SORT.map((column) => (
                  <SortableTh key={column.key} label={column.label} column={column.key} sort={dir.sort} onSort={dir.toggleSort} />
                ))}
              </tr>
            </thead>
            <tbody>
              {dir.rows.map((p) => (
                <tr key={p.orgId || p.companyName}>
                  <td data-label="Компания">{p.companyName}</td>
                  <td data-label="Город">{p.city || '—'}</td>
                  <td data-label="Входы">{p.logins}</td>
                  <td data-label="Пробл.">{p.problemomer}</td>
                  <td data-label="Кальк.">{p.calculator}</td>
                  <td data-label="PDF">{p.pdf}</td>
                  <td data-label="Шаринг">{p.shares}</td>
                  <td data-label="м²">{formatNum(p.areaM2)}</td>
                  <td data-label="Пан.">{formatNum(p.panels)}</td>
                  <td data-label="Активность">{formatWhen(p.lastActiveAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : partners.length ? (
        <p className={styles.lead}>Ничего не найдено</p>
      ) : null}
      {quiet.length ? (
        <>
          <h3 className={styles.dashSub}>Без активности в инструментах</h3>
          <ul className={styles.inactiveList}>
            {quiet.map((p) => (
              <li key={p.orgId}>
                {p.name}
                {p.city ? <span className={styles.hint}> · {p.city}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {idle.length ? (
        <>
          <h3 className={styles.dashSub}>Без активности за период</h3>
          <ul className={styles.inactiveList}>
            {idle.map((p) => (
              <li key={p.orgId}>
                {p.name}
                {p.city ? <span className={styles.hint}> · {p.city}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ru-RU');
  } catch {
    return iso;
  }
}

function formatDay(day: string): string {
  const parts = day.split('-');
  if (parts.length === 2) {
    const [y, m] = parts;
    return y && m ? `${m}.${y.slice(-2)}` : day;
  }
  const [, m, d] = parts;
  return m && d ? `${d}.${m}` : day;
}

function seriesByMonth(series: AnalyticsSeriesPoint[]): AnalyticsSeriesPoint[] {
  const map = new Map<string, AnalyticsSeriesPoint>();
  for (const point of series) {
    const key = point.day.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    const row = map.get(key) || { day: key, problemomer: 0, calculator: 0, pdf: 0, logins: 0 };
    row.problemomer += point.problemomer;
    row.calculator += point.calculator;
    row.pdf += point.pdf;
    row.logins += point.logins;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

function formatNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

function labelKey(
  key: string,
  kind: 'room' | 'house' | 'stage' | 'mode' | 'comfort' | 'raw',
): string {
  if (kind === 'room') {
    return ROOM_TYPE_LABELS[key as RoomType] || key;
  }
  if (kind === 'house') {
    return HOUSE_LABELS[key as HouseTypeOption] || key;
  }
  if (kind === 'stage') {
    return STAGE_LABELS[key as ObjectStageOption] || key;
  }
  if (kind === 'mode') {
    return calcModeLabel(key);
  }
  if (kind === 'comfort') {
    const parts = key.split('→');
    if (parts.length === 2) return comfortTransitionLabel(parts[0], parts[1]);
    return comfortTransitionLabel(key, null) || key;
  }
  return key === 'unknown' ? 'Не указано' : key;
}

function toolLabel(tool: string): string {
  if (tool === 'problemomer') return 'Проблемомер';
  if (tool === 'calculator') return 'Калькулятор';
  return tool;
}

function actionLabel(action: string): string {
  if (action === 'result') return 'расчёт';
  if (action === 'calc_done') return 'расчёт';
  if (action === 'pdf') return 'PDF';
  if (action === 'share') return 'шаринг';
  return action;
}

type SliceRow = { label: string; total: number };

function monthsFromSeries(series: AnalyticsSeriesPoint[]): SliceRow[] {
  const months = new Map<string, number>();
  for (const p of series) {
    const [y, m, d] = p.day.split('-');
    if (!y || !m || !d) continue;
    const key = `${y}-${m}`;
    months.set(key, (months.get(key) || 0) + p.problemomer + p.calculator + p.pdf + p.logins);
  }
  return [...months.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([key, total]) => ({ label: monthLabel(key), total }));
}

function MonthSlice({ rows }: { rows: SliceRow[] }) {

  const max = Math.max(1, ...rows.map((r) => r.total));
  const ref = useRef<HTMLUListElement>(null);
  useGrow(ref, `.${styles.sliceFill}`, 'x', rows.map((r) => r.total).join(','));
  if (!rows.length) return <p className={styles.lead}>Пока нет данных по месяцам</p>;
  return (
    <ul className={styles.sliceList} ref={ref}>
      {rows.map((r) => (
        <li key={r.label} className={styles.sliceRow}>
          <span>{r.label}</span>
          <span className={styles.sliceTrack}>
            <span className={styles.sliceFill} style={{ width: `${(r.total / max) * 100}%` }} />
          </span>
          <strong>{r.total}</strong>
        </li>
      ))}
    </ul>
  );
}

function SeriesChart({ series, title = 'Динамика по дням' }: { series: AnalyticsSeriesPoint[]; title?: string }) {
  const max = Math.max(
    1,
    ...series.map((p) => Math.max(p.problemomer, p.calculator, p.pdf, p.logins)),
  );
  const showEvery = series.length > 14 ? Math.ceil(series.length / 10) : 1;
  const ref = useRef<HTMLDivElement>(null);
  useGrow(ref, `.${styles.seriesBar}`, 'y', `${series.length}:${series[0]?.day ?? ''}:${max}`, { stagger: 0.01, duration: 0.6, max: 0.35 });

  return (
    <div className={styles.seriesWrap} ref={ref}>
      <div className={styles.seriesLegend}>
        <span className={styles.legPm}>Проблемомер</span>
        <span className={styles.legCalc}>Калькулятор</span>
        <span className={styles.legPdf}>PDF</span>
        <span className={styles.legLogin}>Входы</span>
      </div>
      <div className={styles.seriesChart} role="img" aria-label={title}>
        {series.map((p, i) => (
          <div key={p.day} className={styles.seriesDay}>
            <div className={styles.seriesBars}>
              <div
                className={`${styles.seriesBar} ${styles.barPm}`}
                style={{ height: `${(p.problemomer / max) * 100}%` }}
                title={`Проблемомер: ${p.problemomer}`}
              />
              <div
                className={`${styles.seriesBar} ${styles.barCalc}`}
                style={{ height: `${(p.calculator / max) * 100}%` }}
                title={`Калькулятор: ${p.calculator}`}
              />
              <div
                className={`${styles.seriesBar} ${styles.barPdf}`}
                style={{ height: `${(p.pdf / max) * 100}%` }}
                title={`PDF: ${p.pdf}`}
              />
              <div
                className={`${styles.seriesBar} ${styles.barLogin}`}
                style={{ height: `${(p.logins / max) * 100}%` }}
                title={`Входы: ${p.logins}`}
              />
            </div>
            {i % showEvery === 0 || i === series.length - 1 ? (
              <span className={styles.seriesTick}>{formatDay(p.day)}</span>
            ) : (
              <span className={styles.seriesTick} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}


function BreakdownList({
  title,
  items,
  kind,
}: {
  title: string;
  items: AnalyticsBreakdownItem[];
  kind: 'room' | 'house' | 'stage' | 'mode' | 'comfort' | 'raw';
}) {
  const ref = useRef<HTMLDivElement>(null);
  useGrow(ref, `.${styles.breakdownFill}`, 'x', items.map((item) => `${item.key}:${item.share}`).join(','), { stagger: 0.04, duration: 0.6, max: 0.3 });
  return (
    <div className={styles.breakdownBlock} ref={ref}>
      <h4 className={styles.funnelTitle}>{title}</h4>
      {!items.length ? (
        <p className={styles.lead}>Нет данных</p>
      ) : (
        <ul className={styles.breakdownList}>
          {items.slice(0, kind === 'comfort' ? 16 : 8).map((item) => (
            <li key={item.key}>
              <div className={styles.breakdownMeta}>
                <span>{labelKey(item.key, kind)}</span>
                <span>
                  <AnimatedNumber value={item.count} /> · {item.share}%
                </span>
              </div>
              <div className={styles.breakdownTrack}>
                <div
                  className={styles.breakdownFill}
                  style={{ width: `${Math.min(100, item.share)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type AnalyticsTab = 'overview' | 'rating' | 'portrait' | 'companies' | 'team' | 'training' | 'photos' | 'objects' | 'refusals';

/** Плавная смена заголовка раздела; без анимации при prefers-reduced-motion. */
function AnimatedDashTitle({ title }: { title: string }) {
  const reduce = usePrefersReducedMotion();
  return (
    <div className={styles.dashTitleWrap} data-analytics-title>
      <AnimatePresence mode="wait" initial={false}>
        <m.h2
          key={title}
          className={styles.dashTitle}
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? undefined : { opacity: 0, y: -6 }}
          transition={reduce ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          {title}
        </m.h2>
      </AnimatePresence>
    </div>
  );
}

/** Раздел аналитики: содержимое мягко проявляется при входе и смене периода. */
function DashSection({ children, motionKey }: { children: ReactNode; motionKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useStaggerIn(ref, ':scope > :not([data-motion-own])', motionKey, { y: 12, stagger: 0.07, duration: 0.45 });
  return (
    <div className={styles.dashSection} ref={ref}>
      {children}
    </div>
  );
}

const NO_ROWS: ReadonlyArray<object> = [];

export function AnalyticsDashboard({
  mode,
  onOpenRoom,
  onOpenLesson,
  initialSection = 'overview',
}: {
  mode: 'admin' | 'partner';
  onOpenRoom?: (roomId: string) => void;
  onOpenLesson?: (route: TrainerRoute) => void;
  /** С какого раздела открыть экран. Менеджер StP с доступом к сети начинает с рейтинга. */
  initialSection?: AnalyticsTab;
}) {
  const api = usePartner();
  const user = api.user!;
  const period = useSyncExternalStore(subscribeAnalyticsPeriod, getAnalyticsPeriod, getAnalyticsPeriod);
  const focusOrg = useSyncExternalStore(subscribeAnalyticsFocusOrg, getAnalyticsFocusOrg, getAnalyticsFocusOrg);
  const fromYmd = period.fromYmd;
  const toYmd = period.toYmd;
  const route = useAnalyticsRoute();
  const [section, setSection] = useState<AnalyticsTab>(initialSection);
  const panelPeriod = route.page === 'overview' ? null : route.period;
  const [panelData, setPanelData] = useState<{ period: DrillPeriod; dash: DashData } | null>(null);
  const [model, setModel] = useState<AnalyticsTileModel | null>(null);
  const [loading, setLoading] = useState(true);
  const focusStaffId = route.page === 'team-user' ? route.userId : null;
  const data = model?.dash ?? null;

  const partnersList = useMemo(
    () => (mode === 'admin' ? api.adminListPartners() : []),
    [mode, api, data],
  );

  useEffect(() => {
    if (mode !== 'admin' && (section === 'companies' || section === 'rating')) setSection('overview');
  }, [mode, section]);
  useEffect(() => {
    if (user.role !== 'sales' && section === 'refusals') setSection('overview');
  }, [user.role, section]);

  // Обучение видят владелец (свою компанию) и администратор (все компании); остальным вкладки нет.
  const canTraining = mode === 'admin' || normalizeRole(user.role) === 'owner';
  const onTrainingPage = route.page === 'training-user' || route.page === 'training-company';
  useEffect(() => {
    if (onTrainingPage) setSection('training');
  }, [onTrainingPage]);
  useEffect(() => {
    if (!canTraining && section === 'training') setSection('overview');
  }, [canTraining, section]);

  // «Фото отчёты» — только у админа сети; страница отчёта по комнате открывается отдельным адресом.
  const onPhotoPage = mode === 'admin' && (route.page === 'photos' || route.page === 'photo-case');
  useEffect(() => {
    if (onPhotoPage) setSection('photos');
  }, [onPhotoPage]);
  useEffect(() => {
    if (mode !== 'admin' && section === 'photos') setSection('overview');
  }, [mode, section]);
  useEffect(() => {
    if (mode !== 'admin' && section === 'objects') setSection('overview');
  }, [mode, section]);
  useEffect(() => {
    if (route.page === 'team' || route.page === 'team-user') setSection('team');
  }, [route.page]);
  // Менеджер StP с доступом к сети видит рейтинг и карточку партнёра. Фото, журнал и обучение сети ему не открыты.
  const stpNetwork = mode === 'admin' && user.role === 'stp_manager';
  const sectionTabs: Array<{ id: AnalyticsTab; label: string }> = user.role === 'sales'
    ? [
        { id: 'overview', label: 'Обзор' },
        { id: 'portrait', label: 'Мои комнаты' },
        { id: 'refusals', label: 'Отказы' },
      ]
    : [
        { id: 'overview', label: 'Обзор' },
        ...(mode === 'admin' ? [{ id: 'companies' as const, label: 'Компании' }] : []),
        { id: 'portrait', label: 'Комнаты' },
        ...(stpNetwork ? [] : [{ id: 'team' as const, label: mode === 'admin' ? 'Сотрудники сети' : 'Сотрудники' }]),
        ...(canTraining && !stpNetwork ? [{ id: 'training' as const, label: 'Обучение' }] : []),
        ...(mode === 'admin' && !stpNetwork ? [{ id: 'photos' as const, label: 'Фото отчёты' }] : []),
        ...(mode === 'admin' && !stpNetwork ? [{ id: 'objects' as const, label: 'Журнал' }] : []),
        ...(mode === 'admin' ? [{ id: 'rating' as const, label: 'Рейтинг' }] : []),
      ];
  function openSection(id: AnalyticsTab) {
    if (id === 'photos') {
      if (route.page !== 'photos') goAnalytics({ ...OVERVIEW_LOCATION, page: 'photos' }, 'push');
    } else if (id === 'team') {
      if (route.page !== 'team' && route.page !== 'team-user') {
        goAnalytics({ ...OVERVIEW_LOCATION, page: 'team' }, 'push');
      }
    } else if (id === 'overview') {
      if (route.page !== 'overview') goAnalytics(OVERVIEW_LOCATION, 'push');
    } else if (route.page === 'photos' || route.page === 'photo-case' || route.page === 'team' || route.page === 'team-user') {
      goAnalytics(OVERVIEW_LOCATION, 'replace');
    }
    setSection(id);
  }
  const sectionTabBar = (
    <Segmented
      label="Разделы аналитики"
      mode="tab"
      value={section}
      items={sectionTabs}
      onChange={(id) => openSection(id as AnalyticsTab)}
    />
  );
  const paneKey = `${section}|${fromYmd}|${toYmd}|${focusOrg}`;

  const staffKey = api.partnerListStaff().map((member) => member.id).join('|');
  const filtersKey = analyticsFiltersKey({
    mode,
    fromYmd: fromYmd || '',
    toYmd: toYmd || '',
    focusOrg: focusOrg || '',
    orgId: user.orgId || '',
    login: user.login,
  });
  const loadedOnceRef = useRef(false);
  const prevFiltersKeyRef = useRef(filtersKey);
  const rootRef = useRef<HTMLDivElement>(null);
  const minHeightRef = useRef(0);
  const [minHeightPx, setMinHeightPx] = useState(0);
  const prevSectionRef = useRef(section);
  const pageTitle = section === 'overview'
    ? user.role === 'sales'
      ? 'Моя аналитика'
      : mode === 'admin'
        ? 'Аналитика сети'
        : 'Аналитика компании'
    : section === 'refusals'
      ? 'Отказы'
      : section === 'portrait' && user.role === 'sales'
        ? 'Мои комнаты'
        : analyticsSectionTitle(section, mode);
  const showPeriodFilters = section !== 'photos' && section !== 'training';

  useEffect(() => {
    let cancelled = false;
    // Фоновый опрос объектов/проектов (~45 с) меняет api.objects/api.projects.
    // Скелет и анимация появления — только при первом открытии и смене периода/вкладки/фильтра.
    const hard = shouldFlashAnalyticsReload({
      loadedOnce: loadedOnceRef.current,
      prevFiltersKey: prevFiltersKeyRef.current,
      nextFiltersKey: filtersKey,
    });
    prevFiltersKeyRef.current = filtersKey;
    if (hard) setLoading(true);
    const { from, to } = rangeFromYmd(fromYmd, toYmd);
    const orgId = mode === 'partner' ? user.orgId : focusOrg || null;
    const objects = roomsForCabinet(api.objects as unknown as Array<Record<string, unknown>>, orgId);
    const projects = (api.projects || []) as unknown as Array<Record<string, unknown>>;
    const users = api.partnerListStaff();
    void loadSharedAnalyticsEvents(orgId).then(async (events) => {
      const localComposed = composeCabinetAnalytics({
        events,
        objects,
        projects,
        users,
        from,
        to,
        orgId,
        mode,
      });
      const shown = shownTileNumbers(localComposed);
      const local: AnalyticsTileModel = {
        events: events.slice(),
        objects: objects.slice(),
        projects: projects.slice(),
        users: users.slice(),
        kpi: shown,
        source: 'local',
        from,
        to,
        dash: { ...localComposed.dash, kpi: { ...localComposed.dash.kpi, panels: shown.panels, areaM2: shown.areaM2 } },
      };
      // Демо-база браузера (нет сервера, демо-режим, демо-вход) остаётся локальной; иначе верим серверу.
      const preferLocal = localDemoAllowed(orgId);
      const probe = await probeAnalyticsDashboard({ mode, orgId, partnerLogin: user.login });
      const next = applyDashboardProbe(local, probe, { preferLocal, orgId, mode });
      if (!cancelled) {
        setModel(next);
        loadedOnceRef.current = true;
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [filtersKey, mode, fromYmd, toYmd, focusOrg, user.orgId, user.login, api.objects, api.projects, staffKey]);

  // Резерв высоты: короткий раздел (журнал/фото) не схлопывает карточку и не дёргает скроллбар.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const apply = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > minHeightRef.current) {
        minHeightRef.current = h;
        setMinHeightPx(h);
      }
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [section, loading, data, pageTitle]);

  // Сохраняем позицию прокрутки окна при смене раздела аналитики.
  useLayoutEffect(() => {
    if (prevSectionRef.current === section) return;
    const y = typeof window !== 'undefined' ? window.scrollY : 0;
    prevSectionRef.current = section;
    if (typeof window !== 'undefined') window.scrollTo(0, y);
  }, [section]);

  useEffect(() => {
    if (!panelPeriod || !model) {
      setPanelData(null);
      return;
    }
    let cancelled = false;
    const bounds = presetRange(panelPeriod);
    const { from, to } = rangeFromYmd(bounds.fromYmd, bounds.toYmd);
    const orgId = mode === 'partner' ? user.orgId : focusOrg || null;
    try {
      const next = composeCabinetAnalytics({
        events: model.events,
        objects: model.objects,
        projects: model.projects,
        users: model.users,
        from,
        to,
        orgId,
        mode,
      }).dash;
      if (!cancelled) setPanelData({ period: panelPeriod, dash: next });
    } catch {
      if (!cancelled) setPanelData(null);
    }
    return () => {
      cancelled = true;
    };
  }, [panelPeriod, mode, user.orgId, focusOrg, model]);

  const inactivePartners = useMemo(() => {
    if (mode !== 'admin' || !model) return [];
    const orgs = partnersList
      .filter((row) => Boolean(row.user.orgId))
      .map((row) => ({
        id: row.user.orgId as string,
        name: row.org?.settings.companyName || row.user.displayName,
        city: row.org?.settings.city || '',
      }));
    const activity = companyActivity({
      orgs,
      rooms: model.objects,
      events: model.events,
      from: rangeFromYmd(fromYmd, toYmd).from,
      to: rangeFromYmd(fromYmd, toYmd).to,
    });
    return activity.inactive;
  }, [mode, model, partnersList, fromYmd, toYmd]);

  const summaryOrgs = useMemo(
    () =>
      partnersList
        .filter((p) => Boolean(p.user.orgId))
        .map((p) => ({
          id: p.user.orgId as string,
          name: p.org?.settings.companyName || p.user.displayName,
          city: p.org?.settings.city || '',
        })),
    [partnersList],
  );
  const summaryRange = useMemo(() => rangeFromYmd(fromYmd, toYmd), [fromYmd, toYmd]);
  const periodSummary = usePeriodSummary({
    mode,
    rooms: (model?.objects as ReadonlyArray<object> | undefined) ?? NO_ROWS,
    events: (model?.events as ReadonlyArray<object> | undefined) ?? NO_ROWS,
    users: (model?.users as ReadonlyArray<object> | undefined) ?? NO_ROWS,
    from: summaryRange.from,
    to: summaryRange.to,
    orgId: mode === 'partner' ? user.orgId || null : focusOrg || null,
    orgs: summaryOrgs,
    preferServer: model?.source === 'server',
  });

  if (onTrainingPage && canTraining) {
    return (
      <div className={`${styles.card} ${styles.dashCard}`}>
        {route.page === 'training-user' && route.userId ? <TrainingUserPage userId={route.userId} /> : null}
        {route.page === 'training-company' && route.orgId && mode === 'admin' ? (
          <TrainingCompanyPage orgId={route.orgId} />
        ) : null}
      </div>
    );
  }

  if (onPhotoPage && route.page === 'photo-case') {
    return <PhotoCases />;
  }

  // Фото отчёты в общем каркасе: early return прыгал по высоте и сбрасывал скролл.
  if (loading && !data && section !== 'photos') {
    return (
      <div
        className={`${styles.card} ${styles.dashCard}`}
        aria-busy="true"
        data-analytics-busy="1"
        ref={rootRef}
        style={minHeightPx ? { minHeight: minHeightPx } : undefined}
      >
        <AnimatedDashTitle title={pageTitle} />
        <Skeleton kind="rows" count={1} label="Загрузка фильтров аналитики"/>
        <div className={styles.kpiRow}>{Array.from({length:mode==='admin'?9:8},(_,i)=><Skeleton key={i} kind="cards" count={1} label="Загрузка показателя"/>)}</div>
        <div className={styles.funnelGrid}><Skeleton kind="chart" count={1}/><Skeleton kind="chart" count={1}/></div>
        <Skeleton kind="chart" count={1} label="Загрузка графика"/>
      </div>
    );
  }

  if (!data && section === 'photos') {
    return (
      <div
        className={`${styles.card} ${styles.dashCard}`}
        data-analytics-busy="0"
        data-analytics-root
        ref={rootRef}
        style={minHeightPx ? { minHeight: minHeightPx } : undefined}
      >
        <div className={styles.dashHead}>
          <div>
            <AnimatedDashTitle title={pageTitle} />
          </div>
        </div>
        {sectionTabBar}
        <div className={styles.dashPane} data-analytics-pane="photos">
          <PhotoCases embedded />
        </div>
      </div>
    );
  }

  const dash = data!;
  const refusals = (() => {
    const range = rangeFromYmd(fromYmd, toYmd);
    const stats = refusalStats((model?.objects || []) as never, range);
    const items: AnalyticsBreakdownItem[] = stats.byReason.map((row) => ({
      key: row.title,
      count: row.count,
      share: stats.total ? Math.round((row.count / stats.total) * 100) : 0,
    }));
    return { total: stats.total, items };
  })();
  const staffPeople = (() => {
    const mapMember = (member: { id: string; displayName?: string; login: string; role: string; orgId?: string | null }) => ({
      id: member.id,
      displayName: member.displayName || member.login,
      login: member.login,
      role: normalizeRole(member.role),
      orgId: member.orgId || null,
    });
    if (mode === 'admin') {
      const orgIds = focusOrg
        ? [focusOrg]
        : partnersList
            .map((row) => (row.org && 'id' in row.org ? String(row.org.id) : ''))
            .filter(Boolean);
      const seen = new Set<string>();
      const list: Array<{ id: string; displayName: string; login: string; role: ReturnType<typeof normalizeRole>; orgId: string | null }> = [];
      for (const orgId of orgIds) {
        for (const member of listStaffForOrg(orgId)) {
          if (seen.has(member.id)) continue;
          seen.add(member.id);
          list.push({ ...mapMember(member), orgId: member.orgId || orgId });
        }
      }
      return list;
    }
    const list = (api.partnerListStaff() || []).map(mapMember);
    // Владелец тоже в списке, если его нет среди staff.
    if (user.role === 'owner' && !list.some((p) => p.id === user.id)) {
      list.unshift({
        id: user.id,
        displayName: user.displayName,
        login: user.login,
        role: 'owner' as const,
        orgId: user.orgId || null,
      });
    }
    return list;
  })();
  const tilePanels = dash.kpi.panels;
  const tileArea = dash.kpi.areaM2;
  const prev: AnalyticsKpi | null = dash.kpiPrev;
  const periodRange = rangeFromYmd(fromYmd, toYmd);
  const prevWindow = previousRange(periodRange.from, periodRange.to);
  const isoToYmd = (iso: string) => {
    const date = new Date(iso);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  };
  const compareNote = prevWindow
    ? `сравниваем с ${formatPeriodLabel(isoToYmd(prevWindow.from), isoToYmd(prevWindow.to))}`
    : null;
  const sourceText = dash.source === 'api'
    ? 'Данные с сервера'
    : isDemoModeEnabled() || user.orgId === 'org_demo' || user.orgId === 'org_demo_spb' || focusOrg === 'org_demo' || focusOrg === 'org_demo_spb'
      ? 'Сохранённая история'
      : 'Только этот браузер, сервер недоступен';
  const ruNoun = (count: number, one: string, few: string, many: string) => {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
    return many;
  };
  const overviewSource = dash.source === 'api' ? 'Данные с сервера' : 'Сохранённая история';
  const staffTotal = analyticsStaffTotal({
    mode,
    partners: partnersList.map((row) => ({
      orgId: row.user.orgId ? String(row.user.orgId) : '',
      staff: Number(row.executorCount) || 0,
    })),
    focusOrg: focusOrg || null,
    localStaff: staffPeople.length,
    dashboardStaff: typeof dash.kpi.executors === 'number' ? dash.kpi.executors : null,
  });
  const staffNoun = ruNoun(staffTotal, 'сотрудник', 'сотрудника', 'сотрудников');
  const overviewLead = user.role === 'sales'
    ? 'Только ваши клиенты · средняя по компании пунктиром'
    : mode === 'admin'
      ? `${overviewSource} · ${summaryOrgs.length} ${ruNoun(summaryOrgs.length, 'компания', 'компании', 'компаний')} · ${staffTotal} ${staffNoun}`
      : `${overviewSource} · ${staffTotal} ${staffNoun}`;


  return (
    <div
      className={`${styles.card} ${styles.dashCard}`}
      data-analytics-busy={loading ? '1' : '0'}
      data-analytics-root
      data-analytics-section={section}
      aria-busy={loading || undefined}
      ref={rootRef}
      style={minHeightPx ? { minHeight: minHeightPx } : undefined}
    >
      <div className={styles.dashHead}>
        <div>
          <AnimatedDashTitle title={pageTitle} />
          {showPeriodFilters ? (
            <p className={styles.lead}>
              {section === 'overview' ? overviewLead : `${sourceText} · ${formatPeriodLabel(fromYmd, toYmd)}`}
            </p>
          ) : null}
        </div>
        {/* Единственный выбор периода: общий для всей аналитики (и админа, и партнёра). */}
        {showPeriodFilters ? (
          <div className={styles.dashFilters} role="group" aria-label="Период аналитики">
            <PeriodCalendar
              fromYmd={fromYmd}
              toYmd={toYmd}
              note={compareNote}
              onChange={(from, to) => setAnalyticsPeriod(from, to)}
              triggerClassName={styles.dashPeriodTrigger}
            />
          </div>
        ) : null}
      </div>

      {mode === 'admin' && showPeriodFilters && !partnersList.length && !isDemoModeEnabled() ? (
        <p className={styles.hint} role="status" data-testid="analytics-no-partners">
          Пока нет подключённых кабинетов партнёров. Цифры появятся, когда партнёры начнут работать в кабинете.
        </p>
      ) : null}

      {mode === 'admin' && showPeriodFilters && section !== 'rating' && (section !== 'overview' || focusOrg) && partnersList.length ? (
        <label className={styles.field}>
          Партнёр
          <select value={focusOrg} onChange={(e) => setAnalyticsFocusOrg(e.target.value)}>
            <option value="">Все</option>
            {partnersList.map((p) => (
              <option key={p.user.id} value={p.user.orgId || ''}>
                {p.org?.settings.companyName || p.user.displayName}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {(route.page === 'rating' || route.page === 'staff') && model ? (
        <StaffDrillDrawer
          metric={route.metric || 'staff'}
          mode={mode}
          orgId={mode === 'partner' ? user.orgId : focusOrg || null}
          from={rangeFromYmd(fromYmd, toYmd).from}
          to={rangeFromYmd(fromYmd, toYmd).to}
          onOpenRoom={onOpenRoom}
          model={model}
          tilePanels={tilePanels}
          tileArea={tileArea}
        >
          {(() => {
            const panelReady = Boolean(panelPeriod && panelData?.period === panelPeriod);
            const view = panelReady && panelData ? panelData.dash : dash;
            const monthlyAxis = panelReady && (panelPeriod === 'quarter' || panelPeriod === 'year');
            const chartTitle = monthlyAxis ? 'Динамика по месяцам' : 'Динамика по дням';
            const chartSeries = monthlyAxis ? seriesByMonth(view.series) : view.series;
            const bounds = panelPeriod ? presetRange(panelPeriod) : { fromYmd, toYmd };
            return (
              <>
                <h3 className={styles.dashSub}>Путь клиента</h3>
                {route.metric === 'area' ? (
                  <p className={styles.hint}>
                    Как на плитке: {tileArea} м², комнат{' '}
                    {tileAreaBreakdown(model.events, model.objects, {
                      from: rangeFromYmd(bounds.fromYmd, bounds.toYmd).from,
                      to: rangeFromYmd(bounds.fromYmd, bounds.toYmd).to,
                      orgId: mode === 'partner' ? user.orgId : focusOrg || null,
                    }).roomCount}
                    .
                  </p>
                ) : null}
                <JourneyFunnel
                  title="Общая воронка"
                  steps={computeClientJourney({
                    rooms: (model?.objects || []) as never,
                    events: (model?.events || []) as never,
                    users: (model?.users || []) as never,
                    from: rangeFromYmd(bounds.fromYmd, bounds.toYmd).from,
                    to: rangeFromYmd(bounds.fromYmd, bounds.toYmd).to,
                  }).steps}
                />
                <h3 className={styles.dashSub}>{chartTitle}</h3>
                {chartSeries.length ? (
                  <SeriesChart series={chartSeries} title={chartTitle} />
                ) : (
                  <p className={styles.lead}>Пока нет точек для графика</p>
                )}
                {spansMoreThanTwoMonths(bounds.fromYmd, bounds.toYmd, view.series) ? (
                  <>
                    <h3 className={styles.dashSub}>По месяцам</h3>
                    <MonthSlice rows={monthsFromSeries(view.series)} />
                  </>
                ) : null}
              </>
            );
          })()}
        </StaffDrillDrawer>
      ) : null}

      {route.page === 'overview' || route.page === 'team' || route.page === 'team-user' || route.page === 'photos' ? (
      <>
      {sectionTabBar}

      {section === 'overview' ? (
        <DashSection motionKey={paneKey}>
          <div data-overview-panes data-overview-pane="metrics">
            {loading ? (
              <div className={styles.kpiRow} aria-busy="true">
                {Array.from({ length: 4 }, (_, index) => (
                  <Skeleton key={index} kind="cards" count={1} label="Загрузка показателя" />
                ))}
              </div>
            ) : (
              <AnalyticsOverview
                variant={user.role === 'sales' ? 'mine' : mode === 'admin' ? 'network' : 'company'}
                rooms={(model?.objects || []) as never}
                events={(model?.events || []) as never}
                people={staffPeople}
                orgs={summaryOrgs}
                userId={user.id}
                from={periodRange.from}
                to={periodRange.to}
                onOpenRoom={onOpenRoom}
                onOpenPartner={(orgId) => {
                  setAnalyticsFocusOrg(orgId);
                  openSection('overview');
                }}
                onOpenLesson={onOpenLesson}
                onDrill={(metric) =>
                  goAnalytics({ page: 'rating', metric, role: null, userId: null, period: null }, 'push')
                }
                extra={
                  <>
                    <AdminTools
                      kpi={{ ...dash.kpi, areaM2: tileArea, panels: tilePanels }}
                      kpiPrev={prev}
                      rooms={(model?.objects || []) as never}
                      from={periodRange.from}
                      to={periodRange.to}
                      onDrill={(metric) =>
                        goAnalytics({ page: 'rating', metric, role: null, userId: null, period: null }, 'push')
                      }
                    />
                    {periodSummary && user.role !== 'sales' ? (
                      <PeriodSummaryBlock
                        view={periodSummary}
                        periodLabel={formatPeriodLabel(fromYmd, toYmd)}
                        mode={mode}
                        onOpenPartners={mode === 'admin' ? () => openSection('companies') : undefined}
                      />
                    ) : null}
                  </>
                }
              />
            )}
          </div>
        </DashSection>
      ) : null}

      {section === 'portrait' ? (
        <DashSection motionKey={paneKey}>
          <div className={styles.breakdownGrid}>
            <BreakdownList title="Тип комнаты" items={dash.breakdowns.roomType} kind="room" />
            <BreakdownList title="Тип дома" items={dash.breakdowns.houseType} kind="house" />
            <BreakdownList
              title="Стадия комнаты"
              items={dash.breakdowns.objectStage}
              kind="stage"
            />
            <BreakdownList
              title="Класс комфорта"
              items={mergeComfortTransitions(dash.breakdowns.classTransition).sort(
                (a, b) => comfortTransitionRank(a.key) - comfortTransitionRank(b.key) || b.count - a.count,
              )}
              kind="comfort"
            />
            <BreakdownList
              title="Режим калькулятора"
              items={dash.breakdowns.calcMode}
              kind="mode"
            />
            <div data-refusals>
              <BreakdownList
                title={`Отказы клиентов: ${refusals.total}`}
                items={refusals.items}
                kind="raw"
              />
            </div>
            <BreakdownList
              title="Город / регион"
              items={dash.breakdowns.city || []}
              kind="raw"
            />
          </div>
        </DashSection>
      ) : null}

      {section === 'refusals' ? (
        <DashSection motionKey={paneKey}>
          <BreakdownList title={`Отказы клиентов: ${refusals.total}`} items={refusals.items} kind="raw" />
        </DashSection>
      ) : null}

      {section === 'rating' && mode === 'admin' ? (
        <DashSection motionKey={paneKey}>
          <PartnerRating
            from={rangeFromYmd(fromYmd, toYmd).from}
            to={rangeFromYmd(fromYmd, toYmd).to}
            onOpenPartner={(orgId) => {
              setAnalyticsFocusOrg(orgId);
              openSection('overview');
            }}
          />
        </DashSection>
      ) : null}

      {section === 'companies' && mode === 'admin' ? (
        <DashSection motionKey={paneKey}>
          <h3 className={styles.dashSub}>Сравнение партнёров</h3>
          <p className={styles.hint}>
            {formatPeriodLabel(fromYmd, toYmd)} · стрелки — к прошлому периоду той же длины. «До КП» — доля комнат периода,
            дошедших до КП; «Сумма» — по завершённым комнатам.
          </p>
          <PartnerComparisonTable
            rows={periodSummary?.partners?.rows ?? []}
            onOpen={(orgId) => {
              setAnalyticsFocusOrg(orgId);
              openSection('overview');
            }}
          />
          <h3 className={styles.dashSub}>Работа с инструментами</h3>
          <PartnerToolsTable
            partners={dash.partners}
            inactive={inactivePartners}
            orgs={summaryOrgs}
          />
        </DashSection>
      ) : null}

      {section === 'team' ? (
        <DashSection motionKey={paneKey}>
          {focusStaffId ? (
            (() => {
              const person = staffPeople.find((row) => row.id === focusStaffId);
              if (!person) {
                return (
                  <p className={styles.lead}>
                    Сотрудник не найден.{' '}
                    <button
                      type="button"
                      className={styles.ghost}
                      onClick={() => goAnalytics({ ...OVERVIEW_LOCATION, page: 'team' }, 'replace')}
                    >
                      К списку
                    </button>
                  </p>
                );
              }
              return (
                <StaffPersonalAnalytics
                  person={person}
                  rooms={(model?.objects || []) as never}
                  events={(model?.events || []) as never}
                  projects={(model?.projects || []) as never}
                  users={staffPeople}
                  from={rangeFromYmd(fromYmd, toYmd).from}
                  to={rangeFromYmd(fromYmd, toYmd).to}
                  onBack={() => goAnalytics({ ...OVERVIEW_LOCATION, page: 'team' }, 'push')}
                  onBackToOverview={() => {
                    goAnalytics(OVERVIEW_LOCATION, 'push');
                    setSection('overview');
                  }}
                />
              );
            })()
          ) : (
            <>
              <div className={styles.staffNavRow}>
                <button
                  type="button"
                  className={styles.staffBackPrimary}
                  onClick={() => {
                    goAnalytics(OVERVIEW_LOCATION, 'push');
                    setSection('overview');
                  }}
                >
                  ← Общая аналитика
                </button>
              </div>
              <p className={styles.lead}>Нажмите имя — откроется личная аналитика и воронка роли.</p>
              <ul className={styles.staffNameList}>
                {staffPeople.map((person) => (
                  <li key={person.id}>
                    <button
                      type="button"
                      className={styles.staffNameBtn}
                      onClick={() =>
                        goAnalytics({ ...OVERVIEW_LOCATION, page: 'team-user', userId: person.id }, 'push')
                      }
                    >
                      <strong>{person.displayName || person.login}</strong>
                      <span className={styles.hint}>{ROLE_LABELS[person.role] || person.role}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {!staffPeople.length ? <p className={styles.lead}>Пока нет сотрудников</p> : null}
            </>
          )}
        </DashSection>
      ) : null}

      {section === 'training' && canTraining ? <TrainingTab mode={mode} /> : null}

      {section === 'photos' && mode === 'admin' ? (
        <div className={styles.dashPane} data-analytics-pane="photos">
            <DashSection motionKey={paneKey}>
            <PhotoCases embedded />
          </DashSection>
        </div>
      ) : null}

      {section === 'objects' ? (
        <div className={styles.dashPane} data-analytics-pane="objects">
        <DashSection motionKey={paneKey}>
          <JournalDownload
            mode={mode}
            fromYmd={fromYmd}
            toYmd={toYmd}
            orgId={mode === 'partner' ? user.orgId : focusOrg || null}
          />
          {loading ? (
            <Skeleton kind="rows" count={6} label="Загрузка журнала"/>
          ) : dash.recentObjects.length ? (
            <div className={styles.dashTableScroll}>
              <table className={styles.dashTable}>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Компания</th>
                    <th>Логин</th>
                    <th>Инструмент</th>
                    <th>Комната</th>
                    <th>м²</th>
                    <th>Класс</th>
                    <th>Пан.</th>
                  </tr>
                </thead>
                <tbody>
                  {dash.recentObjects.map((ev) => {
                    const o = ev.object;
                    const room =
                      o?.label ||
                      (typeof o?.roomTypeCustom === 'string' && o.roomTypeCustom.trim()
                        ? o.roomTypeCustom.trim()
                        : null) ||
                      (o?.roomType
                        ? ROOM_TYPE_LABELS[o.roomType as RoomType] || o.roomType
                        : '—');
                    const cls = comfortTransitionLabel(o?.classBefore, o?.classAfter) || '—';
                    return (
                      <tr key={ev.id}>
                        <td data-label="Дата">{formatWhen(ev.at)}</td>
                        <td data-label="Компания">{ev.companyName || '—'}</td>
                        <td data-label="Логин">{ev.login}</td>
                        <td data-label="Инструмент">
                          {toolLabel(ev.tool)} · {actionLabel(ev.action)}
                        </td>
                        <td data-label="Комната">{room}</td>
                        <td data-label="м²">{o?.areaM2 != null ? formatNum(Number(o.areaM2)) : '—'}</td>
                        <td data-label="Класс">{cls}</td>
                        <td data-label="Пан.">{o?.panels != null ? formatNum(Number(o.panels)) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={styles.lead}>Нет записей за выбранный фильтр</p>
          )}
        </DashSection>
        </div>
      ) : null}
      </>
      ) : null}
    </div>
  );
}
