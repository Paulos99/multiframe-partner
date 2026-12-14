import { useState } from 'react';
import type { UserRole } from '../../../../../packages/shared/partner';
import { usePartner } from '../PartnerContext';
import { apiCheckRole } from '../apiClient';
import { saveSession } from '../localStore';
import { checkRoleOptions, checkSwitchVisible } from './checkRoleSwitch';
import styles from './CheckRoleSwitcher.module.css';

/** Выбор роли для скрытого аккаунта «Проверка СТП». Другим пользователям ничего не показывает. */
export function CheckRoleSwitcher() {
  const { user } = usePartner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!user || !checkSwitchVisible(user)) return null;
  const change = async (role: UserRole) => {
    if (role === user.role || busy) return;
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
  return (
    <label className={styles.box} title="Проверочный аккаунт: смена роли">
      <span className={styles.caption}>Роль</span>
      <select
        className={styles.select}
        value={user.role}
        disabled={busy}
        aria-label="Роль проверочного аккаунта"
        onChange={(event) => void change(event.target.value as UserRole)}
      >
        {checkRoleOptions(user).map((option) => (
          <option key={option.role} value={option.role}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <span className={styles.error} role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}
