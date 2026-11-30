import { useEffect, useState } from 'react';
import { Header } from '../../app-shell/Header';
import { applyStoredTheme } from '../../app-shell/theme';
import { ApiError, apiDecideOffer, apiPublicOffer, hasRemoteApi, isApiError, type PublicOffer } from '../../partner/apiClient';
import { classLabel, kpModelFromOffer } from '../../partner/kp/kpModel';
import { openPdfBlob } from '../../partner/demoDocuments';
import { renderKpPdf } from '../../partner/kp/kpPdf';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../partner/Skeleton';
import styles from './ClientOfferPage.module.css';

const SITE_URL = 'https://stp-multiframe.ru';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; offer: PublicOffer }
  | { kind: 'gone' }
  | { kind: 'failed'; text: string };

function rub(value: number): string {
  return `${Math.round(value).toLocaleString('ru-RU')} ₽`;
}

function area(value: number): string {
  return `${Number.isInteger(value) ? value : value.toLocaleString('ru-RU')} м²`;
}

function failureText(err: unknown): string {
  if (isApiError(err) && err instanceof ApiError) {
    if (err.status === 429) return 'Слишком часто. Подождите немного и обновите страницу.';
    if (err.status === 0) return 'Проверьте связь и обновите страницу.';
    if (err.message) return err.message;
  }
  return 'Не удалось открыть предложение. Обновите страницу.';
}

function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    const prevTitle = document.title;
    document.title = 'Коммерческое предложение · MultiFrame';
    return () => {
      meta.remove();
      document.title = prevTitle;
    };
  }, []);
}

/**
 * Страница клиента по ссылке #/k/<токен>: коммерческое предложение без входа.
 * Данные приходят белым списком с сервера: комнат, суммы и эффекта достаточно, внутренних полей нет.
 */
export function ClientOfferPage({ token }: { token: string | null }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<'pdf' | 'accepted' | 'question' | null>(null);
  const [error, setError] = useState('');
  useNoIndex();
  useEffect(() => {
    applyStoredTheme();
  }, []);

  useEffect(() => {
    if (!token || !hasRemoteApi()) {
      setState(token ? { kind: 'failed', text: 'Не удалось открыть предложение. Обновите страницу.' } : { kind: 'gone' });
      return;
    }
    const ctrl = new AbortController();
    setState({ kind: 'loading' });
    apiPublicOffer(token, ctrl.signal)
      .then((offer) => setState({ kind: 'ready', offer }))
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setState(isApiError(err) && err.status === 404 ? { kind: 'gone' } : { kind: 'failed', text: failureText(err) });
      });
    return () => ctrl.abort();
  }, [token]);

  async function onPdf(offer: PublicOffer) {
    setBusy('pdf');
    setError('');
    try {
      const file = await renderKpPdf(kpModelFromOffer(offer.model), { compact: true });
      openPdfBlob(file.blob, file.filename, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось собрать PDF');
    } finally {
      setBusy(null);
    }
  }

  async function onDecide(decision: 'accepted' | 'question') {
    if (!token) return;
    const text = comment.trim();
    if (decision === 'question' && text.length < 2) {
      setError('Напишите вопрос');
      return;
    }
    setBusy(decision);
    setError('');
    try {
      const offer = await apiDecideOffer(token, decision === 'question' ? { decision, comment: text } : { decision });
      setState({ kind: 'ready', offer });
      setAsking(false);
    } catch (err) {
      setError(failureText(err));
    } finally {
      setBusy(null);
    }
  }

  let body;
  if (state.kind === 'loading') {
    body = <Skeleton kind="page" count={3} label="Загружаем предложение" />;
  } else if (state.kind === 'gone') {
    body = (
      <section className={styles.card} role="status" data-testid="offer-unavailable">
        <h1>Ссылка недоступна</h1>
        <p className={styles.intro}>Возможно, её отключили или адрес скопирован не полностью. Попросите прислать новую.</p>
      </section>
    );
  } else if (state.kind === 'failed') {
    body = (
      <section className={styles.card} role="alert">
        <h1>Не удалось открыть предложение</h1>
        <p className={styles.intro}>{state.text}</p>
      </section>
    );
  } else {
    const offer = state.offer;
    const model = offer.model;
    const effect = kpModelFromOffer(model).effect;
    const at = offer.stages.findIndex((step) => step.id === offer.stage);
    const agreed = offer.decision === 'accepted';
    body = (
      <>
        <section className={styles.card}>
          <h1>Коммерческое предложение</h1>
          <p className={styles.who}>
            {model.clientName}
            {model.address ? ` · ${model.address}` : ''}
          </p>
          <p className={styles.intro}>Комнаты, сумма и ожидаемый эффект. Входить никуда не нужно.</p>
        </section>

        <section className={styles.card} aria-label="Статус объекта">
          <h2>Статус объекта</h2>
          <ol className={styles.steps}>
            {offer.stages.map((step, index) => (
              <li
                key={step.id}
                className={styles.step}
                data-state={index < at ? 'done' : index === at ? 'current' : 'todo'}
                aria-current={index === at ? 'step' : undefined}
                data-testid={index === at ? 'offer-stage' : undefined}
              >
                {step.label}
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.card} aria-label="Эффект">
          <h2>Эффект</h2>
          {effect ? (
            <div className={styles.effect}>
              <article>
                <span className={styles.kicker}>Сейчас</span>
                <p className={styles.cls}>«{classLabel(effect.classBefore)}»</p>
              </article>
              <article>
                <span className={styles.kicker}>С MultiFrame</span>
                <p className={styles.cls}>«{classLabel(effect.classAfter)}»</p>
                <p className={styles.pct}>Ударный шум тише примерно на {effect.impactPct}%</p>
                <p className={styles.pct}>Воздушный шум тише примерно на {effect.airPct}%</p>
                <p className={styles.pct}>Эха меньше примерно на {effect.echoPct}%</p>
                <p className={styles.note}>Цифры ориентировочные.</p>
              </article>
            </div>
          ) : (
            <p className={styles.note}>Эффект появится, когда по комнате будет результат.</p>
          )}
        </section>

        <section className={styles.card} aria-label="Комнаты">
          <h2>Комнаты</h2>
          <ul className={styles.rooms}>
            {model.rooms.map((room) => (
              <li key={room.id} className={styles.room} data-testid="offer-room">
                <span>
                  <strong>{room.title}</strong>
                  <span>
                    {area(room.areaM2)} · {room.panels} шт.
                  </span>
                </span>
                <span className={styles.money}>{rub(room.subtotal)}</span>
              </li>
            ))}
          </ul>
          <div className={styles.total}>
            <span>Итого</span>
            <strong data-testid="offer-total">{rub(model.totals.total)}</strong>
          </div>
        </section>

        <section className={styles.card}>
          <div className={styles.actions}>
            <Button onClick={() => void onPdf(offer)} loading={busy === 'pdf'} data-testid="offer-download">
              Скачать PDF
            </Button>
            {agreed ? null : (
              <Button variant="secondary" onClick={() => void onDecide('accepted')} loading={busy === 'accepted'} data-testid="offer-agree">
                Согласен
              </Button>
            )}
            {agreed ? null : (
              <Button variant="ghost" onClick={() => setAsking((open) => !open)} aria-expanded={asking} data-testid="offer-question">
                Есть вопрос
              </Button>
            )}
          </div>
          {agreed ? (
            <p className={styles.note} role="status" data-testid="offer-agreed">
              Спасибо. Мы свяжемся с вами по этому предложению.
            </p>
          ) : null}
          {offer.decision === 'question' && offer.comment ? (
            <p className={styles.note} role="status">
              Ваш вопрос: {offer.comment}
            </p>
          ) : null}
          {asking && !agreed ? (
            <form
              className={styles.question}
              onSubmit={(event) => {
                event.preventDefault();
                void onDecide('question');
              }}
            >
              <label htmlFor="offer-comment">Вопрос</label>
              <textarea
                id="offer-comment"
                maxLength={400}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                data-testid="offer-question-text"
              />
              <Button type="submit" loading={busy === 'question'} data-testid="offer-question-send">
                Отправить
              </Button>
            </form>
          ) : null}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {model.companyName || model.manager?.name ? (
            <p className={styles.contact}>
              {[model.companyName, model.manager?.name, model.manager?.phone].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </section>
        <a className={styles.site} href={SITE_URL} rel="noopener noreferrer">
          Сайт MultiFrame
        </a>
      </>
    );
  }

  return (
    <div className={styles.page} data-testid="offer-client-page">
      <Header />
      <main className={styles.main}>{body}</main>
    </div>
  );
}
