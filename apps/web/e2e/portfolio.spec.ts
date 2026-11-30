import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:4181';
const password = 'ui-fixture-password-only';
const fixture = (name: string) => path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', name);
const BEFORE = fixture('ceiling-before.jpg');
const AFTER = fixture('ceiling-after.jpg');
const THUMB = fs.readFileSync(fixture('ceiling-thumb.jpg')).toString('base64');

const SECRET_NAME = 'Секретный Клиент';
const SECRET_PHONE = '+7 900 555-66-77';
const SECRET_ADDRESS = 'ул. Секретная, 15';
const SECRET_CAPTION = 'ПодписьСекрет99';
const SECRET_COST = 424242;

function shotDir(): string | null {
  const dest = process.env.PORTFOLIO_SHOT_DIR;
  if (!dest) return null;
  fs.mkdirSync(dest, { recursive: true });
  return dest;
}

async function shot(page: Page, name: string) {
  const dest = shotDir();
  if (!dest) return;
  // Подложка вкладки доезжает около полусекунды: в кадр берём уже спокойный экран.
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(dest, `${name}.png`) });
}

test.beforeEach(async ({ request }) => {
  await request.post(`${API}/__reset`);
});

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

async function upload(request: APIRequestContext, auth: string, roomId: string, stage: string, file: string, caption = '') {
  const res = await request.post(`${API}/objects/${roomId}/photos`, {
    headers: { Authorization: `Bearer ${auth}` },
    data: { stage, caption, image: fs.readFileSync(file).toString('base64'), thumb: THUMB },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

/** Завершённая комната с фото «до» и «после» в тестовом проекте. */
async function finishRoom(
  request: APIRequestContext,
  auth: string,
  room: { roomName: string; areaM2: number; roomType: string; secret?: boolean },
) {
  const created = await request.post(`${API}/objects`, {
    headers: { Authorization: `Bearer ${auth}` },
    data: {
      projectId: 'ui_project',
      clientName: room.secret ? SECRET_NAME : 'Обычный заказ',
      clientPhone: room.secret ? SECRET_PHONE : '+7 900 100-20-30',
      address: room.secret ? SECRET_ADDRESS : 'ул. Пример, 1',
      city: 'Москва',
      status: 'measured',
      roomName: room.roomName,
      room: { areaM2: room.areaM2, roomType: room.roomType },
      estimate: { panels: 8, dowels: 16, totalCost: room.secret ? SECRET_COST : 1000 },
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const id = ((await created.json()) as { object: { id: string } }).object.id;
  const closed = await request.patch(`${API}/objects/${id}`, {
    headers: { Authorization: `Bearer ${auth}` },
    data: { status: 'closed' },
  });
  expect(closed.ok(), await closed.text()).toBeTruthy();
  await upload(request, auth, id, 'before', BEFORE, room.secret ? SECRET_CAPTION : '');
  await upload(request, auth, id, 'after', AFTER, room.secret ? SECRET_CAPTION : '');
  return id;
}

async function openPortfolio(page: Page) {
  await page.getByRole('tab', { name: 'Компания', exact: true }).click();
  await page.getByRole('tab', { name: 'Портфолио', exact: true }).click();
  await expect(page).toHaveURL(/#company\/portfolio$/);
  await expect(page.getByTestId('portfolio-panel')).toBeVisible();
}

test('владелец собирает портфолио, скрывает комнату и показывает клиенту без личных данных', async ({ page, request }) => {
  const owner = await token(request, 'ui.owner');
  const secretId = await finishRoom(request, owner, { roomName: 'Гостиная', areaM2: 22, roomType: 'living', secret: true });
  await finishRoom(request, owner, { roomName: 'Кухня', areaM2: 11, roomType: 'kitchen' });

  const measurer = await token(request, 'ui.measurer');
  expect((await request.get(`${API}/portfolio`, { headers: { Authorization: `Bearer ${measurer}` } })).status()).toBe(403);

  await enter(page, 'ui.owner');
  await openPortfolio(page);
  const panel = page.getByTestId('portfolio-panel');
  await expect(panel.getByTestId('portfolio-card')).toHaveCount(2);
  const secretCard = panel.locator(`[data-room-id="${secretId}"]`);
  await expect(secretCard).toContainText('Тестовая квартира');
  await expect(secretCard).toContainText('Гостиная');
  await expect(secretCard).toContainText('22 м²');
  await expect(secretCard.getByTestId('portfolio-before')).toBeVisible();
  await expect(secretCard.getByTestId('portfolio-after')).toBeVisible();
  await expect(panel).not.toContainText(SECRET_NAME);
  await expect(panel).not.toContainText('555');
  await expect(panel).not.toContainText('Секретная');
  await expect(panel).not.toContainText(String(SECRET_COST));
  await expect(panel).not.toContainText(SECRET_CAPTION);
  await shot(page, 'portfolio-desktop');

  await secretCard.getByTestId('portfolio-cover').click();
  await secretCard.getByTestId('portfolio-cover-option').first().click();
  await expect(secretCard.getByTestId('portfolio-cover-option').first()).toHaveAttribute('aria-pressed', 'true');

  await secretCard.getByTestId('portfolio-hide').click();
  await expect(secretCard).toContainText('Скрыто');

  await panel.getByTestId('portfolio-show').click();
  const dialog = page.getByTestId('portfolio-client');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Кухня');
  await expect(dialog).toContainText('11 м²');
  await expect(dialog).not.toContainText('22 м²');
  await expect(dialog).not.toContainText(SECRET_NAME);
  await expect(dialog).not.toContainText('555');
  await expect(dialog).not.toContainText('Секретная');
  await expect(dialog).not.toContainText(String(SECRET_COST));
  await expect(dialog).not.toContainText(SECRET_CAPTION);
  await expect(dialog.getByTestId('photo-compare')).toBeVisible();
  await shot(page, 'portfolio-desktop-client');
  await dialog.getByTestId('portfolio-client-close').click();
  await expect(dialog).toHaveCount(0);

  await secretCard.getByTestId('portfolio-hide').click();
  await expect(secretCard).not.toContainText('Скрыто');
});

test('телефон 390×844: портфолио без горизонтальной прокрутки, показ на весь экран', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = await token(request, 'ui.owner');
  await finishRoom(request, owner, { roomName: 'Гостиная', areaM2: 22, roomType: 'living', secret: true });
  await enter(page, 'ui.owner');
  await openPortfolio(page);
  const panel = page.getByTestId('portfolio-panel');
  await expect(panel.getByTestId('portfolio-card')).toHaveCount(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const hide = await panel.getByTestId('portfolio-hide').boundingBox();
  expect(hide!.height).toBeGreaterThanOrEqual(44);
  await shot(page, 'portfolio-phone');

  await panel.getByTestId('portfolio-show').click();
  const dialog = page.getByTestId('portfolio-client');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Гостиная');
  await expect(dialog).not.toContainText(SECRET_NAME);
  await expect(dialog).not.toContainText('Секретная');
  await expect(dialog).not.toContainText(String(SECRET_COST));
  const box = await dialog.boundingBox();
  expect(box!.x).toBe(0);
  expect(box!.y).toBe(0);
  expect(390 - box!.width).toBeLessThanOrEqual(17);
  expect(box!.height).toBe(844);
  const close = await dialog.getByTestId('portfolio-client-close').boundingBox();
  expect(close!.height).toBeGreaterThanOrEqual(44);
  await shot(page, 'portfolio-phone-client');
});
