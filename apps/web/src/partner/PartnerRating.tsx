import { useEffect, useState } from 'react';
import { formatRub } from '../../../../packages/shared/periodSummary.js';
import { sortPartnerRows, type PartnerRatingCall, type PartnerRatingRow, type PartnerRatingSortKey } from '../../../../packages/shared/partnerRating.js';
import { Skeleton } from './Skeleton';
import { loadPartnerRating, type PartnerRating } from './partnerRating';
import { AnimatedNumber } from '../ui/gsapMotion';
import { Segmented } from '../ui/Segmented';
import { PartnerCityBar } from './PartnerCityBar';
import { filterByCityAndName } from './partnerCityList';
import { usePartnerDirectory } from './usePartnerDirectory';
import styles from './PartnerRating.module.css';

const SORTS: Array<{ key: PartnerRatingSortKey; label: string }> = [
  { key: 'areaM2', label: 'м²' },
  { key: 'sumRub', label: 'Сумма' },
  { key: 'conversionPct', label: 'Конверсия' },
  { key: 'trainedPct', label: 'Обучение' },
  { key: 'lastActivityAt', label: 'Активность' },
  { key: 'name', label: 'Название' },
  { key: 'city', label: 'Город' },
];

function formatArea(value: number): string {
  const text = Number.isInteger(value) ? String(value) : String(value).replace('.', ',');
  return `${text} м²`;
}

function formatPct(value: number | null): string {
  return value == null ? '—' : `${value}%`;
}

function activityText(iso: string | null): string {
  if (!iso) return 'нет данных';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'нет данных';
  return date.toLocaleDateString('ru-RU');
}

function barWidth(value: number | null, max: number): string {
  if (value == null || !(max > 0)) return '0%';
  return `${Math.max(0, Math.min(100, (value / max) * 100))}%`;
}

function Metric({
  label,
  amount,
  format,
  note,
  width,
}: {
  label: string;
  amount: number | null;
  format: (n: number) => string;
  note: string;
  width: string;
}) {
  return (
    <div className={styles.metric}>
      <div className={styles.metricTop}>
        <span className={styles.metricLabel}>{label}</span>
        <span className={styles.metricValue}>
          {amount == null ? '—' : <AnimatedNumber value={amount} format={format} />}
        </span>
      </div>
      <span className={styles.metricNote}>{note}</span>
      <div className={styles.track} aria-hidden="true">
        <div className={styles.fill} style={{ width }} />
      </div>
    </div>
  );
}

function CompanyRow({
  row,
  maxArea,
  maxSum,
  onOpen,
}: {
  row: PartnerRatingRow;
  maxArea: number;
  maxSum: number;
  onOpen: (orgId: string) => void;
}) {
  return (
    <button
      type="button"
      className={styles.row}
      data-partner-row={row.orgId}
      onClick={() => onOpen(row.orgId)}
      aria-label={`Открыть карточку ${row.name}`}
    >
      <span className={styles.who}>
        <strong>{row.name}</strong>
        <span className={styles.meta}>
          {row.city ? `${row.city} · ` : ''}
          активность {activityText(row.lastActivityAt)}
        </span>
      </span>
      <span className={styles.metrics}>
        <Metric label="м²" amount={row.areaM2} format={formatArea} note="договоры и закрытые" width={barWidth(row.areaM2, maxArea)} />
        <Metric label="Сумма" amount={row.sumRub} format={formatRub} note="за период" width={barWidth(row.sumRub, maxSum)} />
        <Metric
          label="Конверсия"
          amount={row.conversionPct}
          format={formatPct}
          note={row.measured ? `${row.contracts} из ${row.measured}` : 'нет замеров'}
          width={barWidth(row.conversionPct, 100)}
        />
        <Metric
          label="Обучение"
          amount={row.trainedPct}
          format={(n) => formatPct(n)}
          note={row.staffTotal != null ? `${row.passed ?? 0} из ${row.staffTotal}` : 'нет данных'}
          width={barWidth(row.trainedPct, 100)}
        />
      </span>
    </button>
  );
}

function CallCard({ call, onOpen }: { call: PartnerRatingCall; onOpen: (orgId: string) => void }) {
  return (
    <button
      type="button"
      className={styles.call}
      data-partner-call={call.orgId}
      onClick={() => onOpen(call.orgId)}
      aria-label={`Открыть карточку ${call.name}`}
    >
      <strong>{call.name}</strong>
      {call.city ? <span className={styles.meta}>{call.city}</span> : null}
      <ul className={styles.reasons}>
        {call.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </button>
  );
}

export function PartnerRating({
  from,
  to,
  onOpenPartner,
}: {
  from: string | null;
  to: string | null;
  onOpenPartner: (orgId: string) => void;
}) {
  const [data, setData] = useState<PartnerRating | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [sortKey, setSortKey] = useState<PartnerRatingSortKey>('areaM2');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    void loadPartnerRating(from, to)
      .then((next) => {
        if (!cancelled) setData(next);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : 'Не удалось загрузить рейтинг. Проверьте соединение.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, attempt]);

  const rows = data?.rows ?? [];
  const dir = usePartnerDirectory(rows, {
    name: (row) => row.name,
    city: (row) => row.city || '',
    columns: [{ key: 'name', kind: 'text', value: (row) => row.name }],
  });
  const sorted = sortPartnerRows(dir.rows, sortKey, sortDir);
  const calls = filterByCityAndName(data?.calls ?? [], dir.city, dir.query, (call) => call.city || '', (call) => call.name);
  const maxArea = Math.max(0, ...rows.map((row) => row.areaM2));
  const maxSum = Math.max(0, ...rows.map((row) => row.sumRub));

  function chooseSort(key: PartnerRatingSortKey) {
    if (key === sortKey) {
      setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    setSortDir(key === 'name' || key === 'city' ? 'asc' : 'desc');
  }

  if (loading && !data) {
    return <Skeleton kind="rows" count={4} label="Загрузка рейтинга партнёров" />;
  }

  if (error) {
    return (
      <div className={styles.errorBox} role="alert">
        <p>{error}</p>
        <button type="button" className={styles.retry} onClick={() => setAttempt((value) => value + 1)}>
          Повторить
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className={styles.root} data-testid="partner-rating">
      <PartnerCityBar
        cities={dir.cities}
        withoutCity={dir.withoutCity}
        city={dir.city}
        onCity={dir.setCity}
        query={dir.query}
        onQuery={dir.setQuery}
      />
      <p className={styles.hint}>
        Метры и сумма — по договорам и закрытым комнатам за период. Конверсия — сколько замеров дошло до договора.
        Обучение и последняя активность — на сегодня. Полоска метров и суммы сравнивает с лидером периода.
      </p>

      <section className={styles.calls} aria-labelledby="partner-calls-title" data-testid="partner-calls">
        <h3 id="partner-calls-title" className={styles.sectionTitle}>
          Кому позвонить
        </h3>
        {calls.length ? (
          <div className={styles.callList}>
            {calls.map((call) => (
              <CallCard key={call.orgId} call={call} onOpen={onOpenPartner} />
            ))}
          </div>
        ) : (
          <p className={styles.quiet}>По этим сигналам звонить сейчас некому.</p>
        )}
      </section>

      <Segmented
        label="Сортировка рейтинга"
        mode="toggle"
        value={sortKey}
        items={SORTS.map((item) => ({
          id: item.key,
          mark: item.key,
          label: item.key === sortKey ? `${item.label}${sortDir === 'asc' ? ' ↑' : ' ↓'}` : item.label,
        }))}
        onChange={(id) => chooseSort(id as PartnerRatingSortKey)}
      />

      {sorted.length ? (
        <div className={styles.list}>
          {sorted.map((row) => (
            <CompanyRow key={row.orgId} row={row} maxArea={maxArea} maxSum={maxSum} onOpen={onOpenPartner} />
          ))}
        </div>
      ) : (
        <p className={styles.quiet}>{rows.length ? 'Ничего не найдено' : 'Партнёров пока нет'}</p>
      )}
    </div>
  );
}
