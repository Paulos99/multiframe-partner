import { test, expect, type Page } from '@playwright/test';

// Боевой кабинет (с сервером, без ?demo=1): если вход истёк, человек видит экран входа,
// а не локальную демо-компанию «Потолки Столицы».
const API = 'http://127.0.0.1:4181';
const password = 'ui-fixture-password-only';
const TOKEN_KEY = 'mf_partner_token_v1';

test.beforeEach(async ({ request }) => {
  await request.post(`${API}/__reset`);
});

async function enter(page: Page, login: string) {
  await page.goto('/');
  await page.getByLabel('Логин', { exact: true }).fill(login);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Разделы кабинета' })).toBeVisible();
}

test('вход стёрт во время работы (401): экран входа, без демо-данных', async ({ page }) => {
  await enter(page, 'ui.admin');
  await page.evaluate((key) => {
    localStorage.removeItem(key);
    window.dispatchEvent(new Event('mf-partner-token-change'));
  }, TOKEN_KEY);
  // memoryToken ещё держит ключ во вкладке: имитируем ответ 401 при продлении входа.
  await page.route('**/auth/me', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"Unauthorized"}' }));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.reload();
  await expect(page.getByLabel('Логин', { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('body')).not.toContainText('Потолки Столицы');
});

test('ключ истёк, пока приложение было закрыто: после открытия просто экран входа', async ({ page }) => {
  await enter(page, 'ui.owner');
  await page.route('**/auth/me', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"Unauthorized"}' }));
  await page.reload();
  await expect(page.getByLabel('Логин', { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Сессия истекла/)).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Разделы кабинета' })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Потолки Столицы');
});
