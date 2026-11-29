import { test, expect, type Page } from '@playwright/test';
const OUT = '/workspace/slides/multiframe-partner-mgmt-nosGcY/shots';
test.beforeEach(async ({ request }) => { await request.post('http://127.0.0.1:4181/__reset'); });
async function enter(page: Page, login: string) {
  await page.goto('/');
  await page.getByLabel('Логин', { exact: true }).fill(login);
  await page.getByLabel('Пароль', { exact: true }).fill('ui-fixture-password-only');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
}
test('owner kanban', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page, 'ui.owner');
  await expect(page.locator('[data-room-id="ui_room"]')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/owner-kanban.png` });
});
test('owner training', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page, 'ui.owner');
  await expect(page.locator('[data-room-id="ui_room"]')).toBeVisible();
  await page.getByRole('tab', { name: /Обучение/ }).first().click().catch(async () => { await page.getByText('Обучение', { exact: true }).first().click(); });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/owner-training.png` });
});
test('admin analytics', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page, 'ui.admin');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${OUT}/admin-analytics.png` });
});
