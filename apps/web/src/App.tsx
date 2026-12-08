import { PageTransition } from './partner/motionBits';
import { Skeleton } from './partner/Skeleton';
import { Component, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { SessionProvider } from './state/SessionContext';
import { AppShell } from './app-shell/AppShell';
import { InstallPromptHost } from './app-shell/InstallAppButton';
import { SmoothScroll } from './ui/SmoothScroll';
import { CookieNotice } from './analytics';
import { isStpManagerRole, roleSeesProjectMoney, type SessionUser } from '../../../packages/shared/partner';
import { isCabinetCalcMessage, type CabinetCalcMessage } from './partner/cabinetCalc';
import { CalcSaveToProject } from './partner/CalcSaveToProject';
import { canSaveToProject } from './partner/toolSave';
import { freshSurveyFromRoom, sessionFromRoom } from './partner/roomLink';
import { calcUrlFromOrg, PartnerProvider, usePartner } from './partner/PartnerContext';
import { WelcomeVideo } from './partner/WelcomeVideo';
import { JoinStatusScreen } from './partner/JoinStatusScreen';
import { LoginScreen } from './partner/LoginScreen';
import { RegisterScreen } from './partner/RegisterScreen';
import { isRegisterHash } from './partner/registration';
import { isAwaitingJoin } from './partner/staffJoin';
import { ActivationScreen } from './partner/ActivationScreen';
import { ACTIVATED_MESSAGE, activationTokenFromSearch } from './partner/activation';
import { CabinetScreen } from './partner/CabinetScreen';
import { CabinetSwitchHost } from './partner/cabinetSwitch/CabinetSwitchHost';
import { FieldConnectionBanner, SyncStatus } from './partner/SyncStatus';
import { applyStoredTheme } from './app-shell/theme';
import styles from './partner/partner.module.css';
import { ChevronLeftIcon, MoreIcon } from './icons';
import { SharedRoomPage } from './screens/Shared/SharedRoomPage';
import { ClientOfferPage } from './screens/Shared/ClientOfferPage';
import { isClientLinkHash, parseClientLinkHash } from './partner/clientLink';
import { isOfferLinkHash, parseOfferLinkHash } from './partner/offerLink';

type Route = 'cabinet' | 'problemomer' | 'calculator';

function ShellFrame({ children, install }: { children: ReactNode; install: boolean }) {
  return <InstallPromptHost enabled={install}>{children}</InstallPromptHost>;
}

function toolCaption(user: SessionUser): string {
  if (user.role === 'crew') return '';
  const org = user.org;
  const bits: string[] = [];
  if (org?.panelPriceRub != null) bits.push(`РРЦ ${org.panelPriceRub} ₽/панель`);
  if (org?.pricePerM2 != null) bits.push(`${org.pricePerM2} ₽/м²`);
  if (org?.installPricePerM2 != null) bits.push(`монтаж ${org.installPricePerM2} ₽/м²`);
  return bits.length ? bits.join(' · ') : 'Цены компании';
}

function concealCalcBanner(frame: HTMLIFrameElement) {
  try {
    const doc = frame.contentDocument;
    if (!doc?.head || doc.getElementById('mf-shell-hides-banner')) return;
    const style = doc.createElement('style');
    style.id = 'mf-shell-hides-banner';
    style.textContent = '#partnerCalcBanner{display:none !important}';
    doc.head.appendChild(style);
  } catch {
    /* калькулятор ещё не готов */
  }
}

class ToolErrorBoundary extends Component<{ onBack: () => void; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[tool]', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className={styles.shell}>
        <p className={styles.lead}>Не удалось открыть инструмент. Вернитесь в кабинет и откройте его ещё раз.</p>
        <button
          type="button"
          className={styles.primary}
          onClick={() => {
            this.setState({ error: null });
            this.props.onBack();
          }}
        >
          Вернуться
        </button>
      </div>
    );
  }
}

function ToolChrome({
  route,
  company,
  caption,
  notice,
  onCabinet,
  onLogout,
}: {
  route: 'problemomer' | 'calculator';
  company: string;
  caption: string;
  notice: string | null;
  onCabinet: () => void;
  onLogout: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    function onPointer(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setMenu(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(false);
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  return (
    <div className={styles.toolBar}>
      <button type="button" className={styles.toolIconBtn} onClick={onCabinet} aria-label="Кабинет">
        <ChevronLeftIcon />
      </button>
      {/* Переключатель инструментов убран: оба открываются из вкладки «Инструменты». */}
      <span className={styles.toolTitle}>{route === 'calculator' ? 'Калькулятор' : 'Проблемомер'}</span>
      <SyncStatus compact />
      <div className={styles.toolMenuWrap} ref={wrapRef}>
        <button
          type="button"
          className={styles.toolIconBtn}
          aria-label="Компания и выход"
          aria-expanded={menu}
          aria-haspopup="menu"
          onClick={() => setMenu((v) => !v)}
        >
          <MoreIcon />
        </button>
        {menu ? (
          <div className={styles.toolMenu} role="menu">
            <p className={styles.toolMenuCompany}>{company}</p>
            <p className={styles.toolMenuCaption}>{caption}</p>
            {notice ? <p className={styles.toolMenuNotice}>{notice}</p> : null}
            <button type="button" className={styles.logoutBtn} onClick={onLogout}>
              Выйти
            </button>
          </div>
        ) : null}
      </div>
      <p className="srOnly" aria-live="polite">
        {notice || ''}
      </p>
    </div>
  );
}

function PartnerShell() {
  const {
    user,
    ready,
    noteTool,
    logout,
    objects,
    calcRequest,
    requestCalculator,
    diagnosisRequest,
    clearDiagnosis,
    applyCalculation,
    openObject,
    cabinetLeaveNonce,
    markWelcomeVideoSeen,
  } = usePartner();
  const [routeState, setRoute] = useState<Route>('cabinet');
  // Ссылка активации открывает экран пароля при любом состоянии входа. Токен остаётся только здесь.
  const [activationToken, setActivationToken] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : activationTokenFromSearch(window.location.search),
  );
  const [activated, setActivated] = useState(false);
  // Страница регистрации по ссылке из письма: …/cabinet/#/register.
  const [registerOpen, setRegisterOpen] = useState(() =>
    typeof window === 'undefined' ? false : isRegisterHash(window.location.hash),
  );
  useEffect(() => {
    const sync = () => setRegisterOpen(isRegisterHash(window.location.hash));
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);
  // Менеджеру StP открыт только кабинет: страницы Проблемомера и калькулятора партнёров для него закрыты.
  const route: Route = user && isStpManagerRole(user.role) ? 'cabinet' : routeState;
  const [calcObjectId, setCalcObjectId] = useState<string | null>(null);
  const [calcNotice, setCalcNotice] = useState<string | null>(null);
  /** Расчёт без комнаты, ждущий «куда сохранить». */
  const [calcToSave, setCalcToSave] = useState<CabinetCalcMessage | null>(null);

  const userId = user?.id ?? '';
  const seenLeave = useRef(0);
  useEffect(() => {
    if (cabinetLeaveNonce === seenLeave.current) return;
    seenLeave.current = cabinetLeaveNonce;
    setRoute('cabinet');
  }, [cabinetLeaveNonce]);

  useEffect(() => {
    setCalcObjectId(null);
    setCalcNotice(null);
    setCalcToSave(null);
    setRoute('cabinet');
  }, [userId]);

  useEffect(() => {
    if (!calcRequest || !user) return;
    setCalcObjectId(calcRequest.objectId);
    setCalcNotice(null);
    if (user) noteTool('calculator');
    setRoute('calculator');
  }, [calcRequest, noteTool, user]);

  useEffect(() => {
    if (!diagnosisRequest || !user) return;
    noteTool('problemomer');
    setRoute('problemomer');
  }, [diagnosisRequest, noteTool, user]);

  useEffect(() => {
    applyStoredTheme();
  }, []);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (!isCabinetCalcMessage(event.data)) return;
      if (event.data.saveRequest && !event.data.objectId && !calcObjectId) {
        setCalcToSave(event.data);
        return;
      }
      const objectId = event.data.objectId || calcObjectId;
      if (!objectId) return;
      void applyCalculation(event.data, objectId).then((saved) => {
        if (!saved) return;
        const attached = Boolean(event.data.pdfBase64 && event.data.pdfBase64.length >= 32);
        setCalcNotice(
          attached
            ? 'Смета приложена к комнате. Клиенту она уйдёт только из карточки.'
            : 'Площадь сохранена в комнате',
        );
      });
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [applyCalculation, calcObjectId]);

  useEffect(() => {
    if (route === 'cabinet' || !user) return;
    const root = document.documentElement;
    const prevHtml = root.style.overflow;
    const prevBody = document.body.style.overflow;
    root.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    window.scrollTo(0, 0);
    return () => {
      root.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
    };
  }, [route, user]);

  const calcClientName = calcObjectId
    ? objects.find((obj) => obj.id === calcObjectId)?.clientName || ''
    : '';

  const diagnosisSeed = useMemo(() => {
    if (!diagnosisRequest) return null;
    const room = objects.find((obj) => obj.id === diagnosisRequest.objectId);
    if (!room) return null;
    return diagnosisRequest.fresh ? freshSurveyFromRoom(room) : sessionFromRoom(room);
  }, [diagnosisRequest, objects]);

  const calcSrc = useMemo(() => {
    if (!user) return '';
    return calcUrlFromOrg(user.org, user.org?.companyName, {
      objectId: calcObjectId,
      clientName: calcClientName,
      areaM2: calcRequest?.objectId === calcObjectId ? calcRequest?.areaM2 : null,
      hidePrices: !roleSeesProjectMoney(user.role),
      saveToProject: canSaveToProject(user.role),
    });
  }, [
    user,
    calcObjectId,
    calcClientName,
    calcRequest,
    user?.org?.panelPriceRub,
    user?.org?.pricePerM2,
    user?.org?.installPricePerM2,
    user?.org?.dowelPriceRub,
    user?.org?.dowelsPerPanel,
    user?.org?.companyName,
  ]);

  let body: ReactNode;
  if (registerOpen && !activationToken) {
    body = <RegisterScreen />;
  } else if (activationToken) {
    body = (
      <ActivationScreen
        token={activationToken}
        onCancel={() => setActivationToken(null)}
        onDone={() => {
          setActivationToken(null);
          setActivated(true);
          // Сеанс другого человека на этом устройстве закрываем: дальше обычный вход.
          if (user) logout();
        }}
      />
    );
  } else if (!ready) {
    body = (
      <div className={styles.shell}>
        <Skeleton kind="page" count={3} label="Загрузка кабинета"/>
      </div>
    );
  } else if (!user) {
    body = <LoginScreen notice={activated ? ACTIVATED_MESSAGE : undefined} />;
  } else if (isAwaitingJoin(user)) {
    body = <JoinStatusScreen />;
  } else if (route === 'cabinet') {
    body = (
      <CabinetScreen
        onNavigate={(r) => {
          if (r === 'calculator') {
            requestCalculator(null);
            return;
          }
          if (r === 'problemomer') {
            clearDiagnosis();
            noteTool('problemomer');
          }
          setRoute(r);
        }}
      />
    );
  } else {
    const chrome = (
      <ToolChrome
        route={route}
        company={user.org?.companyName || user.displayName}
        caption={toolCaption(user)}
        notice={route === 'calculator' ? calcNotice : null}
        onCabinet={() => {
          const roomId = route === 'calculator' ? calcObjectId : diagnosisRequest?.objectId || null;
          openObject(roomId);
          clearDiagnosis();
          setRoute('cabinet');
        }}
        onLogout={logout}
      />
    );
    body = (
      <ToolErrorBoundary onBack={() => setRoute('cabinet')}>
      {route === 'calculator' ? (
        <div className={`${styles.toolHost} mf-tool-host`}>
          {chrome}
          <div className={styles.toolNotice}>
            <FieldConnectionBanner />
          </div>
          <div className={styles.toolBody}>
            {calcSrc ? (
              <iframe
                key={calcRequest?.nonce || 'calc'}
                title="Калькулятор MultiFrame · партнёр"
                className={styles.calcFrame}
                src={calcSrc}
                allow="clipboard-write"
                onLoad={(event) => concealCalcBanner(event.currentTarget)}
              />
            ) : (
              <div className={styles.shell}>
                <p className={styles.lead}>Нет параметров для калькулятора</p>
              </div>
            )}
          </div>
          <CalcSaveToProject message={calcToSave} onClose={() => setCalcToSave(null)} />
        </div>
      ) : (
        <div className={`${styles.toolHost} mf-tool-host`}>
          {chrome}
          <div className={styles.toolNotice}>
            <FieldConnectionBanner />
          </div>
          <div className={styles.toolBody}>
            <div className={styles.toolFill}>
              <SmoothScroll>
                <SessionProvider key={diagnosisRequest?.nonce ?? 'plain'} seed={diagnosisSeed}>
                  <AppShell />
                  <CookieNotice />
                </SessionProvider>
              </SmoothScroll>
            </div>
          </div>
        </div>
      )}
      </ToolErrorBoundary>
    );
  }

  return (
    <>
      <ShellFrame install={!user || route === 'cabinet'}><PageTransition pageKey={`${registerOpen ? 'register' : user?.id||'login'}-${route}`} shift={false}>{body}</PageTransition></ShellFrame>
      {ready && !activationToken && !registerOpen ? <WelcomeVideo user={user} onSeen={markWelcomeVideoSeen} /> : null}
      <CabinetSwitchHost />
    </>
  );
}

function useHashToken(openHash: (hash: string) => boolean, parse: (hash: string) => string | null): { open: boolean; token: string | null } {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return { open: openHash(hash), token: parse(hash) };
}

export default function App() {
  const clientLink = useHashToken(isClientLinkHash, parseClientLinkHash);
  const offerLink = useHashToken(isOfferLinkHash, parseOfferLinkHash);
  // Страницы клиента живут отдельно от кабинета: без входа и без внутренних данных.
  if (clientLink.open) return <SharedRoomPage token={clientLink.token} />;
  if (offerLink.open) return <ClientOfferPage token={offerLink.token} />;
  return (
    <PartnerProvider>
      <PartnerShell />
    </PartnerProvider>
  );
}
