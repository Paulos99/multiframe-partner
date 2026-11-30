import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type APIRequestContext, type Page, type Route } from '@playwright/test';
import { openProjectRoom } from './open-room';

/**
 * Калькулятор замерщика без сети: страница уже открывалась, поэтому файлы схемы
 * отдаются из копии. Раскладка считается тем же кодом, площадь уходит в комнату,
 * когда связь возвращается.
 */
const API = 'http://127.0.0.1:4181';
const password = 'ui-fixture-password-only';
const shots = '/opt/cursor/artifacts';
mkdirSync(shots, { recursive: true });

const saved = new Map<string, { body: Buffer; contentType: string }>();

async function rememberCalculator(route: Route, offline: () => boolean) {
  const key = route.request().url().split('?')[0]!;
  if (offline() && saved.has(key)) {
    const hit = saved.get(key)!;
    await route.fulfill({ body: hit.body, contentType: hit.contentType });
    return;
  }
  const response = await route.fetch();
  const body = await response.body();
  const contentType = response.headers()['content-type'] || 'application/octet-stream';
  saved.set(key, { body, contentType });
  await route.fulfill({ body, contentType, status: response.status() });
}

async function token(request: APIRequestContext, login: string): Promise<string> {
  const res = await request.post(`${API}/auth/login`, { data: { login, password } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { token: string }).token;
}

async function enter(page: Page, login: string) {
  await page.goto('/');
  await page.getByLabel('Логин', { exact: true }).fill(login);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Проекты', exact: true })).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  saved.clear();
  await request.post(`${API}/__reset`);
  const owner = await token(request, 'ui.owner');
  const res = await request.patch(`${API}/objects/ui_room`, {
    headers: { Authorization: `Bearer ${owner}` },
    data: { assignedTo: 'ui_measurer' },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
});

test('замерщик без связи рисует схему, видит ту же раскладку и отправляет площадь, когда связь есть', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(120000);
  let offline = false;
  await page.route('**/calculator/**', (route) => rememberCalculator(route, () => offline));

  page.on('dialog', (dialog) => dialog.accept());
  await enter(page, 'ui.measurer');
  await expect(page.getByTestId('offline-field-banner')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  const drawer = await openProjectRoom(page, 'Спальня').then((opened) => opened.drawer);
  await drawer.getByRole('button', { name: 'Калькулятор', exact: true }).click();
  const calc = page.frameLocator('iframe[title="Калькулятор MultiFrame · партнёр"]');
  await expect(calc.getByRole('heading', { name: 'Что вы знаете о помещении?' })).toBeVisible();

  // Первый расчёт с сетью — запоминаем цифры того же движка (прямоугольник 5×4).
  await calc.getByRole('button', { name: /Ввести размеры/ }).click();
  await expect(calc.locator('#totalPanels')).toHaveAttribute('data-raw', /^[1-9]/, { timeout: 20000 });
  const onlinePanels = await calc.locator('#totalPanels').getAttribute('data-raw');
  const onlineArea = await calc.locator('#coverageArea').getAttribute('data-raw');
  expect(Number(onlinePanels)).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Кабинет', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Проекты', exact: true })).toBeVisible();

  offline = true;
  await context.setOffline(true);
  await expect(page.getByTestId('offline-field-banner')).toContainText('Нет связи — сохраним и отправим позже');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(shots, 'offline-banner-phone.png') });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();

  const again = await openProjectRoom(page, 'Спальня').then((opened) => opened.drawer);
  await again.getByRole('button', { name: 'Калькулятор', exact: true }).click();
  const calcOff = page.frameLocator('iframe[title="Калькулятор MultiFrame · партнёр"]');
  await expect(calcOff.getByRole('heading', { name: 'Что вы знаете о помещении?' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('offline-field-banner')).toContainText('Нет связи — сохраним и отправим позже');

  await calcOff.getByRole('button', { name: /Нарисовать схему/ }).click();
  await calcOff.locator('#sketchTemplatesBtn').click();
  await calcOff.locator('[data-template="l-shape"]').click();
  await expect(calcOff.locator('#totalPanels')).toHaveAttribute('data-raw', /^[1-9]/, { timeout: 20000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(shots, 'offline-calculator-phone.png') });
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Тот же код, что онлайн: прямоугольник 5×4 даёт те же панели, что до отключения сети.
  await calcOff.getByRole('button', { name: /Ввести размеры/ }).click();
  await expect(calcOff.locator('#totalPanels')).toHaveAttribute('data-raw', onlinePanels || '', { timeout: 20000 });
  await expect(calcOff.locator('#coverageArea')).toHaveAttribute('data-raw', onlineArea || '');

  const auth = await token(request, 'ui.measurer');
  const before = await request.get(`${API}/objects/ui_room`, { headers: { Authorization: `Bearer ${auth}` } });
  const beforeArea = ((await before.json()) as { object: { room?: { areaM2?: number }; roomName?: string } }).object;
  expect(beforeArea.roomName).toBe('Спальня');

  await expect(page.getByTestId('offline-field-banner')).toContainText('не отправлено');

  offline = false;
  await context.setOffline(false);
  await expect(page.getByTestId('sync-status').first()).toHaveAttribute('aria-label', 'Всё отправлено', { timeout: 30000 });
  await expect(page.getByTestId('offline-field-banner')).toContainText('Всё отправлено');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(shots, 'offline-sent-phone.png') });

  const after = await request.get(`${API}/objects/ui_room`, { headers: { Authorization: `Bearer ${auth}` } });
  const room = ((await after.json()) as {
    object: { room?: { areaM2?: number; roomType?: string; answers?: { ceilingAreaM2?: number } }; roomName?: string };
  }).object;
  expect(room.roomName).toBe('Спальня');
  expect(room.room?.areaM2).toBeGreaterThan(10);
  expect(room.room?.answers?.ceilingAreaM2).toBe(room.room?.areaM2);
  expect(room.room?.roomType).toBe(beforeArea.room?.roomType);
});
