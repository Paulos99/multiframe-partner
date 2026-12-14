import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { UserRole } from '../../../../../packages/shared/partner';
import { usePartner } from '../PartnerContext';
import { apiCheckRole } from '../apiClient';
import { saveSession } from '../localStore';
import { CHECK_ROLE_SHORT_LABELS, checkRoleOptions, checkSwitchVisible } from './checkRoleSwitch';
import styles from './CheckRoleSwitcher.module.css';

/**
 * Выбор роли для скрытого аккаунта «Проверка СТП». Другим пользователям ничего не показывает.
 * Плавающая кнопка поверх интерфейса справа внизу (на телефоне — над нижней панелью),
 * по нажатию открывает окно со списком ролей. В шапке кнопки нет.
 */
export function CheckRoleSwitcher() {
  const { user } = usePartner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const fabRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const visible = Boolean(user && checkSwitchVisible(user));

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    (dialog?.querySelector<HTMLElement>('[aria-checked="true"]') || dialog)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        fabRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!user || !visible) return null;

  const change = async (role: UserRole) => {
    if (role === user.role || busy) {
      setOpen(false);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = await apiCheckRole(role);
      saveSession(next);
      // Кабинет роли собирается заново с чистого листа: так не остаются данные прошлой роли.
      window.location.reload();
    } catch {
      setError('Роль не сменилась');
      setBusy(false);
    }
  };

  const short = CHECK_ROLE_SHORT_LABELS[user.role] || user.role;

  return createPortal(
    <>
      <button
        ref={fabRef}
        type="button"
        className={styles.fab}
        data-role={user.role}
        aria-label={`Роль проверочного аккаунта: ${short}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Проверочный аккаунт: смена роли"
        onClick={() => setOpen(true)}
      >
        <svg className={styles.fabIcon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="M6 4.5 3 7.5l3 3M3 7.5h14M14 9.5l3 3-3 3M17 12.5H3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className={styles.fabText}>{short}</span>
      </button>
      {open
        ? createPortal(
            <div
              className={styles.backdrop}
              role="presentation"
              onClick={(event) => {
                if (event.target === event.currentTarget) setOpen(false);
              }}
            >
              <div
                ref={dialogRef}
                className={styles.dialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
              >
                <div className={styles.head}>
                  <h2 id={titleId} className={styles.title}>
                    Роль для проверки
                  </h2>
                  <button type="button" className={styles.close} aria-label="Закрыть" onClick={() => setOpen(false)}>
                    ×
                  </button>
                </div>
                <div className={styles.list} role="radiogroup" aria-labelledby={titleId}>
                  {checkRoleOptions(user).map((option) => {
                    const current = option.role === user.role;
                    return (
                      <button
                        key={option.role}
                        type="button"
                        role="radio"
                        aria-checked={current}
                        data-check-role={option.role}
                        className={current ? styles.optionOn : styles.option}
                        disabled={busy}
                        onClick={() => void change(option.role)}
                      >
                        <span>{option.label}</span>
                        {current ? (
                          <span className={styles.mark} aria-hidden="true">
                            ✓
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {error ? (
                  <p className={styles.error} role="alert">
                    {error}
                  </p>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>,
    document.body,
  );
}
