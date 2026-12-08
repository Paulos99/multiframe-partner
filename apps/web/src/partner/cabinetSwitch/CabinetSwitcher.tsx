import { useEffect, useId, useRef, useState } from 'react';
import type { UserRole } from '../../../../../packages/shared/partner';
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

function demoPassword(login: string): string {
  const account = DEMO_ACCOUNTS.find((item) => item.login === login);
  if (!account?.password.trim()) throw new Error('Неверный логин или пароль');
  return account.password;
}

export function CabinetSwitcher() {
  if (!cabinetSwitchVisible()) return null;
  return <CabinetSwitcherPanel />;
}

function CabinetSwitcherPanel() {
  const { user, login } = usePartner();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const current = user?.role ?? null;

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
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
  }, [open]);

  async function choose(loginName: string) {
    setError(null);
    setBusy(true);
    try {
      const password = demoPassword(loginName);
      const home = `${window.location.pathname}${window.location.search}`;
      window.history.replaceState(null, '', home);
      await login(loginName, password, { demoAccount: true, localOnly: true });
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.dock} ref={dockRef} data-mf-switch={CABINET_SWITCH_MARKER}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.fab}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        Кабинеты
      </button>
      {open ? (
        <ul id={menuId} className={styles.menu} role="menu" aria-label="Демо-кабинеты">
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
                  <span>{item.label}</span>
                  {selected ? <span className={styles.now}>сейчас</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
