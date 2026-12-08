import { useId } from 'react';
import type { CityOption, SortState } from './partnerCityList';
import styles from './PartnerCityBar.module.css';

export function PartnerCityBar({
  cities,
  city,
  onCity,
  query,
  onQuery,
  sort,
  sortColumns,
  onSort,
  sortPlacement = 'mobile',
}: {
  cities: readonly CityOption[];
  city: string;
  onCity: (city: string) => void;
  query: string;
  onQuery: (query: string) => void;
  sort?: SortState | null;
  sortColumns?: readonly { key: string; label: string }[];
  onSort?: (key: string) => void;
  /** На таблице сортировка в заголовках, список на телефоне — в этом поле. В «Кабинетах» поле видно всегда. */
  sortPlacement?: 'mobile' | 'always';
}) {
  const cityId = useId();
  const queryId = useId();
  const sortId = useId();
  const showSort = Boolean(sortColumns?.length && onSort);
  return (
    <div className={styles.bar} data-testid="partner-city-bar">
      <label className={styles.field} htmlFor={cityId}>
        Город
        <select id={cityId} data-testid="partner-city-filter" value={city} onChange={(event) => onCity(event.target.value)}>
          <option value="">Все города</option>
          {cities.map((option) => (
            <option key={option.name} value={option.name}>
              {option.name} ({option.count})
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field} htmlFor={queryId}>
        Название
        <input
          id={queryId}
          data-testid="partner-name-search"
          value={query}
          placeholder="Поиск по названию"
          onChange={(event) => onQuery(event.target.value)}
        />
      </label>
      {showSort ? (
        <label className={`${styles.field} ${sortPlacement === 'always' ? styles.sortAlways : styles.sortMobile}`} htmlFor={sortId}>
          Сортировка
          <span className={styles.sortRow}>
            <select
              id={sortId}
              value={sort?.key || ''}
              onChange={(event) => onSort?.(event.target.value)}
            >
              <option value="">Как в списке</option>
              {sortColumns!.map((column) => (
                <option key={column.key} value={column.key}>
                  {column.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={styles.dirBtn}
              disabled={!sort}
              aria-label={sort?.dir === 'desc' ? 'По убыванию' : 'По возрастанию'}
              onClick={() => sort && onSort?.(sort.key)}
            >
              {sort?.dir === 'desc' ? '↓' : '↑'}
            </button>
          </span>
        </label>
      ) : null}
    </div>
  );
}

export function SortableTh({
  label,
  column,
  sort,
  onSort,
}: {
  label: string;
  column: string;
  sort: SortState | null;
  onSort: (key: string) => void;
}) {
  const active = sort?.key === column;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={styles.sortBtn} onClick={() => onSort(column)}>
        {label}
        {active ? <span aria-hidden="true">{sort.dir === 'asc' ? ' ↑' : ' ↓'}</span> : null}
      </button>
    </th>
  );
}
