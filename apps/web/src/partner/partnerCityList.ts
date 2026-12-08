/** Сортировка и фильтр списков компаний: город и название. Пустой город всегда в конце. */

export type SortDir = 'asc' | 'desc';

export type SortState = { key: string; dir: SortDir };

export type CityOption = { name: string; count: number };

export type SortColumn<T> = {
  key: string;
  kind: 'text' | 'number' | 'city';
  value: (row: T) => string | number | null | undefined;
};

const RU: Intl.CollatorOptions = { sensitivity: 'base', numeric: true };

export function compareRu(a: string, b: string): number {
  return a.localeCompare(b, 'ru', RU);
}

/** Пустой город остаётся в конце и при возрастании, и при убывании. */
export function compareCity(a: string, b: string, dir: SortDir): number {
  const left = a.trim();
  const right = b.trim();
  if (!left || !right) {
    if (!left && !right) return 0;
    return !left ? 1 : -1;
  }
  const cmp = compareRu(left, right);
  return dir === 'asc' ? cmp : -cmp;
}

export function cityOptions(cities: readonly string[]): CityOption[] {
  const counts = new Map<string, number>();
  for (const raw of cities) {
    const name = raw.trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => compareRu(a[0], b[0]))
    .map(([name, count]) => ({ name, count }));
}

export function filterByCityAndName<T>(
  rows: readonly T[],
  city: string,
  query: string,
  cityOf: (row: T) => string,
  nameOf: (row: T) => string,
): T[] {
  const wanted = city.trim();
  const needle = query.trim().toLocaleLowerCase('ru');
  return rows.filter((row) => {
    if (wanted && cityOf(row).trim() !== wanted) return false;
    if (needle && !nameOf(row).toLocaleLowerCase('ru').includes(needle)) return false;
    return true;
  });
}

function asNumber(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export function sortRows<T>(rows: readonly T[], columns: readonly SortColumn<T>[], key: string, dir: SortDir): T[] {
  const column = columns.find((item) => item.key === key);
  if (!column) return [...rows];
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (column.kind === 'city') return compareCity(String(column.value(a) ?? ''), String(column.value(b) ?? ''), dir);
    if (column.kind === 'number') {
      const left = asNumber(column.value(a));
      const right = asNumber(column.value(b));
      if (left == null || right == null) {
        if (left == null && right == null) return 0;
        return left == null ? 1 : -1;
      }
      return sign * (left - right);
    }
    return sign * compareRu(String(column.value(a) ?? ''), String(column.value(b) ?? ''));
  });
}
