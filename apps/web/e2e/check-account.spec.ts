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

// Плавающая кнопка справа внизу; текущая роль лежит в data-role.
const switcher = (page: Page) => page.getByRole('button', { name: /^Роль проверочного аккаунта/ });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Роль для проверки' });

async function expectRole(page: Page, role: string) {
  await expect(switcher(page)).toHaveAttribute('data-role', role, { timeout: 30000 });
}

async function pickRole(page: Page, role: string) {
  await switcher(page).click();
  await expect(dialog(page)).toBeVisible();
  await Promise.all([
    page.waitForEvent('load', { timeout: 30000 }).catch(() => null),
    dialog(page).locator(`[data-check-role="${role}"]`).click(),
  ]);
  await expectRole(page, role);
}

/** Страница не шире экрана: document.scrollWidth <= ширины окна. */
async function expectNoOverflow(page: Page, width: number) {
  await page.setViewportSize({ width, height: 844 });
  await page.waitForTimeout(300);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, `ширина страницы при ${width}px`).toBeLessThanOrEqual(width);
  const box = await switcher(page).boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
}

test('проверочный аккаунт переключает роли; проекты и калькулятор открываются', async ({ page }) => {
  await enter(page, 'ui.check');
  await expect(switcher(page)).toBeVisible();
  await expectRole(page, 'owner');
  // Свои тестовые проекты: чужой проект «Тестовая квартира» не виден.
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Проекты' })).toBeVisible();
  await expect(page.getByText('Тестовая квартира')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Инструменты', exact: true }).click();
  await page.getByRole('button', { name: 'Открыть Калькулятор' }).first().click();
  await expect(page.getByText('Калькулятор', { exact: true }).first()).toBeVisible();

  await page.goto('/');
  await expect(switcher(page)).toBeVisible();
  await pickRole(page, 'measurer');
  await pickRole(page, 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Партнёрская сеть StP MultiFrame' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Кабинеты', exact: true })).toBeVisible();

  // Окно закрывается по фону и по Esc, текущая роль в нём отмечена.
  await switcher(page).click();
  await expect(dialog(page).locator('[data-check-role="admin"]')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await switcher(page).click();
  await page.mouse.click(5, 5);
  await expect(dialog(page)).toHaveCount(0);

  // Телефон: кнопки в шапке нет, страница не шире экрана во всех ролях.
  for (const role of ['owner', 'sales', 'measurer', 'crew', 'stp_manager', 'admin']) {
    if (role !== 'admin') {
      await page.setViewportSize({ width: 1280, height: 900 });
      await pickRole(page, role);
    }
    for (const width of [390, 360]) {
      await expectNoOverflow(page, width);
      await expect(page.locator('header').getByRole('button', { name: /^Роль проверочного аккаунта/ })).toHaveCount(0);
      // Кнопка стоит над нижней панелью разделов и не перекрывает её.
      const fab = await switcher(page).boundingBox();
      const nav = await page.getByRole('complementary', { name: 'Разделы кабинета' }).boundingBox();
      if (fab && nav) expect(fab.y + fab.height).toBeLessThanOrEqual(nav.y + 1);
    }
  }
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
