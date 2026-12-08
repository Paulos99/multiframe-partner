import { ModalSurface } from '../partner/motionBits';
import { usePartner } from '../partner/PartnerContext';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { DownloadIcon } from '../icons';
import styles from './InstallAppButton.module.css';
import { usePhoneLayout } from './usePhoneLayout';
import {
  detectBrowser,
  dismissInstallBanner,
  guideFor,
  installMode,
  isBannerDismissed,
  readInstalled,
  readInstallEnv,
  shouldShowInstallBanner,
  shouldShowInstallMenu,
  type DismissStore,
  type GuideIcon,
} from './installGuide';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

type InstallApi = {
  enabled: boolean;
  installed: boolean;
  showBanner: boolean;
  install: () => Promise<void>;
  dismissBanner: () => void;
};

const InstallContext = createContext<InstallApi | null>(null);

function browserStore(): DismissStore | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function useInstall(): InstallApi {
  const ctx = useContext(InstallContext);
  if (!ctx) throw new Error('Установка вне InstallPromptHost');
  return ctx;
}

/** Пункт профиля. null — приложение уже установлено или установка здесь не нужна. */
export function useInstallOffer(): { install: () => Promise<void> } | null {
  const ctx = useContext(InstallContext);
  if (!ctx || !ctx.enabled || !shouldShowInstallMenu({ installed: ctx.installed })) return null;
  return { install: ctx.install };
}

function IconShare() {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3.2 6.7 8.5l1.4 1.4 2.9-2.9V15h2V7l2.9 2.9 1.4-1.4L12 3.2ZM6 19.2V17h12v2.2c0 .5-.4.8-.8.8H6.8c-.4 0-.8-.3-.8-.8Z"
      />
    </svg>
  );
}

function IconMenu() {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="6" r="1.7" fill="currentColor" />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" />
      <circle cx="12" cy="18" r="1.7" fill="currentColor" />
    </svg>
  );
}

function IconBars() {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 6.5h16v2.2H4zm0 4.4h16v2.2H4zm0 4.4h16v2.2H4z" />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm4 4.2v3.6H7.2v2.4H11v3.6h2.4V13.2h3.6V10.8H13.4V7.2H11Z"
      />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-1.1 12.2-3.2-3.2 1.5-1.5 1.7 1.7 3.9-3.9 1.5 1.5-5.4 5.4Z"
      />
    </svg>
  );
}

function StepIcon({ name }: { name: GuideIcon }) {
  if (name === 'share') return <IconShare />;
  if (name === 'bars') return <IconBars />;
  if (name === 'menu') return <IconMenu />;
  if (name === 'plus') return <IconPlus />;
  return <IconCheck />;
}

function PromoButton() {
  const { install, dismissBanner } = useInstall();
  return (
    <div className={styles.promo} data-testid="install-banner">
      <button type="button" className={styles.compact} onClick={() => void install()} aria-label="Установить на устройство">
        <DownloadIcon className={styles.btnIcon} />
        <span className={styles.label}>Установить</span>
      </button>
      <button type="button" className={styles.dismiss} onClick={dismissBanner} aria-label="Не сейчас">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M7.1 5.7 12 10.6l4.9-4.9 1.4 1.4-4.9 4.9 4.9 4.9-1.4 1.4-4.9-4.9-4.9 4.9-1.4-1.4 4.9-4.9-4.9-4.9 1.4-1.4Z"
          />
        </svg>
        <span className={styles.dismissText}>Не сейчас</span>
      </button>
    </div>
  );
}

/** Кнопка в шапке телефона. На широком экране плашка рисуется отдельно, чтобы не ломать шапку. */
export function InstallAppButton() {
  const ctx = useContext(InstallContext);
  const phone = usePhoneLayout();
  if (!ctx?.showBanner || !phone) return null;
  return <PromoButton />;
}

export function InstallPromptHost({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const { user } = usePartner();
  const userId = user?.id ?? null;
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(readInstalled);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() => isBannerDismissed(browserStore(), userId));
  const seenUser = useRef(userId);
  if (seenUser.current !== userId) {
    seenUser.current = userId;
    setDismissed(isBannerDismissed(browserStore(), userId));
  }
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.style.setProperty('--mf-install-h', '0px');
    return () => document.documentElement.style.setProperty('--mf-install-h', '0px');
  }, []);

  useEffect(() => {
    const sync = () => setInstalled(readInstalled());
    sync();
    const mq = window.matchMedia('(display-mode: standalone)');
    const onBip = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    mq.addEventListener('change', sync);
    window.addEventListener('beforeinstallprompt', onBip);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      mq.removeEventListener('change', sync);
      window.removeEventListener('beforeinstallprompt', onBip);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!enabled) setOpen(false);
  }, [enabled]);

  const dismissBanner = useCallback(() => {
    setDismissed(true);
    setOpen(false);
    dismissInstallBanner(browserStore(), userId);
  }, [userId]);

  const install = useCallback(async () => {
    if (installMode(Boolean(deferred)) === 'native' && deferred) {
      try {
        await deferred.prompt();
      } catch {
        /* окно уже закрыто или браузер его не показал */
      }
      setDeferred(null);
      setOpen(false);
      return;
    }
    setOpen(true);
  }, [deferred]);

  const showBanner = enabled && shouldShowInstallBanner({ installed, dismissed });
  const value: InstallApi = {
    enabled,
    installed,
    showBanner,
    install,
    dismissBanner,
  };

  const guide = guideFor(detectBrowser(readInstallEnv()));
  const guideOpen = enabled && !installed && open;
  const phone = usePhoneLayout();

  useEffect(() => {
    if (!guideOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const items = dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [guideOpen]);

  return (
    <InstallContext.Provider value={value}>
      {children}
      {showBanner && !phone
        ? createPortal(
            <div className={styles.float}>
              <PromoButton />
            </div>,
            document.body,
          )
        : null}
      {guideOpen
        ? createPortal(
            <div className={styles.backdrop} role="presentation" onClick={() => setOpen(false)}>
              <ModalSurface
                ref={dialogRef}
                className={styles.sheet}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                data-testid="install-guide"
                onClick={(event) => event.stopPropagation()}
              >
                <div className={styles.sheetHead}>
                  <h2 id={titleId}>{guide.title}</h2>
                  <button type="button" className={styles.close} onClick={() => setOpen(false)} aria-label="Закрыть">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M7.1 5.7 12 10.6l4.9-4.9 1.4 1.4-4.9 4.9 4.9 4.9-1.4 1.4-4.9-4.9-4.9 4.9-1.4-1.4 4.9-4.9-4.9-4.9 1.4-1.4Z"
                      />
                    </svg>
                  </button>
                </div>
                <p className={styles.lead}>{guide.lead}</p>
                <ol className={styles.steps}>
                  {guide.steps.map((step) => (
                    <li key={step.text}>
                      <StepIcon name={step.icon} />
                      <span>{step.text}</span>
                    </li>
                  ))}
                </ol>
                <button type="button" className={styles.ok} onClick={() => setOpen(false)}>
                  Понятно
                </button>
              </ModalSurface>
            </div>,
            document.body,
          )
        : null}
    </InstallContext.Provider>
  );
}
