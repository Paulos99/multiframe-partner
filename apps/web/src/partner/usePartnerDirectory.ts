import { useState, useSyncExternalStore } from 'react';
import {
  cityCatalog,
  filterByCityAndName,
  sortRows,
  type SortColumn,
  type SortState,
} from './partnerCityList';

const CITY_KEY = 'mfp.analytics.city';

function readStoredCity(): string {
  try {
    return sessionStorage.getItem(CITY_KEY) || '';
  } catch {
    return '';
  }
}

let cityNow = readStoredCity();
const listeners = new Set<() => void>();

function subscribeCity(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAnalyticsCity(next: string): void {
  const value = next.trim();
  if (value === cityNow) return;
  cityNow = value;
  try {
    sessionStorage.setItem(CITY_KEY, value);
  } catch {
    // сессия недоступна: выбор живёт до перезагрузки модуля
  }
  listeners.forEach((listener) => listener());
}

export function useAnalyticsCity(): string {
  return useSyncExternalStore(subscribeCity, () => cityNow, () => '');
}

/** Общий выбор города между разделами аналитики и «Кабинетами», поиск и сортировка — у каждого списка свои. */
export function usePartnerDirectory<T>(rows: readonly T[], opts: {
  name: (row: T) => string;
  city: (row: T) => string;
  columns: readonly SortColumn<T>[];
  /** Города строк вне `rows`, к которым применяется тот же фильтр. */
  extraCities?: readonly string[];
  /** Полный список городов, если строки таблицы — не все компании. */
  catalogCities?: readonly string[];
}) {
  const city = useAnalyticsCity();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState | null>(null);
  const catalog = cityCatalog(
    opts.catalogCities ?? [...rows.map((row) => opts.city(row)), ...(opts.extraCities ?? [])],
  );
  const cities = catalog.cities;
  const withoutCity = catalog.withoutCity;
  const filtered = filterByCityAndName(rows, city, query, opts.city, opts.name);
  const visible = sort ? sortRows(filtered, opts.columns, sort.key, sort.dir) : filtered;

  function toggleSort(key: string) {
    setSort((current) => {
      if (!current || current.key !== key) return { key, dir: 'asc' };
      return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
    });
  }

  function pickSort(key: string) {
    if (!key) {
      setSort(null);
      return;
    }
    toggleSort(key);
  }

  return {
    cities,
    withoutCity,
    city,
    setCity: setAnalyticsCity,
    query,
    setQuery,
    sort,
    toggleSort,
    pickSort,
    matched: filtered.length,
    rows: visible,
  };
}
