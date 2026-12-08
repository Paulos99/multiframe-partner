import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/Button';
import { PasswordInput } from '../ui/PasswordInput';
import { Skeleton } from './Skeleton';
import { generatePassword } from './PartnerContext';
import { useActivationLink } from './ActivationLinkButton';
import { AccessDialog, DeleteForeverDialog, RowActionsMenu, type RowMenuItem } from './RowActionsMenu';
import { canIssueLinks } from './activation';
import {
  createStpManager,
  deleteStpManager,
  listStpManagers,
  resetStpManagerPassword,
  setStpManagerDisabled,
  type StpManagerRow,
} from './stpManagers';
import styles from './partner.module.css';
import addStyles from './AdminPartners.module.css';

/** Блок администратора StP: менеджеры StP с доступом к обучению и клиентским инструментам. */
export function StpManagersAdmin() {
  const [rows, setRows] = useState<StpManagerRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setRows(await listStpManagers());
      setLoadError(null);
    } catch (ex) {
      setLoadError(ex instanceof Error ? ex.message : 'Не удалось загрузить менеджеров');
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const res = await createStpManager({ login, password, displayName });
      setNotice(
        res.password
          ? `Создан менеджер StP ${res.login} · пароль: ${res.password}`
          : `Создан менеджер StP ${res.login}. Пароля пока нет: откройте «⋯» в строке и выберите «Ссылка для входа».`,
      );
      setLogin('');
      setPassword('');
      setDisplayName('');
      setOpen(false);
      await reload();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    } finally {
      setSaving(false);
    }
  }

  async function onReset(row: StpManagerRow) {
    try {
      const next = await resetStpManagerPassword(row.id, generatePassword());
      setErr(null);
      setNotice(`Новый пароль для ${row.login}: ${next}`);
    } catch (ex) {
      setNotice(null);
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    }
  }

  async function onSetDisabled(row: StpManagerRow, nextDisabled: boolean) {
    try {
      await setStpManagerDisabled(row.id, nextDisabled);
      setErr(null);
      setNotice(nextDisabled ? `Вход ${row.login} отключён. Данные на месте.` : `Вход ${row.login} снова открыт.`);
      await reload();
    } catch (ex) {
      setNotice(null);
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    }
  }

  async function onDelete(row: StpManagerRow) {
    try {
      await deleteStpManager(row.id);
      setNotice(null);
      await reload();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    }
  }

  return (
    <div className={`${styles.card} ${styles.panelCard}`} data-section="stp-managers">
      <div className={addStyles.sectionHead}>
        <h2>Менеджеры StP</h2>
        <Button
          variant={open ? 'secondary' : 'primary'}
          aria-expanded={open}
          aria-controls="admin-add-stp-manager"
          onClick={() => {
            setErr(null);
            setOpen((v) => !v);
          }}
        >
          {open ? 'Скрыть форму' : 'Добавить менеджера'}
        </Button>
      </div>
      <p className={styles.hint}>
        Видят только «Обучение» и «Инструменты». Проектов, комнат, команды и цен партнёров у них нет.
      </p>
      {open ? (
        <div id="admin-add-stp-manager" className={addStyles.addPartnerWrap}>
          <form className={addStyles.addPartnerForm} onSubmit={(e) => void onCreate(e)}>
            <h3>Новый менеджер StP</h3>
            <div className={styles.grid2}>
              <label className={styles.field}>
                Логин
                <input value={login} onChange={(e) => setLogin(e.target.value)} required autoComplete="off" />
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
                Имя
                <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </label>
            </div>
            {canIssueLinks() ? (
              <p className={styles.hint}>
                Пароль можно не задавать: откройте «⋯» в строке и выберите «Ссылка для входа», он придумает пароль сам.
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
        </div>
      ) : null}
      {rows === null && !loadError ? <Skeleton count={2} label="Загрузка менеджеров StP" /> : null}
      {notice ? (
        <p className={styles.flash} role="status">
          {notice}
        </p>
      ) : null}
      {(err && !open) || loadError ? (
        <p className={styles.error} role="alert">
          {loadError || err}
        </p>
      ) : null}
      <div className={styles.table}>
        {(rows || []).map((row) => (
          <ManagerPersonRow
            key={row.id}
            row={row}
            onReset={() => void onReset(row)}
            onSetDisabled={(next) => void onSetDisabled(row, next)}
            onDelete={() => void onDelete(row)}
          />
        ))}
        {rows && !rows.length ? <p className={styles.lead}>Пока нет менеджеров StP</p> : null}
      </div>
    </div>
  );
}

function ManagerPersonRow({
  row,
  onReset,
  onSetDisabled,
  onDelete,
}: {
  row: StpManagerRow;
  onReset: () => void;
  onSetDisabled: (next: boolean) => void;
  onDelete: () => void;
}) {
  const link = useActivationLink(row.id, row.displayName);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const disabled = Boolean(row.loginDisabled);
  const items: Array<RowMenuItem | 'separator'> = [];
  if (link.enabled) {
    items.push({
      id: 'link',
      label: link.busy ? 'Создаём…' : 'Ссылка для входа',
      disabled: link.busy || disabled,
      reason: disabled ? 'Сначала включите вход' : undefined,
      onSelect: () => void link.issue(),
    });
  }
  items.push(
    {
      id: 'password',
      label: 'Новый пароль',
      disabled,
      reason: disabled ? 'Сначала включите вход' : undefined,
      onSelect: onReset,
    },
    'separator',
    {
      id: 'disable',
      label: disabled ? 'Включить вход' : 'Отключить вход',
      hint: disabled ? undefined : 'данные сохранятся, можно вернуть',
      onSelect: () => setAccessOpen(true),
    },
    { id: 'delete', label: 'Удалить', danger: true, onSelect: () => setConfirmDelete(true) },
  );
  return (
    <div className={styles.tableRow} data-stp-manager={row.login}>
      <div>
        <strong>{row.displayName}</strong>
        <div className={styles.hint}>
          {row.login}
                {row.loginDisabled ? ' · вход отключён' : ''}
                {row.pendingActivation ? ' · ждёт активации' : ''}
          {row.lastLogin ? ` · вход ${new Date(row.lastLogin).toLocaleDateString('ru-RU')}` : ''}
        </div>
      </div>
      <div className={styles.rowActions}>
        <RowActionsMenu items={items} />
      </div>
      {link.dialog}
      {accessOpen ? (
        <AccessDialog
          enable={disabled}
          lead={
            disabled
              ? `${row.displayName} снова сможет войти.`
              : `${row.displayName} не сможет войти. Данные сохранятся, доступ можно вернуть.`
          }
          onConfirm={() => {
            setAccessOpen(false);
            onSetDisabled(!disabled);
          }}
          onClose={() => setAccessOpen(false)}
        />
      ) : null}
      {confirmDelete ? (
        <DeleteForeverDialog
          lead={`Менеджер StP ${row.displayName} (${row.login}) будет удалён навсегда. Восстановить нельзя.`}
          offerDisable={!disabled}
          onDisable={() => {
            setConfirmDelete(false);
            onSetDisabled(true);
          }}
          onDelete={() => {
            setConfirmDelete(false);
            onDelete();
          }}
          onClose={() => setConfirmDelete(false)}
        />
      ) : null}
    </div>
  );
}
