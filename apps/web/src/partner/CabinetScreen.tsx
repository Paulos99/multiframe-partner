import { Skeleton } from './Skeleton';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  OFFICIAL_PANEL_PRICE_RUB,
  OFFICIAL_PRICE_PER_M2,
  PARTNER_NETWORK_NAME,
  ROLE_LABELS,
  type SessionUser,
  type UserRole,
} from '../../../../packages/shared/partner';
import { personName } from '../../../../packages/shared/personName.js';
import { Button } from '../ui/Button';
import { PasswordInput } from '../ui/PasswordInput';
import { AnalyticsDashboard } from './AnalyticsDashboard';
import { redirectLegacyCasesHash, useCabinetSection } from './analyticsRoute';
import { CityField } from './CityField';
import { citiesReady, isKnownCity, loadCities } from './cityCatalog';
import { trainerHash, trainerHashOpen, type TrainerRoute } from '../trainer/route';
import { HelpTrainingPanel } from './HelpTrainingPanel';
import { AnimatePresence, FadeRise, m, motionPresets } from './motionBits';
import { ObjectsPanel } from './ObjectsPanel';
import { CompanySection } from './CompanySection';
import { generatePassword, usePartner } from './PartnerContext';
import { useActivationLink } from './ActivationLinkButton';
import { PartnerCityBar } from './PartnerCityBar';
import { staffCountLabel } from './partnerCityList';
import { AccessDialog, DeleteForeverDialog, RowActionsMenu, type RowMenuItem } from './RowActionsMenu';
import { usePartnerDirectory } from './usePartnerDirectory';
import { canIssueLinks } from './activation';
import { FieldConnectionBanner, StageConflictDialog, SyncBanner, SyncStatus } from './SyncStatus';
import { TodayHome } from './TodayHome';
import { ToolsPanel } from './ToolsPanel';
import { StpAdminsAdmin } from './StpAdminsAdmin';
import { RegistrationRequests } from './RegistrationRequests';
import { pendingRegistrations, registrationOf } from './registration';
import { pendingStaffJoins } from './staffJoin';
import { StpManagersAdmin } from './StpManagersAdmin';
import { FeedbackAdminPanel } from './feedback/FeedbackAdminPanel';
import { apiFeedbackSummary, hasRemoteApi } from './apiClient';
import { loadToken } from './localStore';
import { StpToolsPanel } from './StpToolsPanel';
import { InstallAppButton } from '../app-shell/InstallAppButton';
import { CabinetChrome, type SideItem } from '../app-shell/CabinetChrome';
import {
  isCalendarHash,
  isLegacyStaffList,
  navigateCompany,
  navigateHash,
  navigateProject,
  parseCasesHash,
  parseCompanyHash,
  parseProjectHash,
  parseStaffHash,
} from './projectRoute';
import { consumeReturnToTools } from './toolsReturn';
import { CalendarPanel } from './calendar/CalendarPanel';
import { resetCalendar } from './calendar/calendarStore';
import { ReminderBell } from './calendar/ReminderBell';
import { SchedulePrompt } from './calendar/SchedulePrompt';
import { requestProjectDeskView } from './projectDesk';
import styles from './partner.module.css';
import addStyles from './AdminPartners.module.css';

function projectHashOpen(): boolean {
  return typeof window !== 'undefined' && parseProjectHash(window.location.hash).kind !== 'desk';
}

function leaveProjectHash() {
  if (typeof window === 'undefined' || !window.location.hash) return;
  const hash = window.location.hash;
  if (trainerHashOpen(hash)) {
    navigateHash('', 'replace');
    return;
  }
  if (isCalendarHash(hash)) {
    navigateHash('', 'replace');
    return;
  }
  if (
    parseProjectHash(hash).kind === 'desk' &&
    parseStaffHash(hash).kind === 'list' &&
    parseCompanyHash(hash) === null &&
    parseCasesHash(hash) === null &&
    !isLegacyStaffList(hash)
  ) {
    return;
  }
  navigateHash('', 'replace');
}


/** Открыть занятие тренажёра: хеш + вкладка «Обучение». */
function openTrainerLesson(setHelp: () => void, route: TrainerRoute) {
  navigateHash(trainerHash(route));
  setHelp();
}

/** Адреса раздела «Компания»: вкладки, карточка сотрудника и старый «#staff». */
function companyHashOpen(hash: string): boolean {
  return parseCompanyHash(hash) !== null || parseStaffHash(hash).kind === 'person' || isLegacyStaffList(hash);
}

function useFollowCompanyHash(openCompany: () => void) {
  useEffect(() => {
    const sync = () => {
      if (companyHashOpen(window.location.hash)) openCompany();
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [openCompany]);
}

function useFollowProjectHash(openProjects: () => void) {
  useEffect(() => {
    const sync = () => {
      if (parseProjectHash(window.location.hash).kind !== 'desk') openProjects();
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [openProjects]);
}

/** Старый #calendar ведёт во вкладку «Проекты» в виде «Календарь». */
function useFollowCalendarHash(showProjects: () => void) {
  useEffect(() => {
    const sync = () => {
      if (isCalendarHash(window.location.hash)) {
        requestProjectDeskView('calendar');
        showProjects();
      }
    };
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [showProjects]);
}

function roleHeading(role: UserRole, user: SessionUser): string {
  const company = user.org?.companyName?.trim();
  return company ? `${ROLE_LABELS[role]} · ${company}` : user.displayName || ROLE_LABELS[role];
}

type Route = 'cabinet' | 'problemomer' | 'calculator';

function SyncBadge() {
  return <SyncStatus compact />;
}

function InstallHint() {
  return (
    <details className={styles.docBlock}>
      <summary>Офлайн на планшете и телефоне</summary>
      <p className={styles.lead}>
        Установите кабинет на устройство: в Chrome — «Установить приложение», на iPhone —
        «Поделиться → На экран Домой». После первого открытия прайс и комнаты доступны без сети;
        отправка на сервер встаёт в очередь.
      </p>
    </details>
  );
}

function TabPanel({ children }: { children: ReactNode }) {
  return <FadeRise className={styles.tabPanel}>{children}</FadeRise>;
}

function FrameBody({ children }: { children: ReactNode }) {
  return (
    <div className={`${styles.shellWide} ${styles.framed}`}>
      <FieldConnectionBanner />
      <SyncBanner />
      <StageConflictDialog />
      {children}
    </div>
  );
}

function profileOf(user: SessionUser, onLogout: () => void) {
  return {
    name: personName(user.displayName),
    role: ROLE_LABELS[user.role],
    company: user.org?.companyName,
    onLogout: () => {
      resetCalendar();
      onLogout();
    },
  };
}

type CalendarTarget = { projectId: string | null; objectId?: string | null };

/** Выезд или напоминание ведёт в комнату, если она видна, иначе на страницу проекта. */
function useOpenCalendarTarget(showProjects: () => void) {
  const api = usePartner();
  return (target: CalendarTarget) => {
    const room = target.objectId ? api.objects.find((item) => item.id === target.objectId) : undefined;
    const projectId = room?.projectId || target.projectId;
    if (!projectId) return;
    if (room) navigateProject({ kind: 'room', projectId, roomId: room.id });
    else navigateProject({ kind: 'project', projectId, tab: 'overview' });
    showProjects();
  };
}

type PartnerListRow = ReturnType<ReturnType<typeof usePartner>['adminListPartners']>[number];

const CABINET_SORT = [
  { key: 'city', label: 'Город' },
  { key: 'name', label: 'Название' },
] as const;

function PartnerCabinetList({
  partners,
  catalogReady,
  onNotice,
  onError,
}: {
  partners: PartnerListRow[];
  catalogReady: boolean;
  onNotice: (text: string | null) => void;
  onError: (text: string | null) => void;
}) {
  const dir = usePartnerDirectory(partners, {
    name: (row) => `${row.org?.settings.companyName || row.user.displayName} ${row.user.login}`,
    city: (row) => row.org?.settings.city || '',
    columns: [
      { key: 'name', kind: 'text', value: (row) => row.org?.settings.companyName || row.user.displayName },
      { key: 'city', kind: 'city', value: (row) => row.org?.settings.city || '' },
    ],
  });
  if (!partners.length) return <p className={styles.lead}>Пока нет кабинетов</p>;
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
        sortColumns={CABINET_SORT}
        onSort={dir.pickSort}
        sortPlacement="always"
      />
      {dir.rows.length ? (
        <div className={styles.table}>
          {dir.rows.map((partner) => (
            <PartnerCabinetRow
              key={partner.user.id}
              partner={partner}
              catalogReady={catalogReady}
              onNotice={onNotice}
              onError={onError}
            />
          ))}
        </div>
      ) : (
        <p className={styles.lead}>Ничего не найдено</p>
      )}
    </>
  );
}

function PartnerCabinetRow({
  partner,
  catalogReady,
  onNotice,
  onError,
}: {
  partner: PartnerListRow;
  catalogReady: boolean;
  onNotice: (text: string | null) => void;
  onError: (text: string | null) => void;
}) {
  const api = usePartner();
  const cityName = partner.org?.settings.city?.trim() || '';
  const company = partner.org?.settings.companyName || partner.user.displayName;
  const cityBad = catalogReady && Boolean(cityName) && !isKnownCity(cityName);
  const link = useActivationLink(partner.user.id, company);
  const [editing, setEditing] = useState(false);
  const [editCity, setEditCity] = useState(cityName);
  const [savingCity, setSavingCity] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const loginDisabled = Boolean((partner.org as { loginDisabled?: boolean } | undefined)?.loginDisabled);

  async function saveCity() {
    setSavingCity(true);
    onError(null);
    try {
      const saved = await api.adminUpdatePartnerCity(partner.user.id, editCity);
      onNotice(`Город обновлён: ${saved || 'не указан'}`);
      setEditing(false);
    } catch (ex) {
      onError(ex instanceof Error ? ex.message : 'Ошибка');
    } finally {
      setSavingCity(false);
    }
  }

  async function resetPassword() {
    try {
      const next = await api.adminResetPassword(partner.user.id, generatePassword());
      onError(null);
      onNotice(`Новый пароль для ${partner.user.login}: ${next}`);
    } catch (ex) {
      onNotice(null);
      onError(ex instanceof Error ? ex.message : 'Ошибка');
    }
  }

  async function setAccess(nextDisabled: boolean) {
    try {
      await api.adminSetPartnerLoginDisabled(partner.user.id, nextDisabled);
      onError(null);
      onNotice(nextDisabled ? `Вход «${company}» отключён. Данные на месте.` : `Вход «${company}» снова открыт.`);
      setAccessOpen(false);
      setConfirmDelete(false);
    } catch (ex) {
      onNotice(null);
      onError(ex instanceof Error ? ex.message : 'Ошибка');
      setAccessOpen(false);
    }
  }

  async function remove() {
    try {
      await api.adminDeletePartner(partner.user.id);
      setConfirmDelete(false);
    } catch (ex) {
      onError(ex instanceof Error ? ex.message : 'Ошибка');
      setConfirmDelete(false);
    }
  }

  const items: Array<RowMenuItem | 'separator'> = [
    {
      id: 'city',
      label: 'Изменить город',
      onSelect: () => {
        onError(null);
        setEditCity(cityName);
        setEditing(true);
      },
    },
  ];
  if (link.enabled) {
    items.push({
      id: 'link',
      label: link.busy ? 'Создаём…' : 'Ссылка для входа',
      disabled: link.busy,
      onSelect: () => void link.issue(),
    });
  }
  items.push(
    {
      id: 'password',
      label: 'Новый пароль',
      disabled: loginDisabled,
      reason: loginDisabled ? 'Сначала включите вход' : undefined,
      onSelect: () => void resetPassword(),
    },
    'separator',
    {
      id: 'disable',
      label: loginDisabled ? 'Включить вход' : 'Отключить вход',
      hint: loginDisabled ? undefined : 'данные сохранятся, можно вернуть',
      onSelect: () => setAccessOpen(true),
    },
    { id: 'delete', label: 'Удалить', danger: true, onSelect: () => setConfirmDelete(true) },
  );

  return (
    <div className={`${styles.tableRow} ${cityBad ? styles.tableRowWarn : ''}`}>
      <div>
        <strong>{company}</strong>
        <div className={styles.hint}>
          {partner.user.login}
          {cityName ? (
            <>
              {' · '}
              <span className={cityBad ? styles.cityBadText : undefined}>{cityName}</span>
            </>
          ) : (
            ' · город не указан'
          )}
          {cityBad ? <span className={styles.cityBadge}>не из справочника</span> : null}
          {'pendingActivation' in partner.user && partner.user.pendingActivation ? ' · ждёт активации' : ''}
          {registrationOf(partner)?.status === 'pending' ? <span className={styles.statusBadge}>заявка на проверке</span> : null}
          {registrationOf(partner)?.status === 'rejected' ? (
            <span className={`${styles.statusBadge} ${styles.statusBadgeRejected}`}>отклонён</span>
          ) : null}
          {loginDisabled ? ' · вход отключён' : ''}
          {' · '}
          {staffCountLabel(partner.executorCount)}
          {partner.lastLogin ? ` · вход ${new Date(partner.lastLogin).toLocaleDateString('ru-RU')}` : ''}
        </div>
      </div>
      <div className={styles.rowActions}>
        <RowActionsMenu items={items} />
      </div>
      {link.dialog}
      {editing ? (
        <div className={styles.cityEdit}>
          <label className={styles.field}>
            Город
            <CityField value={editCity} onChange={setEditCity} />
          </label>
          <div className={styles.rowActions}>
            <button type="button" className={styles.primary} disabled={savingCity} onClick={() => void saveCity()}>
              {savingCity ? 'Сохраняем…' : 'Сохранить город'}
            </button>
            <button type="button" className={styles.ghost} onClick={() => setEditing(false)}>
              Отмена
            </button>
          </div>
        </div>
      ) : null}
      {accessOpen ? (
        <AccessDialog
          enable={loginDisabled}
          lead={
            loginDisabled
              ? `Сотрудники «${company}» снова смогут войти.`
              : `Сотрудники «${company}» не смогут войти. Данные сохранятся, доступ можно вернуть.`
          }
          onConfirm={() => void setAccess(!loginDisabled)}
          onClose={() => setAccessOpen(false)}
        />
      ) : null}
      {confirmDelete ? (
        <DeleteForeverDialog
          lead={
            partner.executorCount
              ? `«${company}» (${partner.user.login}) и ${staffCountLabel(partner.executorCount)} будут удалены навсегда. Восстановить нельзя.`
              : `«${company}» (${partner.user.login}) будет удалена навсегда. Сотрудников нет. Восстановить нельзя.`
          }
          offerDisable={!loginDisabled}
          onDisable={() => void setAccess(true)}
          onDelete={() => void remove()}
          onClose={() => setConfirmDelete(false)}
        />
      ) : null}
    </div>
  );
}

type AdminTab = 'today' | 'partners' | 'calendar' | 'tools' | 'analytics' | 'help' | 'feedback';

function AdminCabinet({ onNavigate }: { onNavigate: (r: Route) => void }) {
  const api = usePartner();
  const partners = useMemo(() => api.adminListPartners(), [api]);
  const requestCount = pendingRegistrations(partners).length;
  const openRequests = () => {
    leaveProjectHash();
    setTab('partners');
    window.setTimeout(() => document.getElementById('registrations')?.scrollIntoView({ block: 'start' }), 60);
  };
  // Вкладки «Отчёты» больше нет: старые ссылки #cases ведут в «Аналитика → Фото отчёты».
  useState(() => redirectLegacyCasesHash());
  const [tab, setTab] = useCabinetSection<AdminTab>('analytics', () => {
    if (consumeReturnToTools()) return 'tools';
    if (trainerHashOpen()) return 'help';
    if (parseCasesHash(window.location.hash)) return 'analytics';
    return 'today';
  });
  useEffect(() => {
    // Вкладку «Аналитика» откроет само событие маршрута аналитики.
    const sync = () => {
      redirectLegacyCasesHash();
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [city, setCity] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [catalogReady, setCatalogReady] = useState(citiesReady());

  useEffect(() => {
    let live = true;
    void loadCities().then(() => {
      if (live) setCatalogReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const res = await api.adminCreatePartner({ login, password, companyName, city });
      setNotice(
        res.password
          ? `Создан партнёр ${res.login} · пароль: ${res.password}`
          : `Создан партнёр ${res.login}. Пароля пока нет: откройте «⋯» в строке и выберите «Ссылка для входа».`,
      );
      setLogin('');
      setPassword('');
      setCompanyName('');
      setCity('');
      setAddOpen(false);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    } finally {
      setSaving(false);
    }
  }

  // Значок новых обращений: число берём с сервера, раздел обновляет его после ответа.
  const [feedbackNew, setFeedbackNew] = useState(0);
  useEffect(() => {
    if (!hasRemoteApi() || !loadToken()) return;
    const ctrl = new AbortController();
    void apiFeedbackSummary(ctrl.signal)
      .then((d) => setFeedbackNew(d.newCount))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  const adminNav: SideItem[] = [
    { id: 'today', label: 'Сегодня', active: tab === 'today', onSelect: () => { leaveProjectHash(); setTab('today'); } },
    { id: 'partners', label: requestCount > 0 ? `Кабинеты · ${requestCount}` : 'Кабинеты', active: tab === 'partners', onSelect: () => { leaveProjectHash(); setTab('partners'); } },
    { id: 'calendar', label: 'Календарь', active: tab === 'calendar', onSelect: () => { leaveProjectHash(); setTab('calendar'); } },
    { id: 'tools', label: 'Инструменты', active: tab === 'tools', onSelect: () => { leaveProjectHash(); setTab('tools'); } },
    { id: 'analytics', label: 'Аналитика', active: tab === 'analytics', onSelect: () => { leaveProjectHash(); setTab('analytics'); } },
    { id: 'help', label: 'Обучение', active: tab === 'help', onSelect: () => { leaveProjectHash(); setTab('help'); } },
    {
      id: 'feedback',
      label: feedbackNew > 0 ? `Обратная связь · ${feedbackNew}` : 'Обратная связь',
      active: tab === 'feedback',
      onSelect: () => { leaveProjectHash(); setTab('feedback'); },
    },
  ];

  return (
    <CabinetChrome
      title={PARTNER_NETWORK_NAME}
      lead="Сеть партнёров"
      items={adminNav}
      extra={
        <>
          <SyncBadge />
          <ReminderBell onOpen={() => { leaveProjectHash(); setTab('calendar'); }} />
          <InstallAppButton />
        </>
      }
      profile={profileOf(api.user!, api.logout)}
    >
      <FrameBody>
      {tab === 'today' ? (
        <TabPanel>
          <TodayHome
            onAddPartner={() => {
              setTab('partners');
              setAddOpen(true);
            }}
            onProjects={() => setTab('partners')}
            onProblemomer={() => onNavigate('problemomer')}
            onCalculator={() => onNavigate('calculator')}
            onTraining={() => setTab('help')}
            onOpenLesson={(route) => openTrainerLesson(() => setTab('help'), route)}
            onOpenRequests={openRequests}
          />
        </TabPanel>
      ) : null}
      {tab === 'partners' ? (
        <TabPanel>
          <RegistrationRequests />
          <div className={`${styles.card} ${styles.panelCard}`}>
            <div className={addStyles.sectionHead}>
              <h2>Кабинеты сети</h2>
              <Button
                variant={addOpen ? 'secondary' : 'primary'}
                aria-expanded={addOpen}
                aria-controls="admin-add-partner"
                onClick={() => {
                  setErr(null);
                  setAddOpen((v) => !v);
                }}
              >
                {addOpen ? 'Свернуть' : 'Добавить'}
              </Button>
            </div>
            <AnimatePresence initial={false}>
              {addOpen ? (
                <m.div
                  key="add-partner"
                  id="admin-add-partner"
                  className={addStyles.addPartnerWrap}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={motionPresets.transition}
                >
                  <form className={addStyles.addPartnerForm} onSubmit={(e) => void onCreate(e)}>
                    <h3>Новый партнёр</h3>
                    <div className={styles.grid2}>
                      <label className={styles.field}>
                        Логин владельца
                        <input value={login} onChange={(e) => setLogin(e.target.value)} required />
                      </label>
                      <label className={styles.field}>
                        Пароль
                        <PasswordInput
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required={!canIssueLinks()}
                          autoComplete="new-password"
                        />
                      </label>
                      <label className={styles.field}>
                        Компания
                        <input
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          required
                        />
                      </label>
                      <label className={styles.field}>
                        Город
                        <CityField value={city} onChange={setCity} />
                      </label>
                    </div>
                    {canIssueLinks() ? (
                      <p className={styles.hint}>
                        Пароль можно не задавать: в строке откройте «⋯» и выберите «Ссылка для входа», владелец придумает пароль сам.
                      </p>
                    ) : null}
                    {err ? (
                      <p className={styles.error} role="alert">
                        {err}
                      </p>
                    ) : null}
                    <Button type="submit" loading={saving} disabled={saving}>
                      {saving ? 'Создаём…' : 'Создать'}
                    </Button>
                  </form>
                </m.div>
              ) : null}
            </AnimatePresence>
            {api.partnersLoading && !partners.length ? <Skeleton count={3} label="Загрузка кабинетов"/> : null}
            {notice ? (
              <p className={styles.flash} role="status">
                {notice}
              </p>
            ) : null}
            {err && !addOpen ? (
              <p className={styles.error} role="alert">
                {err}
              </p>
            ) : null}
            <PartnerCabinetList
              partners={partners}
              catalogReady={catalogReady}
              onNotice={setNotice}
              onError={setErr}
            />
          </div>
          <StpAdminsAdmin />
          <StpManagersAdmin />
          <InstallHint />
        </TabPanel>
      ) : null}

      {tab === 'analytics' ? (
        <TabPanel>
          <AnalyticsDashboard mode="admin" />
        </TabPanel>
      ) : null}

      {tab === 'tools' ? (
        <TabPanel>
          <ToolsPanel
            onProblemomer={() => onNavigate('problemomer')}
            onCalculator={() => onNavigate('calculator')}
          />
        </TabPanel>
      ) : null}

      {tab === 'calendar' ? (
        <TabPanel>
          <CalendarPanel />
        </TabPanel>
      ) : null}
      {tab === 'help' ? (
        <TabPanel>
          <HelpTrainingPanel role="admin" />
        </TabPanel>
      ) : null}

      {tab === 'feedback' ? (
        <TabPanel>
          <FeedbackAdminPanel onNewCount={setFeedbackNew} />
        </TabPanel>
      ) : null}
      </FrameBody>
    </CabinetChrome>
  );
}

type OwnerTab = 'today' | 'projects' | 'tools' | 'company' | 'analytics' | 'help';

function OwnerCabinet({
  onNavigate,
  onOpenCalc,
}: {
  onNavigate: (r: Route) => void;
  onOpenCalc: () => void;
}) {
  const api = usePartner();
  const user = api.user!;
  const [tab, setTab] = useCabinetSection<OwnerTab>('analytics', () => {
    if (consumeReturnToTools()) return 'tools';
    if (typeof window !== 'undefined' && companyHashOpen(window.location.hash)) return 'company';
    if (trainerHashOpen()) return 'help';
    if (typeof window !== 'undefined' && isCalendarHash(window.location.hash)) {
      requestProjectDeskView('calendar');
      return 'projects';
    }
    return api.openedObjectId || projectHashOpen() ? 'projects' : 'today';
  });
  const showProjects = useMemo(() => () => setTab('projects'), []);
  const showCompany = useMemo(() => () => setTab('company'), []);
  useFollowProjectHash(showProjects);
  useFollowCalendarHash(showProjects);
  useFollowCompanyHash(showCompany);
  const openTarget = useOpenCalendarTarget(showProjects);
  const [createToken, setCreateToken] = useState(0);
  const [companyName, setCompanyName] = useState(user.org?.companyName || '');
  const [city, setCity] = useState(user.org?.city || '');
  const [panelPriceRub, setPanelPriceRub] = useState(
    String(user.org?.panelPriceRub ?? OFFICIAL_PANEL_PRICE_RUB),
  );
  const [pricePerM2, setPricePerM2] = useState(
    String(user.org?.pricePerM2 ?? OFFICIAL_PRICE_PER_M2),
  );
  const [installPricePerM2, setInstallPricePerM2] = useState(
    user.org?.installPricePerM2 != null ? String(user.org.installPricePerM2) : '',
  );
  const [dowelsPerPanel, setDowelsPerPanel] = useState(String(user.org?.dowelsPerPanel || 2));
  const [dowelPriceRub, setDowelPriceRub] = useState(
    user.org?.dowelPriceRub != null ? String(user.org.dowelPriceRub) : '',
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [savingOrg, setSavingOrg] = useState(false);
  const [companyEdit, setCompanyEdit] = useState(false);
  async function onSave(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    setSavingOrg(true);
    try {
      await api.saveOrg({
        companyName: companyName.trim(),
        city: city.trim(),
        panelPriceRub: Math.max(0, Number(panelPriceRub) || OFFICIAL_PANEL_PRICE_RUB),
        pricePerM2: Math.max(0, Number(pricePerM2) || OFFICIAL_PRICE_PER_M2),
        installPricePerM2: installPricePerM2 === '' ? null : Number(installPricePerM2),
        dowelsPerPanel: Math.max(1, Number(dowelsPerPanel) || 2),
        dowelPriceRub: dowelPriceRub === '' ? null : Number(dowelPriceRub),
      });
      setMsg(api.remote ? 'Сохранено в облаке' : 'Сохранено в этом браузере');
      setCompanyEdit(false);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    } finally {
      setSavingOrg(false);
    }
  }

  const staffJoinCount = pendingStaffJoins(api.listStaffJoins()).length;
  const companyLabel = staffJoinCount > 0 ? `Компания · ${staffJoinCount}` : 'Компания';
  const openStaffJoins = () => {
    navigateCompany('staff');
    setTab('company');
  };
  const ownerNav: SideItem[] = [
    { id: 'today', label: 'Сегодня', active: tab === 'today', onSelect: () => { leaveProjectHash(); setTab('today'); } },
    { id: 'projects', label: 'Проекты', active: tab === 'projects', onSelect: () => { navigateProject({ kind: 'desk' }, 'replace'); setTab('projects'); } },
    { id: 'tools', label: 'Инструменты', active: tab === 'tools', onSelect: () => { leaveProjectHash(); setTab('tools'); } },
    { id: 'company', label: companyLabel, active: tab === 'company', onSelect: () => { navigateCompany('about', 'replace'); setTab('company'); } },
    { id: 'analytics', label: 'Аналитика', active: tab === 'analytics', onSelect: () => { leaveProjectHash(); setTab('analytics'); } },
    { id: 'help', label: 'Обучение', active: tab === 'help', onSelect: () => { leaveProjectHash(); setTab('help'); } },
  ];

  const aboutPanel = (
    <>
          {!companyEdit ? (
            <section className={`${styles.card} ${styles.panelCard}`}>
              <h2>Компания</h2>
              <p className={styles.lead}>{companyName.trim() || 'Без названия'}</p>
              <p className={styles.hint}>{city.trim() || 'Город не указан'} · РРЦ панели {panelPriceRub || '—'} ₽</p>
              {msg ? (
                <p className={styles.flash} role="status">
                  {msg}
                </p>
              ) : null}
              <button type="button" className={styles.primary} onClick={() => setCompanyEdit(true)}>
                Изменить
              </button>
            </section>
          ) : (
          <form className={`${styles.card} ${styles.panelCard}`} onSubmit={(e) => void onSave(e)}>
            <h2>Параметры компании</h2>
            <label className={styles.field}>
              Название компании (в PDF и КП)
              <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            </label>
            <label className={styles.field}>
              Город в сети STP MultiFrame партнёра
              <CityField value={city} onChange={setCity} />
            </label>
            <div className={styles.grid2}>
              <label className={styles.field}>
                РРЦ панели, ₽
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={panelPriceRub}
                  onChange={(e) => setPanelPriceRub(e.target.value)}
                />
                <span className={styles.hint}>Официальная РРЦ {OFFICIAL_PANEL_PRICE_RUB} ₽</span>
              </label>
              <label className={styles.field}>
                РРЦ за м², ₽
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={pricePerM2}
                  onChange={(e) => setPricePerM2(e.target.value)}
                />
                <span className={styles.hint}>Официальная РРЦ {OFFICIAL_PRICE_PER_M2} ₽/м²</span>
              </label>
              <label className={styles.field}>
                Монтаж, ₽/м²
                <input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="пусто = не показывать"
                  value={installPricePerM2}
                  onChange={(e) => setInstallPricePerM2(e.target.value)}
                />
              </label>
              <label className={styles.field}>
                Дюбелей на панель
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={dowelsPerPanel}
                  onChange={(e) => setDowelsPerPanel(e.target.value)}
                />
                <span className={styles.hint}>Запас 15% уже заложен</span>
              </label>
              <label className={styles.field}>
                Цена дюбеля, ₽
                <input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="пусто = только количество"
                  value={dowelPriceRub}
                  onChange={(e) => setDowelPriceRub(e.target.value)}
                />
              </label>
            </div>
            {msg ? (
              <p className={styles.flash} role="status">
                {msg}
              </p>
            ) : null}
            {err && tab === 'company' ? (
              <p className={styles.error} role="alert">
                {err}
              </p>
            ) : null}
            <div className={styles.navRow}>
              <Button type="submit" loading={savingOrg} disabled={savingOrg}>
                {savingOrg ? 'Сохраняем…' : 'Сохранить'}
              </Button>
              <button type="button" className={styles.ghost} onClick={() => setCompanyEdit(false)}>
                Закрыть
              </button>
            </div>
          </form>
          )}
    </>
  );

  return (
    <CabinetChrome
      title={roleHeading('owner', user)}
      lead={user.org?.city ? `Компания · ${user.org.city}` : 'Компания'}
      items={ownerNav}
      extra={
        <>
          <SyncBadge />
          <ReminderBell onOpen={openTarget} />
          <SchedulePrompt />
          <InstallAppButton />
        </>
      }
      profile={profileOf(user, api.logout)}
    >
      <FrameBody>
      {user.registration?.status === 'pending' ? (
        <p className={styles.registrationNote} role="note" data-testid="registration-pending">
          <strong>Регистрация на проверке у StP.</strong>
          <span>Кабинет уже работает, подтверждение придёт без вашего участия.</span>
        </p>
      ) : null}
      {tab === 'today' ? (
        <TabPanel>
          <TodayHome
            onOpenRoom={(id) => {
              const room = api.objects.find((item) => item.id === id);
              if (room?.projectId) navigateProject({ kind: 'room', projectId: room.projectId, roomId: id });
              else api.openObject(id);
              setTab('projects');
            }}
            onProjects={() => {
              navigateProject({ kind: 'desk' }, 'replace');
              setTab('projects');
            }}
            onCreateProject={() => {
              setCreateToken((n) => n + 1);
              navigateProject({ kind: 'desk' }, 'replace');
              setTab('projects');
            }}
            onProblemomer={() => onNavigate('problemomer')}
            onCalculator={onOpenCalc}
            onTraining={() => setTab('help')}
            onOpenLesson={(route) => openTrainerLesson(() => setTab('help'), route)}
            onOpenStaffJoins={openStaffJoins}
          />
        </TabPanel>
      ) : null}
      {tab === 'projects' ? (
        <TabPanel>
          <ObjectsPanel openCreateToken={createToken} onCreate={() => onNavigate('problemomer')} />
        </TabPanel>
      ) : null}

      {tab === 'company' ? (
        <TabPanel>
          <CompanySection about={aboutPanel} />
        </TabPanel>
      ) : null}

      {tab === 'analytics' ? (
        <TabPanel>
          <AnalyticsDashboard
            mode="partner"
            onOpenLesson={(route) => openTrainerLesson(() => setTab('help'), route)}
            onOpenRoom={(id) => {
              const room = api.objects.find((item) => item.id === id);
              if (room?.projectId) navigateProject({ kind: 'room', projectId: room.projectId, roomId: id });
              else api.openObject(id);
              setTab('projects');
            }}
          />
        </TabPanel>
      ) : null}

      {tab === 'tools' ? (
        <TabPanel>
          <ToolsPanel
            onProblemomer={() => onNavigate('problemomer')}
            onCalculator={onOpenCalc}
          />
        </TabPanel>
      ) : null}

      {tab === 'help' ? (
        <TabPanel>
          <HelpTrainingPanel role="owner" />
        </TabPanel>
      ) : null}
      </FrameBody>
    </CabinetChrome>
  );
}

function SalesCabinet({
  onNavigate,
  onOpenCalc,
}: {
  onNavigate: (r: Route) => void;
  onOpenCalc: () => void;
}) {
  const api = usePartner();
  const user = api.user!;
  const [createToken, setCreateToken] = useState(0);
  type SalesTab = 'today' | 'projects' | 'tools' | 'company' | 'analytics' | 'help';
  const [tab, setTab] = useCabinetSection<SalesTab>('analytics', () => {
    if (consumeReturnToTools()) return 'tools';
    if (typeof window !== 'undefined' && companyHashOpen(window.location.hash)) return 'company';
    if (trainerHashOpen()) return 'help';
    if (typeof window !== 'undefined' && isCalendarHash(window.location.hash)) {
      requestProjectDeskView('calendar');
      return 'projects';
    }
    return api.openedObjectId || projectHashOpen() ? 'projects' : 'today';
  });
  const showProjects = useMemo(() => () => setTab('projects'), []);
  const showCompany = useMemo(() => () => setTab('company'), []);
  useFollowProjectHash(showProjects);
  useFollowCalendarHash(showProjects);
  useFollowCompanyHash(showCompany);
  const openTarget = useOpenCalendarTarget(showProjects);

  const staffJoinCount = pendingStaffJoins(api.listStaffJoins()).length;
  const companyLabel = staffJoinCount > 0 ? `Компания · ${staffJoinCount}` : 'Компания';
  const openStaffJoins = () => {
    navigateCompany('staff');
    setTab('company');
  };
  const salesNav: SideItem[] = [
    { id: 'today', label: 'Сегодня', active: tab === 'today', onSelect: () => { leaveProjectHash(); setTab('today'); } },
    { id: 'projects', label: 'Проекты', active: tab === 'projects', onSelect: () => { navigateProject({ kind: 'desk' }, 'replace'); setTab('projects'); } },
    { id: 'tools', label: 'Инструменты', active: tab === 'tools', onSelect: () => { leaveProjectHash(); setTab('tools'); } },
    { id: 'company', label: companyLabel, active: tab === 'company', onSelect: () => { navigateCompany('staff', 'replace'); setTab('company'); } },
    { id: 'analytics', label: 'Аналитика', active: tab === 'analytics', onSelect: () => { leaveProjectHash(); setTab('analytics'); } },
    { id: 'help', label: 'Обучение', active: tab === 'help', onSelect: () => { leaveProjectHash(); setTab('help'); } },
  ];

  return (
    <CabinetChrome
      title={roleHeading('sales', user)}
      lead="Проекты и КП"
      items={salesNav}
      extra={
        <>
          <SyncBadge />
          <ReminderBell onOpen={openTarget} />
          <SchedulePrompt />
          <InstallAppButton />
        </>
      }
      profile={profileOf(user, api.logout)}
    >
      <FrameBody>
      {tab === 'today' ? (
        <TabPanel>
          <TodayHome
            onOpenRoom={(id) => {
              const room = api.objects.find((item) => item.id === id);
              if (room?.projectId) navigateProject({ kind: 'room', projectId: room.projectId, roomId: id });
              else api.openObject(id);
              setTab('projects');
            }}
            onProjects={() => {
              navigateProject({ kind: 'desk' }, 'replace');
              setTab('projects');
            }}
            onCreateProject={() => {
              setCreateToken((n) => n + 1);
              navigateProject({ kind: 'desk' }, 'replace');
              setTab('projects');
            }}
            onProblemomer={() => onNavigate('problemomer')}
            onCalculator={onOpenCalc}
            onTraining={() => setTab('help')}
            onOpenLesson={(route) => openTrainerLesson(() => setTab('help'), route)}
            onOpenStaffJoins={openStaffJoins}
          />
        </TabPanel>
      ) : null}
      {tab === 'projects' ? (
        <TabPanel>
          <ObjectsPanel openCreateToken={createToken} onCreate={() => onNavigate('problemomer')} />
        </TabPanel>
      ) : null}
      {tab === 'analytics' ? (
        <TabPanel>
          <AnalyticsDashboard
            mode="partner"
            onOpenLesson={(route) => openTrainerLesson(() => setTab('help'), route)}
            onOpenRoom={(id) => {
              const room = api.objects.find((item) => item.id === id);
              if (room?.projectId) navigateProject({ kind: 'room', projectId: room.projectId, roomId: id });
              else api.openObject(id);
              setTab('projects');
            }}
          />
        </TabPanel>
      ) : null}

      {tab === 'tools' ? (
        <TabPanel>
          <ToolsPanel
            onProblemomer={() => onNavigate('problemomer')}
            onCalculator={onOpenCalc}
          />
        </TabPanel>
      ) : null}

      {tab === 'company' ? (
        <TabPanel>
          <CompanySection
            about={
              <section className={`${styles.card} ${styles.panelCard}`}>
                <h2>Компания</h2>
                <p className={styles.lead}>{user.org?.companyName?.trim() || 'Без названия'}</p>
                <p className={styles.hint}>{user.org?.city?.trim() || 'Город не указан'}</p>
                <p className={styles.hint}>Менеджер создаёт сотрудников и выдаёт ссылку для входа. Удаление — у владельца.</p>
              </section>
            }
          />
        </TabPanel>
      ) : null}
      {tab === 'help' ? (
        <TabPanel>
          <HelpTrainingPanel role="sales" />
        </TabPanel>
      ) : null}
      </FrameBody>
    </CabinetChrome>
  );
}

function FieldCabinet({
  role,
  onNavigate,
  onOpenCalc,
}: {
  role: 'measurer' | 'crew';
  onNavigate: (r: Route) => void;
  onOpenCalc: () => void;
}) {
  const api = usePartner();
  const user = api.user!;
  const [view, setView] = useState<'today' | 'projects' | 'tools' | 'help'>(() => {
    if (consumeReturnToTools()) return 'tools';
    if (trainerHashOpen()) return 'help';
    if (typeof window !== 'undefined' && isCalendarHash(window.location.hash)) {
      requestProjectDeskView('calendar');
      return 'projects';
    }
    return api.openedObjectId || projectHashOpen() ? 'projects' : 'today';
  });
  const showProjects = useMemo(() => () => setView('projects'), []);
  useFollowProjectHash(showProjects);
  useFollowCalendarHash(showProjects);
  const openTarget = useOpenCalendarTarget(showProjects);

  return (
    <CabinetChrome
      title={roleHeading(role, user)}
      lead={role === 'crew' ? 'Монтаж назначенных комнат' : 'Замер назначенных комнат'}
      items={[
        { id: 'today', label: 'Сегодня', active: view === 'today', onSelect: () => { leaveProjectHash(); setView('today'); } },
        { id: 'projects', label: 'Проекты', active: view === 'projects', onSelect: () => { navigateProject({ kind: 'desk' }, 'replace'); setView('projects'); } },
        { id: 'tools', label: 'Инструменты', active: view === 'tools', onSelect: () => { leaveProjectHash(); setView('tools'); } },
        { id: 'help', label: 'Обучение', active: view === 'help', onSelect: () => { leaveProjectHash(); setView('help'); } },
      ]}
      extra={
        <>
          <SyncBadge />
          <ReminderBell onOpen={openTarget} />
          <InstallAppButton />
        </>
      }
      profile={profileOf(user, api.logout)}
    >
      <FrameBody>
        {view === 'tools' ? (
          <ToolsPanel onProblemomer={() => onNavigate('problemomer')} onCalculator={onOpenCalc} />
        ) : view === 'help' ? (
          <HelpTrainingPanel role={role} />
        ) : view === 'projects' ? (
          <ObjectsPanel onCreate={() => onNavigate('problemomer')} />
        ) : (
          <TodayHome
            onOpenRoom={(id) => {
              const room = api.objects.find((item) => item.id === id);
              if (room?.projectId) navigateProject({ kind: 'room', projectId: room.projectId, roomId: id });
              else api.openObject(id);
              setView('projects');
            }}
            onProjects={() => {
              navigateProject({ kind: 'desk' }, 'replace');
              setView('projects');
            }}
            onProblemomer={() => onNavigate('problemomer')}
            onCalculator={onOpenCalc}
            onTraining={() => setView('help')}
            onOpenLesson={(route) => openTrainerLesson(() => setView('help'), route)}
          />
        )}
      </FrameBody>
    </CabinetChrome>
  );
}

/**
 * Кабинет менеджера StP: «Обучение» и «Инструменты».
 * Рейтинг партнёров — только если сервер прислал доступ к сети (networkAccess).
 */
function StpManagerCabinet() {
  const api = usePartner();
  const user = api.user!;
  const network = user.networkAccess === true;
  const [view, setView] = useState<'help' | 'tools' | 'analytics'>(() => (consumeReturnToTools() ? 'tools' : 'help'));
  return (
    <CabinetChrome
      title="StP · MultiFrame"
      lead={network ? 'Обучение, инструменты и рейтинг партнёров' : 'Обучение и инструменты менеджера'}
      items={[
        { id: 'help', label: 'Обучение', active: view === 'help', onSelect: () => setView('help') },
        { id: 'tools', label: 'Инструменты', active: view === 'tools', onSelect: () => setView('tools') },
        ...(network
          ? [{ id: 'analytics', label: 'Рейтинг', active: view === 'analytics', onSelect: () => setView('analytics') }]
          : []),
      ]}
      extra={<InstallAppButton />}
      profile={profileOf(user, api.logout)}
    >
      <FrameBody>
        <TabPanel>
          {view === 'tools' ? (
            <StpToolsPanel />
          ) : view === 'analytics' ? (
            <AnalyticsDashboard mode="admin" initialSection="rating" />
          ) : (
            <div data-cabinet-home>
              <HelpTrainingPanel role="stp_manager" />
            </div>
          )}
        </TabPanel>
      </FrameBody>
    </CabinetChrome>
  );
}

export function CabinetScreen({ onNavigate }: { onNavigate: (r: Route) => void }) {
  const api = usePartner();
  const user = api.user;
  if (!user) return null;

  const openCalc = () => api.requestCalculator(null);

  if (user.role === 'admin') return <AdminCabinet key={user.id} onNavigate={onNavigate} />;
  if (user.role === 'owner') {
    return <OwnerCabinet key={user.id} onNavigate={onNavigate} onOpenCalc={openCalc} />;
  }
  if (user.role === 'sales') {
    return <SalesCabinet key={user.id} onNavigate={onNavigate} onOpenCalc={openCalc} />;
  }
  if (user.role === 'stp_manager') return <StpManagerCabinet key={user.id} />;
  if (user.role === 'crew' || user.role === 'measurer') {
    return <FieldCabinet key={user.id} role={user.role} onNavigate={onNavigate} onOpenCalc={openCalc} />;
  }
  return null;
}
