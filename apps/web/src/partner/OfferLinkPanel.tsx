import { useEffect, useRef, useState } from 'react';
import { PROJECT_STATUS_LABELS, type ProjectStatus } from '../../../../packages/shared/partner';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import {
  ApiError,
  apiCreateOfferLink,
  apiDisableOfferLink,
  apiGetOfferLink,
  hasRemoteApi,
  isApiError,
  type OfferLinkState,
} from './apiClient';
import { copyText } from './ClientLinkPanel';
import { usePartner } from './PartnerContext';
import { canCreateOfferLink, canDisableOfferLink, canMoveOfferProject, formatOfferWhen, offerLinkUrl } from './offerLink';
import styles from './OfferLinkPanel.module.css';

function failureText(err: unknown): string {
  if (isApiError(err) && err instanceof ApiError) {
    if (err.status === 0) return 'Нет сети. Повторите, когда появится связь.';
    if (err.message) return err.message;
  }
  return 'Не удалось получить ссылку. Повторите чуть позже.';
}

/**
 * Ссылка на коммерческое предложение в документах проекта.
 * Согласие клиента само этап не двигает: в кабинете после предложения сразу монтаж,
 * а у клиента между ними ещё договор. Здесь кнопка перевода на следующий этап.
 */
export function OfferLinkPanel({ projectId }: { projectId: string }) {
  const { user, updateProject } = usePartner();
  const [link, setLink] = useState<OfferLinkState | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState<'issue' | 'off' | 'move' | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const noteTimer = useRef(0);

  useEffect(() => () => window.clearTimeout(noteTimer.current), []);

  useEffect(() => {
    if (!hasRemoteApi()) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    apiGetOfferLink(projectId)
      .then((next) => {
        if (alive) setLink(next);
      })
      .catch((err: unknown) => {
        if (alive) setError(failureText(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [projectId]);

  if (!hasRemoteApi()) return null;

  const url = link?.enabled && link.token ? offerLinkUrl(link.token) : '';
  const canCreate = canCreateOfferLink(user?.role);
  const canDisable = canDisableOfferLink(user?.role);
  const canMove = canMoveOfferProject(user?.role) && Boolean(link?.suggestStatus);

  function flash(text: string) {
    setNote(text);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(''), 2600);
  }

  async function issue(renew = false) {
    setBusy('issue');
    setError('');
    try {
      setLink(await apiCreateOfferLink(projectId, renew));
    } catch (err) {
      setError(failureText(err));
    } finally {
      setBusy(null);
    }
  }

  async function disable() {
    setBusy('off');
    try {
      setLink(await apiDisableOfferLink(projectId));
      setConfirmOff(false);
    } catch (err) {
      setConfirmOff(false);
      setError(failureText(err));
    } finally {
      setBusy(null);
    }
  }

  async function move() {
    if (!link?.suggestStatus) return;
    setBusy('move');
    setError('');
    try {
      await updateProject(projectId, { status: link.suggestStatus });
      setLink(await apiGetOfferLink(projectId));
      flash('Этап проекта обновлён');
    } catch (err) {
      setError(failureText(err));
    } finally {
      setBusy(null);
    }
  }

  const opened = link?.openedAt ? `Клиент открыл предложение ${formatOfferWhen(link.openedAt)}.` : 'Клиент ещё не открывал предложение.';
  const decision =
    link?.decision === 'accepted'
      ? `Клиент согласен${link.decisionAt ? ` ${formatOfferWhen(link.decisionAt)}` : ''}.`
      : link?.decision === 'question'
        ? `Вопрос клиента${link.decisionAt ? ` ${formatOfferWhen(link.decisionAt)}` : ''}: ${link.comment}`
        : 'Клиент ещё не ответил.';
  const nextLabel = link?.suggestStatus ? PROJECT_STATUS_LABELS[link.suggestStatus as ProjectStatus] : '';

  return (
    <section className={styles.panel} aria-label="Ссылка для клиента" data-testid="offer-link-panel">
      <h3>Ссылка для клиента</h3>
      <p className={styles.lead}>
        Клиент откроет коммерческое предложение без регистрации: комнаты, сумму и эффект. Заметки и сотрудники на странице не показываются.
      </p>
      {loading ? <p className={styles.status}>Загружаем ссылку…</p> : null}
      {link?.enabled && url ? (
        <>
          <div className={styles.row}>
            <input
              ref={inputRef}
              className={styles.input}
              readOnly
              value={url}
              aria-label="Ссылка для клиента"
              data-testid="offer-link-url"
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              variant="secondary"
              onClick={() => {
                void copyText(url).then((ok) => {
                  if (!ok) inputRef.current?.select();
                  flash(ok ? 'Ссылка скопирована' : 'Выделите ссылку и скопируйте её вручную');
                });
              }}
              data-testid="offer-link-copy"
            >
              Скопировать
            </Button>
          </div>
          {canCreate ? (
            <div className={styles.row}>
              <Button variant="ghost" loading={busy === 'issue'} onClick={() => void issue(false)}>
                Обновить
              </Button>
              {canDisable ? (
                <Button variant="ghost" onClick={() => setConfirmOff(true)} data-testid="offer-link-disable">
                  Отключить ссылку
                </Button>
              ) : null}
            </div>
          ) : null}
          <p className={styles.hint}>Если сметы изменились, нажмите «Обновить»: клиент увидит новую сумму, адрес ссылки останется прежним.</p>
        </>
      ) : null}
      {link && !link.enabled ? (
        <>
          <p className={styles.status} data-testid="offer-link-off">
            {link.disabled ? 'Ссылка отключена. Прежний адрес больше не открывается.' : 'Ссылки ещё нет.'}
          </p>
          {canCreate && !link.disabled ? (
            <div className={styles.row}>
              <Button loading={busy === 'issue'} onClick={() => void issue(false)} data-testid="offer-link-issue">
                Выдать ссылку
              </Button>
            </div>
          ) : null}
          {canDisable && link.disabled ? (
            <div className={styles.row}>
              <Button variant="secondary" loading={busy === 'issue'} onClick={() => void issue(true)} data-testid="offer-link-renew">
                Выдать новую ссылку
              </Button>
            </div>
          ) : null}
          {canCreate && link.disabled && !canDisable ? <p className={styles.hint}>Новую ссылку выдаёт владелец или менеджер.</p> : null}
        </>
      ) : null}
      {link ? (
        <p className={styles.status} data-testid="offer-link-status">
          {opened} {decision}
        </p>
      ) : null}
      {canMove && nextLabel ? (
        <>
          <div className={styles.row}>
            <Button loading={busy === 'move'} onClick={() => void move()} data-testid="offer-link-move">
              {`Перевести на «${nextLabel}»`}
            </Button>
          </div>
          <p className={styles.hint}>Согласие само этап не меняет. Подтвердите следующий шаг, когда будете готовы.</p>
        </>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <p className={styles.hint} role="status" aria-live="polite">
        {note}
      </p>
      <ConfirmDialog
        open={confirmOff}
        title="Отключить ссылку?"
        message="Клиент больше не откроет предложение по этому адресу. Позже можно выдать новую ссылку."
        confirmLabel="Отключить"
        busy={busy === 'off'}
        onConfirm={() => void disable()}
        onCancel={() => setConfirmOff(false)}
      />
    </section>
  );
}
