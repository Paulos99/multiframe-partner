import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const shots = '/opt/cursor/artifacts';
mkdirSync(shots, { recursive: true });

const calcUrl =
  '/calculator/index.html?partner=1&panelPrice=2000&pricePerM2=5000&installPerM2=1000&dowelPrice=10&company=Тест';

async function enterSizes(page: Page, mobile: boolean) {
  await page.goto(calcUrl);
  if (mobile) {
    await page.getByRole('button', { name: 'Ввести параметры' }).click();
  }
  await page.getByRole('button', { name: /Ввести размеры/ }).click();
  await expect(page.locator('#wallMountingGroup')).toBeVisible();
  if (mobile) {
    await page.getByRole('button', { name: /Готово — к результатам|Пересчитать/ }).click();
  }
  await expect(page.locator('#totalPanels')).toHaveAttribute('data-raw', /^[1-9]/, { timeout: 20000 });
  await expect(page.locator('#schemeStatus')).toBeHidden({ timeout: 8000 });
}

test('вкладка «Стены» и смета: потолок и стены', async ({ page }) => {
  test.setTimeout(120000);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await enterSizes(page, false);
  const wallsTab = page.getByRole('tab', { name: 'Стены', exact: true });
  await expect(wallsTab).toBeVisible();
  await wallsTab.click();
  await expect(wallsTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#wallChips .wall-chip').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Уточнить: двери и окна' })).toBeVisible();
  await page.screenshot({ path: path.join(shots, 'calc-walls-tab-1440.png') });

  const estimate = page.locator('#resultsText');
  await expect(estimate.getByRole('heading', { name: 'Потолок' })).toBeVisible();
  await expect(estimate.getByRole('heading', { name: 'Стены' })).toBeVisible();
  await expect(estimate.getByRole('heading', { name: 'Смета' })).toBeVisible();
  await expect(estimate).toContainText('Монтаж');
  await expect(estimate).toContainText('Итого');
  const quote = estimate.locator('section').filter({ has: page.getByRole('heading', { name: 'Смета' }) });
  await quote.scrollIntoViewIfNeeded();
  await quote.screenshot({ path: path.join(shots, 'calc-walls-estimate-1440.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await enterSizes(page, true);
  await expect(wallsTab).toBeVisible();
  await wallsTab.click();
  await expect(page.locator('#wallChips .wall-chip').first()).toBeVisible();
  await page.screenshot({ path: path.join(shots, 'calc-walls-tab-390.png') });
  const quoteMobile = estimate.locator('section').filter({ has: page.getByRole('heading', { name: 'Смета' }) });
  await quoteMobile.scrollIntoViewIfNeeded();
  await expect(quoteMobile).toBeVisible();
  await quoteMobile.screenshot({ path: path.join(shots, 'calc-walls-estimate-390.png') });
});
