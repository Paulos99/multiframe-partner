import { useEffect, type ReactNode } from 'react';
import pill from './SlidingPill.module.css';
import { useSlidingPill } from './useSlidingPill';
import styles from './Segmented.module.css';

export type SegmentedItem = {
  id: string;
  label: ReactNode;
  /** Доп. признак для проверок, например ключ сортировки. */
  mark?: string;
};

/**
 * Сегмент-переключатель: пункты в одной капсуле, выбранный подсвечивает
 * скользящая подложка. На узком экране ряд переносится, пункты не растягиваются в плитки.
 */
export function Segmented({
  label,
  value,
  items,
  onChange,
  mode = 'toggle',
}: {
  label: string;
  value: string;
  items: ReadonlyArray<SegmentedItem>;
  onChange: (id: string) => void;
  /** tab — вкладки (aria-selected), toggle — фильтр (aria-pressed). */
  mode?: 'tab' | 'toggle';
}) {
  const watch = items.map((item) => `${item.id}:${typeof item.label === 'string' ? item.label : ''}`).join('|');
  const { boxRef, pillRef } = useSlidingPill(value, watch);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const el = box.querySelector<HTMLElement>('[aria-selected="true"],[aria-pressed="true"]');
    if (!el) return;
    const reduce =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const left = el.offsetLeft;
    const right = left + el.offsetWidth;
    const viewLeft = box.scrollLeft;
    const viewRight = viewLeft + box.clientWidth;
    let next = viewLeft;
    if (left < viewLeft + 4) next = Math.max(0, left - 4);
    else if (right > viewRight - 4) next = right - box.clientWidth + 4;
    if (Math.abs(next - viewLeft) > 1) box.scrollTo({ left: next, behavior: reduce ? 'auto' : 'smooth' });
  }, [value, watch, boxRef]);

  return (
    <div
      ref={boxRef}
      className={styles.track}
      role={mode === 'tab' ? 'tablist' : 'group'}
      aria-label={label}
    >
      <span ref={pillRef} className={`${pill.pill} ${styles.indicator}`} aria-hidden="true" />
      {items.map((item) => {
        const on = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            className={on ? styles.itemOn : styles.item}
            role={mode === 'tab' ? 'tab' : undefined}
            aria-selected={mode === 'tab' ? on : undefined}
            aria-pressed={mode === 'toggle' ? on : undefined}
            data-sort={item.mark}
            onClick={() => onChange(item.id)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
