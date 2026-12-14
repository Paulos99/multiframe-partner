import { test, expect, type Page } from '@playwright/test';

// Скрытый аккаунт «Проверка СТП»: свой переключатель роли, его не видно обычным пользователям и админу.
const API = 'http://127.0.0.1:4181';
const password = 'ui-fixture-password-only';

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

const switcher = (page: Page) => page.getByRole('combobox', { name: 'Роль проверочного аккаунта' });

test('проверочный аккаунт переключает роли; проекты и калькулятор открываются', async ({ page }) => {
  await enter(page, 'ui.check');
  await expect(switcher(page)).toBeVisible();
  await expect(switcher(page)).toHaveValue('owner');
  // Свои тестовые проекты: чужой проект «Тестовая квартира» не виден.
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Проекты' })).toBeVisible();
  await expect(page.getByText('Тестовая квартира')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Инструменты', exact: true }).click();
  await page.getByRole('button', { name: 'Открыть Калькулятор' }).first().click();
  await expect(page.getByText('Калькулятор', { exact: true }).first()).toBeVisible();

  await page.goto('/');
  await expect(switcher(page)).toBeVisible();
  await switcher(page).selectOption('measurer');
  await expect(switcher(page)).toHaveValue('measurer', { timeout: 30000 });
  await switcher(page).selectOption('admin');
  await expect(switcher(page)).toHaveValue('admin', { timeout: 30000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Партнёрская сеть StP MultiFrame' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Кабинеты', exact: true })).toBeVisible();
});

for (const login of ['ui.owner', 'ui.crew', 'ui.admin']) {
  test(`${login}: переключателя нет, смена роли запрещена`, async ({ page, request }) => {
    await enter(page, login);
    await expect(switcher(page)).toHaveCount(0);
    const res = await request.post(`${API}/auth/login`, { data: { login, password } });
    const { token } = await res.json();
    const forbidden = await request.post(`${API}/auth/check-role`, {
      data: { role: 'admin' },
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(forbidden.status()).toBe(403);
  });
}

test('админ не видит «Проверка СТП» в списке партнёров', async ({ page }) => {
  await enter(page, 'ui.admin');
  await expect(page.getByText('UI test company').first()).toBeVisible();
  await expect(page.getByText('Проверка СТП')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Кабинеты', exact: true }).click();
  await expect(page.getByText('UI test company').first()).toBeVisible();
  await expect(page.getByText('Проверка СТП')).toHaveCount(0);
});
