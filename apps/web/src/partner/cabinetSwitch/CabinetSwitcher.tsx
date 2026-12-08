import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { UserRole } from '../../../../../packages/shared/partner';
import { UserSwitch } from '@phosphor-icons/react';
import { CloseIcon } from '../../icons';
import { DEMO_ACCOUNTS } from '../demoSeed';
import { usePartner } from '../PartnerContext';
import { cabinetSwitchVisible } from './cabinetSwitchGate';
import styles from './CabinetSwitcher.module.css';

/** Строки, которые прод-сборка не должна содержать. Проверка ищет их в dist. */
export const CABINET_SWITCH_MARKER = 'mf-cabinet-switch-marker';

export const CABINET_SWITCH_ROLES: ReadonlyArray<{
  role: UserRole;
  login: string;
  label: string;
}> = [
  { role: 'owner', login: 'partner1', label: 'Партнёр (владелец компании)' },
  { role: 'sales', login: 'sales1', label: 'Менеджер партнёра' },
  { role: 'measurer', login: 'exec1', label: 'Замерщик' },
  { role: 'crew', login: 'crew1', label: 'Монтажник/бригада' },
  { role: 'stp_manager', login: 'stpmgr1', label: 'Менеджер StP' },
  { role: 'admin', login: 'admin', label: 'Админ StP' },
];

const NARROW = '(max-width: 640px)';

function demoPassword(login: string): string {
  const account = DEMO_ACCOUNTS.find((item) => item.login === login);
  if (!account?.password.trim()) throw new Error('Неверный логин или пароль');
  return account.password;
}

/** Главный экран кабинета: маркер есть, профиль и внутренние разделы его снимают. */
function useCabinetHome(): boolean {
  const [home, setHome] = useState(false);
  useEffect(() => {
    const read = () => {
      const root = document.querySelector('[data-cabinet-home]');
      const profile = document.querySelector('dialog[open]');
      setHome(Boolean(root) && !profile);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'data-cabinet-home'],
    });
    window.addEventListener('hashchange', read);
    return () => {
      observer.disconnect();
      window.removeEventListener('hashchange', read);
    };
  }, []);
  return home;
}

function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(NARROW).matches);
  useEffect(() => {
    const media = window.matchMedia(NARROW);
    const sync = () => setNarrow(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return narrow;
}

export function CabinetSwitcher() {
  if (!cabinetSwitchVisible()) return null;
  return <CabinetSwitcherPanel />;
}

function CabinetSwitcherPanel() {
  const home = useCabinetHome();
  if (!home) return null;
  return <CabinetSwitcherUi />;
}

function CabinetSwitcherUi() {
  const { user, login } = usePartner();
  const narrow = useNarrowScreen();
  const [open, setOpen] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const current = user?.role ?? null;

  useLayoutEffect(() => {
    const dock = dockRef.current;
    const button = buttonRef.current;
    if (!dock || !button) return;
    const lift = () => {
      dock.style.bottom = '';
      const own = button.getBoundingClientRect();
      let ceiling = own.top;
      for (const node of document.body.querySelectorAll('body *')) {
        if (!(node instanceof HTMLElement) || dock.contains(node)) continue;
        const style = getComputedStyle(node);
        if (style.position !== 'fixed' || style.visibility === 'hidden' || style.display === 'none') continue;
        if (Number(style.opacity) === 0) continue;
        const rect = node.getBoundingClientRect();
        if (rect.width < 24 || rect.height < 24) continue;
        if (rect.top > window.innerHeight - 8) continue;
        const hits = rect.left < own.right - 4 && rect.right > own.left + 4 && rect.top < own.bottom - 4 && rect.bottom > own.top + 4;
        if (hits) ceiling = Math.min(ceiling, rect.top);
      }
      if (ceiling < own.top - 1) {
        const raised = window.innerHeight - ceiling + 16;
        const base = window.innerHeight - own.bottom;
        dock.style.bottom = `${Math.round(Math.min(base + 200, Math.max(base, raised)))}px`;
      }
    };
    lift();
    const observer = new MutationObserver(lift);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', lift);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', lift);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open || narrow) {
      setOverlay(false);
      return;
    }
    const menu = document.getElementById(menuId);
    const home = document.querySelector('[data-cabinet-home]');
    if (!menu || !home) return;
    const menuBox = menu.getBoundingClientRect();
    const homeBox = home.getBoundingClientRect();
    const pad = Number.parseFloat(getComputedStyle(home).paddingRight) || 0;
    const contentRight = homeBox.right - pad;
    setOverlay(menuBox.left < contentRight - 4);
  }, [open, narrow, menuId]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (narrow) return;
      if (!dockRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, narrow]);

  async function choose(loginName: string) {
    setError(null);
    setBusy(true);
    try {
      const password = demoPassword(loginName);
      const next = `${window.location.pathname}${window.location.search}`;
      window.history.replaceState(null, '', next);
      await login(loginName, password, { demoAccount: true, localOnly: true });
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти');
    } finally {
      setBusy(false);
    }
  }

  const items = (
    <ul id={menuId} className={narrow ? styles.list : styles.menu} role="menu" aria-label="Демо-кабинеты">
      {CABINET_SWITCH_ROLES.map((item) => {
        const selected = current === item.role;
        return (
          <li key={item.role}>
            <button
              type="button"
              className={selected ? `${styles.item} ${styles.itemOn}` : styles.item}
              role="menuitemradio"
              aria-checked={selected}
              disabled={busy}
              onClick={() => void choose(item.login)}
            >
              <span className={styles.label}>{item.label}</span>
              {selected ? <span className={styles.now}>сейчас</span> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      {open && !narrow && overlay ? <div className={styles.scrim} onClick={() => setOpen(false)} /> : null}
      <div className={styles.dock} ref={dockRef} data-mf-switch={CABINET_SWITCH_MARKER}>
        <button
          ref={buttonRef}
          type="button"
          className={styles.fab}
          aria-expanded={open}
          aria-haspopup={narrow ? 'dialog' : 'menu'}
          aria-controls={menuId}
          aria-label="Кабинеты"
          onClick={() => setOpen((value) => !value)}
        >
          <UserSwitch size={22} weight="fill" aria-hidden />
        </button>
        {open && !narrow ? items : null}
        {error && !narrow ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {open && narrow ? (
        <div className={styles.backdrop} onClick={() => setOpen(false)}>
          <div
            className={styles.sheet}
            role="dialog"
            aria-label="Демо-кабинеты"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.sheetHead}>
              <h2>Кабинеты</h2>
              <button type="button" className={styles.close} aria-label="Закрыть" onClick={() => setOpen(false)}>
                <CloseIcon />
              </button>
            </div>
            {items}
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
