import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/Button';
import { PasswordInput } from '../ui/PasswordInput';
import { Skeleton } from './Skeleton';
import { generatePassword } from './PartnerContext';
import { useActivationLink } from './ActivationLinkButton';
import { AccessDialog, DeleteForeverDialog, RowActionsMenu, type RowMenuItem } from './RowActionsMenu';
import { canIssueLinks } from './activation';
import {
  createStpAdmin,
  deleteStpAdmin,
  listStpAdmins,
  resetStpAdminPassword,
  setStpAdminDisabled,
  type StpAdminRow,
} from './stpAdmins';
import styles from './partner.module.css';
import addStyles from './AdminPartners.module.css';

/** Блок администратора StP: список и добавление других администраторов сети. */
export function StpAdminsAdmin() {
  const [rows, setRows] = useState<StpAdminRow[] | null>(null);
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
      setRows(await listStpAdmins());
      setLoadError(null);
    } catch (ex) {
      setLoadError(ex instanceof Error ? ex.message : 'Не удалось загрузить администраторов');
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const activeCount = (rows || []).filter((row) => !row.loginDisabled).length;

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const res = await createStpAdmin({ login, password, displayName });
      setNotice(
        res.password
          ? `Создан администратор ${res.login} · временный пароль: ${res.password}`
          : `Создан администратор ${res.login}. Пароля пока нет: откройте «⋯» в строке и выберите «Ссылка для входа».`,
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

  async function onReset(row: StpAdminRow) {
    try {
      const next = await resetStpAdminPassword(row.id, generatePassword());
      setErr(null);
      setNotice(`Новый пароль для ${row.login}: ${next}`);
    } catch (ex) {
      setNotice(null);
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    }
  }

  async function applyToggle(row: StpAdminRow, nextDisabled: boolean) {
    try {
      await setStpAdminDisabled(row.id, nextDisabled);
      setNotice(null);
      setErr(null);
      await reload();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    }
  }

  async function onDelete(row: StpAdminRow) {
    try {
      await deleteStpAdmin(row.id);
      setNotice(null);
      setErr(null);
      await reload();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Ошибка');
    }
  }

  return (
    <div className={`${styles.card} ${styles.panelCard}`} data-section="stp-admins">
      <div className={addStyles.sectionHead}>
        <h2>Администраторы StP</h2>
        <Button
          variant={open ? 'secondary' : 'primary'}
          aria-expanded={open}
          aria-controls="admin-add-stp-admin"
          onClick={() => {
            setErr(null);
            setOpen((v) => !v);
          }}
        >
          {open ? 'Скрыть форму' : 'Добавить администратора'}
        </Button>
      </div>
      <p className={styles.hint}>
        Полный доступ ко всей сети. Заведите минимум двух человек: если один потеряет пароль, второй сможет
        восстановить доступ. Себя и последнего оставшегося администратора удалить или отключить нельзя.
      </p>
      {open ? (
        <div id="admin-add-stp-admin" className={addStyles.addPartnerWrap}>
          <form className={addStyles.addPartnerForm} onSubmit={(e) => void onCreate(e)}>
            <h3>Новый администратор</h3>
            <div className={styles.grid2}>
              <label className={styles.field}>
                Логин
                <input value={login} onChange={(e) => setLogin(e.target.value)} required autoComplete="off" />
              </label>
              <label className={styles.field}>
                Временный пароль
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
      {rows === null && !loadError ? <Skeleton count={2} label="Загрузка администраторов StP" /> : null}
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
          <AdminPersonRow
            key={row.id}
            row={row}
            activeCount={activeCount}
            onReset={() => void onReset(row)}
            onSetDisabled={(next) => void applyToggle(row, next)}
            onDelete={() => void onDelete(row)}
          />
        ))}
        {rows && !rows.length ? <p className={styles.lead}>Пока нет администраторов</p> : null}
      </div>
    </div>
  );
}

function AdminPersonRow({
  row,
  activeCount,
  onReset,
  onSetDisabled,
  onDelete,
}: {
  row: StpAdminRow;
  activeCount: number;
  onReset: () => void;
  onSetDisabled: (next: boolean) => void;
  onDelete: () => void;
}) {
  const self = Boolean(row.isSelf);
  const lastActive = !row.loginDisabled && activeCount <= 1;
  const link = useActivationLink(row.id, row.displayName);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const deleteReason = self
    ? 'Нельзя удалить себя'
    : lastActive
      ? 'Нельзя удалить последнего администратора'
      : undefined;
  const disableReason = row.loginDisabled
    ? undefined
    : self
      ? 'Нельзя отключить себя'
      : lastActive
        ? 'Нельзя отключить последнего администратора'
        : undefined;
  const items: Array<RowMenuItem | 'separator'> = [];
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
      disabled: Boolean(row.loginDisabled),
      reason: row.loginDisabled ? 'Сначала включите вход' : undefined,
      onSelect: onReset,
    },
    'separator',
    {
      id: 'disable',
      label: row.loginDisabled ? 'Включить вход' : 'Отключить вход',
      hint: row.loginDisabled ? undefined : 'данные сохранятся, можно вернуть',
      disabled: Boolean(disableReason),
      reason: disableReason,
      onSelect: () => setAccessOpen(true),
    },
    {
      id: 'delete',
      label: 'Удалить',
      danger: true,
      disabled: Boolean(deleteReason),
      reason: deleteReason,
      onSelect: () => setConfirmDelete(true),
    },
  );
  return (
    <div className={styles.tableRow} data-stp-admin={row.login}>
      <div>
        <strong>{row.displayName}</strong>
        <div className={styles.hint}>
          {row.login}
          {self ? ' · это вы' : ''}
          {row.loginDisabled ? ' · вход отключён' : ''}
          {row.pendingActivation ? ' · ждёт активации' : ''}
          {row.createdAt ? ` · создан ${new Date(row.createdAt).toLocaleDateString('ru-RU')}` : ''}
          {row.lastLogin ? ` · вход ${new Date(row.lastLogin).toLocaleDateString('ru-RU')}` : ''}
        </div>
      </div>
      <div className={styles.rowActions}>
        <RowActionsMenu items={items} />
      </div>
      {link.dialog}
      {accessOpen ? (
        <AccessDialog
          enable={Boolean(row.loginDisabled)}
          lead={
            row.loginDisabled
              ? `${row.displayName} снова сможет войти.`
              : `${row.displayName} не сможет войти. Данные сохранятся, доступ можно вернуть.`
          }
          onConfirm={() => {
            setAccessOpen(false);
            onSetDisabled(!row.loginDisabled);
          }}
          onClose={() => setAccessOpen(false)}
        />
      ) : null}
      {confirmDelete ? (
        <DeleteForeverDialog
          lead={`Администратор ${row.displayName} (${row.login}) будет удалён навсегда. Восстановить нельзя.`}
          offerDisable={!disableReason && !row.loginDisabled}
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
