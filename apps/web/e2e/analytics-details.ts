import type { Page } from '@playwright/test';

/**
 * На «Обзоре» плитки «Посчитано м²», «Панели» и сводка периода лежат под «Показать ещё»
 * (редизайн аналитики, PR #191). Раскрываем, если ещё закрыто; состояние помнится до конца сессии.
 */
export async function openAnalyticsDetails(page: Page) {
  const more = page.getByRole('button', { name: /^(Показать ещё|Свернуть)$/ }).first();
  await more.waitFor({ state: 'visible', timeout: 30000 });
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
}
