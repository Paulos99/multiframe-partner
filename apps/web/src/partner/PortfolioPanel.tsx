import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  apiListPortfolio,
  apiListPortfolioShow,
  apiPatchPortfolio,
  type PortfolioCard,
  type PortfolioPhoto,
  type PortfolioShowCard,
} from './apiClient';
import { PhotoCompare } from './photos/PhotoCompare';
import { navigateCompany, navigateHash, portfolioShowing } from './projectRoute';
import { Skeleton } from './Skeleton';
import styles from './PortfolioPanel.module.css';

function formatArea(area: number | null): string {
  if (typeof area !== 'number' || !Number.isFinite(area) || area <= 0) return '';
  const rounded = Math.round(area * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
  return `${text} м²`;
}

function factLine(parts: Array<string | null | undefined>): string {
  return parts.filter((part) => part && part.trim()).join(' · ');
}

/** Тип помещения не повторяем, если он уже совпадает с названием комнаты. */
function typeBeside(roomName: string, roomTypeLabel: string): string {
  const name = roomName.trim().toLocaleLowerCase('ru');
  const type = roomTypeLabel.trim();
  if (!type || type.toLocaleLowerCase('ru') === name) return '';
  return type;
}

function sidePhoto(photos: readonly PortfolioPhoto[], coverId: string | null, edge: 'first' | 'last'): PortfolioPhoto | null {
  if (coverId) {
    const chosen = photos.find((photo) => photo.id === coverId);
    if (chosen) return chosen;
  }
  if (!photos.length) return null;
  return edge === 'first' ? photos[0] : photos[photos.length - 1];
}

function readShow(): string | null {
  return typeof window === 'undefined' ? null : portfolioShowing(window.location.hash);
}

/** Вкладка «Портфолио»: карточки завершённых комнат и полноэкранный показ клиенту. */
export function PortfolioPanel() {
  const [items, setItems] = useState<PortfolioCard[] | null>(null);
  const [error, setError] = useState('');
  const [showId, setShowId] = useState<string | null>(readShow);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await apiListPortfolio(signal);
      if (signal?.aborted) return;
      setItems(next);
      setError('');
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : 'Не удалось открыть портфолио');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const sync = () => setShowId(readShow());
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  const visible = (items || []).filter((item) => !item.hidden).length;

  function openShow(roomId?: string) {
    const hash = roomId ? `#company/portfolio/show/${encodeURIComponent(roomId)}` : '#company/portfolio/show';
    navigateHash(hash, 'push');
  }

  async function save(item: PortfolioCard, body: { hidden?: boolean; coverPhotoId?: string | null }) {
    setError('');
    try {
      const next = await apiPatchPortfolio(item.id, body);
      setItems((current) => (current || []).map((row) => (row.id === next.id ? next : row)));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить');
    }
  }

  return (
    <div className={styles.wrap} data-testid="portfolio-panel">
      <div className={styles.toolbar}>
        <p className={styles.lead}>Завершённые комнаты с фото «до» и «после». Показ клиенту — без цен и личных данных.</p>
        <button type="button" className={styles.primary} data-testid="portfolio-show" disabled={!visible} onClick={() => openShow()}>
          Показать клиенту
        </button>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {items === null ? <Skeleton kind="cards" count={2} label="Загрузка портфолио" /> : null}
      {items && items.length === 0 ? (
        <p className={styles.empty} data-testid="portfolio-empty">
          Пока нет завершённых комнат с фото «до» и «после».
        </p>
      ) : null}
      {items && items.length > 0 ? (
        <ul className={styles.grid}>
          {items.map((item) => (
            <li key={item.id}>
              <PortfolioCardView item={item} onOpen={() => openShow(item.id)} onSave={(body) => save(item, body)} />
            </li>
          ))}
        </ul>
      ) : null}
      {showId !== null ? (
        <ClientShow
          startId={showId}
          onClose={() => navigateCompany('portfolio', 'replace')}
          onPick={(roomId) => navigateHash(`#company/portfolio/show/${encodeURIComponent(roomId)}`, 'replace')}
        />
      ) : null}
    </div>
  );
}

function PortfolioCardView({
  item,
  onOpen,
  onSave,
}: {
  item: PortfolioCard;
  onOpen: () => void;
  onSave: (body: { hidden?: boolean; coverPhotoId?: string | null }) => void;
}) {
  const [coverOpen, setCoverOpen] = useState(false);
  const before = sidePhoto(item.before, item.coverPhotoId, 'first');
  const after = sidePhoto(item.after, item.coverPhotoId, 'last');
  const title = factLine([item.projectName, item.roomName]) || item.roomName || 'Комната';
  const facts = factLine([formatArea(item.areaM2), typeBeside(item.roomName, item.roomTypeLabel), item.city]);
  const shots = [...item.before, ...item.after];

  return (
    <article className={styles.card} data-testid="portfolio-card" data-room-id={item.id} data-hidden={item.hidden ? 'true' : 'false'}>
      <button type="button" className={styles.pair} onClick={onOpen} disabled={item.hidden} aria-label={`Показать клиенту: ${title}`}>
        <Shot photo={before} label="До" cover={Boolean(before && before.id === item.coverPhotoId)} testId="portfolio-before" />
        <Shot photo={after} label="После" cover={Boolean(after && after.id === item.coverPhotoId)} testId="portfolio-after" />
      </button>
      <div className={styles.body}>
        <div className={styles.titleRow}>
          <h2 className={styles.title}>{title}</h2>
          {item.hidden ? <span className={styles.badge}>Скрыто</span> : null}
        </div>
        {facts ? <p className={styles.meta}>{facts}</p> : null}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.ghost}
            data-testid="portfolio-hide"
            aria-pressed={item.hidden}
            onClick={() => onSave({ hidden: !item.hidden })}
          >
            {item.hidden ? 'Вернуть' : 'Скрыть'}
          </button>
          <button
            type="button"
            className={styles.ghost}
            data-testid="portfolio-cover"
            aria-expanded={coverOpen}
            onClick={() => setCoverOpen((open) => !open)}
          >
            Обложка
          </button>
        </div>
        {coverOpen ? (
          <div className={styles.covers} role="group" aria-label={`Обложка: ${title}`}>
            {shots.map((photo, index) => (
              <button
                key={photo.id}
                type="button"
                className={photo.id === item.coverPhotoId ? styles.coverOn : styles.cover}
                data-testid="portfolio-cover-option"
                aria-pressed={photo.id === item.coverPhotoId}
                aria-label={`${photo.stage === 'before' ? 'До' : 'После'}, снимок ${index + 1}`}
                onClick={() => onSave({ coverPhotoId: photo.id })}
              >
                <img src={photo.thumbUrl} alt="" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function Shot({
  photo,
  label,
  cover,
  testId,
}: {
  photo: PortfolioPhoto | null;
  label: string;
  cover: boolean;
  testId: string;
}) {
  return (
    <span className={styles.shot} data-cover={cover ? 'true' : 'false'}>
      {photo ? <img src={photo.thumbUrl} alt="" data-testid={testId} /> : <span className={styles.missing} data-testid={testId} />}
      <span className={styles.tag}>{label}</span>
    </span>
  );
}

function ClientShow({
  startId,
  onClose,
  onPick,
}: {
  startId: string;
  onClose: () => void;
  onPick: (roomId: string) => void;
}) {
  const [items, setItems] = useState<PortfolioShowCard[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    apiListPortfolioShow(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setItems(next);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Не удалось открыть показ');
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const root = document.getElementById('root');
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    root?.setAttribute('inert', '');
    return () => {
      document.body.style.overflow = prev;
      root?.removeAttribute('inert');
    };
  }, []);

  const found = items?.findIndex((row) => row.id === startId) ?? -1;
  const index = found >= 0 ? found : 0;
  const item = items && items.length > 0 ? items[index] : null;
  const total = items?.length ?? 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (!items?.length || event.target instanceof HTMLInputElement) return;
      if (event.key === 'ArrowRight') onPick(items[(index + 1) % items.length].id);
      if (event.key === 'ArrowLeft') onPick(items[(index - 1 + items.length) % items.length].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, items, onClose, onPick]);

  const facts = item ? factLine([formatArea(item.areaM2), typeBeside(item.roomName, item.roomTypeLabel), item.city]) : '';
  const dialog = (
    <div className={styles.client} role="dialog" aria-modal="true" aria-label="Показ клиенту" data-testid="portfolio-client">
      <header className={styles.clientTop}>
        <div className={styles.clientHead}>
          <p className={styles.clientKicker}>Портфолио</p>
          <h2 className={styles.clientTitle}>{item ? item.title : 'Показ клиенту'}</h2>
          {item && item.roomName !== item.title ? <p className={styles.clientRoom}>{item.roomName}</p> : null}
          {facts ? <p className={styles.clientFacts}>{facts}</p> : null}
        </div>
        <button type="button" className={styles.clientClose} data-testid="portfolio-client-close" onClick={onClose} autoFocus>
          Закрыть
        </button>
      </header>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.clientStage}>
        {items === null && !error ? <p className={styles.clientWait}>Загрузка…</p> : null}
        {items && items.length === 0 ? <p className={styles.clientWait}>Нет комнат для показа. Скрытые сюда не попадают.</p> : null}
        {item ? <PhotoCompare befores={item.before} afters={item.after} /> : null}
      </div>
      <footer className={styles.clientNav}>
        <button
          type="button"
          className={styles.ghost}
          data-testid="portfolio-client-prev"
          disabled={!items || items.length < 2}
          onClick={() => items && onPick(items[(index - 1 + items.length) % items.length].id)}
        >
          Назад
        </button>
        <p className={styles.counter}>{total ? `${index + 1} из ${total}` : ''}</p>
        <button
          type="button"
          className={styles.ghost}
          data-testid="portfolio-client-next"
          disabled={!items || items.length < 2}
          onClick={() => items && onPick(items[(index + 1) % items.length].id)}
        >
          Дальше
        </button>
      </footer>
    </div>
  );

  return createPortal(dialog, document.body);
}
