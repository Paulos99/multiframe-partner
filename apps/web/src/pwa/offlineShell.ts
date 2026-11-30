/** HTML калькулятора относительно корня сайта. */
export function calculatorDocumentPath(base: string): string {
  const root = !base || base === '/' ? '/' : base.endsWith('/') ? base : `${base}/`;
  return `${root}calculator/index.html`.replace(/\/{2,}/g, '/');
}

/** Адрес страницы или файла калькулятора. */
export function isCalculatorPath(pathname: string): boolean {
  return /\/calculator(?:\/|$)/i.test(pathname);
}

/**
 * Переход по страницам кабинета: сеть сначала, без сети — последняя копия.
 * Калькулятор и ролики идут своими правилами.
 */
export function isCabinetPageNavigate(pathname: string): boolean {
  if (isCalculatorPath(pathname)) return false;
  if (/\/(?:media|videos)\//.test(pathname)) return false;
  return true;
}

/** Скрипты, стили и картинки калькулятора, которые нужны схеме без сети. */
export function isCalculatorAsset(pathname: string): boolean {
  return /\/calculator\/.+\.(?:js|css|png|svg|jpe?g|webp|woff2)$/i.test(pathname);
}

/** Один ключ на HTML: параметры комнаты и цен в адресе не плодят копии. */
export function calculatorCacheKey(url: URL): string {
  return `${url.origin}${url.pathname}`;
}
