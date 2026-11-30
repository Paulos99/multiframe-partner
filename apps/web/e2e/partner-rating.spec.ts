import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:4181';
const password = 'ui-fixture-password-only';

test.beforeEach(async ({ request }) => {
  await request.post(`${API}/__reset`);
});

async function tokenOf(request: APIRequestContext, login: string): Promise<string> {
  const res = await request.post(`${API}/auth/login`, { data: { login, password } });
  expect(res.ok(), login).toBeTruthy();
  return ((await res.json()) as { token: string }).token;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function enter(page: Page, login: string) {
  await page.goto('/');
  await page.getByLabel('Логин', { exact: true }).fill(login);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Разделы кабинета' })).toBeVisible();
}

async function openRating(page: Page) {
  await page.getByRole('complementary', { name: 'Разделы кабинета' }).getByRole('tab', { name: 'Аналитика', exact: true }).click();
  await page.getByRole('tablist', { name: 'Разделы аналитики' }).getByRole('tab', { name: 'Рейтинг', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Рейтинг партнёров' })).toBeVisible();
  await page.getByRole('group', { name: 'Период аналитики' }).getByRole('button').click();
  await page.getByRole('dialog', { name: 'Период' }).getByRole('button', { name: 'Всё время', exact: true }).click();
  await expect(page.getByTestId('partner-rating')).toBeVisible();
}

test('API: рейтинг видит только админ сети, партнёр чужие компании не получает', async ({ request }) => {
  const admin = auth(await tokenOf(request, 'ui.admin'));
  const rating = await request.get(`${API}/analytics/partner-rating`, { headers: admin });
  expect(rating.status()).toBe(200);
  const body = (await rating.json()) as { rows: { name: string; areaM2: number; orgId: string }[]; calls: { name: string; reasons: string[] }[] };
  expect(body.rows.map((row) => row.name).sort()).toEqual(['UI other company', 'UI test company']);
  const main = body.rows.find((row) => row.orgId === 'ui_org');
  expect(main?.areaM2).toBe(42);
  expect(body.calls.some((call) => call.name === 'UI other company' && call.reasons.some((reason) => reason.includes('Застрял на старте')))).toBeTruthy();
  expect(body.rows.some((row) => row.orgId === 'org_stp')).toBeFalsy();

  for (const login of ['ui.owner', 'ui.sales', 'ui.measurer', 'ui.crew', 'ui.owner_b', 'ui.stp_manager']) {
    const res = await request.get(`${API}/analytics/partner-rating`, { headers: auth(await tokenOf(request, login)) });
    expect(res.status(), login).toBe(403);
    expect(await res.text()).not.toContain('UI other company');
  }
  expect((await request.get(`${API}/analytics/partner-rating`)).status()).toBe(401);
});

test('админ сортирует рейтинг и открывает карточку партнёра', async ({ page }) => {
  await enter(page, 'ui.admin');
  await openRating(page);
  await expect(page.getByTestId('partner-calls')).toContainText('Ни разу не заходил');
  await expect(page.getByTestId('partner-calls')).toContainText('Застрял на старте');
  await expect(page.locator('[data-partner-row="ui_org"]')).toContainText('42 м²');
  await expect(page.locator('[data-partner-row="ui_org"]')).toContainText('50%');

  const rows = page.locator('[data-partner-row]');
  await expect(rows.first()).toHaveAttribute('data-partner-row', 'ui_org');
  await page.getByRole('group', { name: 'Сортировка рейтинга' }).getByRole('button', { name: 'Название', exact: true }).click();
  await expect(rows.first()).toHaveAttribute('data-partner-row', 'ui_org_b');

  await page.locator('[data-partner-row="ui_org_b"]').click();
  await expect(page.getByRole('combobox', { name: 'Партнёр' })).toHaveValue('ui_org_b');
  await expect(page.getByRole('heading', { level: 2, name: 'Аналитика сети' })).toBeVisible();
});

test('владелец и менеджер StP не видят рейтинг сети', async ({ page }) => {
  await enter(page, 'ui.owner');
  await page.getByRole('complementary', { name: 'Разделы кабинета' }).getByRole('tab', { name: 'Аналитика', exact: true }).click();
  await expect(page.getByRole('tablist', { name: 'Разделы аналитики' }).getByRole('tab', { name: 'Рейтинг', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  await enter(page, 'ui.stp_manager');
  await expect(page.getByRole('tab', { name: 'Рейтинг', exact: true })).toHaveCount(0);
});

test('на узком экране партнёр — карточка, а не широкая таблица', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page, 'ui.admin');
  await openRating(page);
  const row = page.locator('[data-partner-row="ui_org"]');
  await expect(row).toBeVisible();
  await expect(row.getByText('Конверсия', { exact: true })).toBeVisible();
  const box = await row.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.width).toBeLessThanOrEqual(390);
  expect(box!.width).toBeGreaterThan(240);
});
