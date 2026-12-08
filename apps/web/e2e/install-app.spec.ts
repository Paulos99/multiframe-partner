import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const password = 'ui-fixture-password-only';
const shotDir = process.env.INSTALL_SHOTS;

const IOS_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.230 Mobile Safari/537.36';
const ANDROID_YANDEX =
  'Mozilla/5.0 (Linux; Android 13; M2101K6G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 YaBrowser/24.1.1.114.00 Mobile Safari/537.36';

test.beforeEach(async ({ request }) => {
  await request.post('http://127.0.0.1:4181/__reset');
});

async function enter(page: Page, login = 'ui.owner') {
  await page.goto('/');
  await page.getByLabel('Логин', { exact: true }).fill(login);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Разделы кабинета' })).toBeVisible();
}

async function shot(page: Page, name: string) {
  if (!shotDir) return;
  mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: false });
}

test('баннер «Установить» закрывается и не возвращается после перезагрузки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  const dismiss = page.getByRole('button', { name: 'Не сейчас' });
  const banner = page.getByRole('button', { name: 'Установить на устройство' });
  await expect(dismiss).toBeVisible();
  await expect(banner).toBeVisible();
  await page.getByRole('button', { name: 'Мой профиль', exact: true }).click();
  const profile = page.getByRole('dialog', { name: 'Мой профиль' });
  await expect(profile.getByRole('button', { name: 'Установить приложение' })).toBeVisible();
  await profile.getByRole('button', { name: 'Установить приложение' }).click();
  await expect(profile).toBeHidden();
  const dialog = page.getByRole('dialog', { name: 'Как установить' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Понятно' })).toBeVisible();
  await shot(page, 'install-desktop-1440');
  await dialog.getByRole('button', { name: 'Понятно' }).click();
  await expect(dialog).toHaveCount(0);
  await dismiss.click();
  await expect(dismiss).toHaveCount(0);
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Разделы кабинета' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Не сейчас' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Установить на устройство' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Мой профиль', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Мой профиль' }).getByRole('button', { name: 'Установить приложение' })).toBeVisible();
});

test('пункт профиля на iPhone Safari открывает подсказку', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: IOS_SAFARI,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await enter(page);
  await page.locator('[data-nav-id="profile"]').scrollIntoViewIfNeeded();
  await page.getByRole('tab', { name: 'Профиль' }).click();
  const item = page.getByRole('button', { name: 'Установить приложение' });
  await expect(item).toBeVisible();
  await shot(page, 'install-profile-390');
  await item.click();
  const dialog = page.getByRole('dialog', { name: 'Как установить' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Поделиться')).toBeVisible();
  await expect(dialog.getByText(/На экран „Домой“/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Понятно' })).toBeVisible();
  await shot(page, 'install-ios-safari-390');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await context.close();
});

test('Яндекс Браузер на Android показывает свою подсказку', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: ANDROID_YANDEX,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await enter(page);
  const dismiss = page.getByRole('button', { name: 'Не сейчас' });
  const box = await dismiss.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.getByRole('button', { name: 'Установить на устройство' }).click();
  const dialog = page.getByRole('dialog', { name: 'Как установить' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Добавить ярлык/)).toBeVisible();
  await expect(dialog.getByText(/Установить приложение/)).toBeVisible();
  await shot(page, 'install-yandex-android-390');
  await dialog.getByRole('button', { name: 'Понятно' }).click();
  await expect(dialog).toHaveCount(0);
  await context.close();
});

test('Chrome на Android вызывает системное окно после подписки на событие', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: ANDROID_CHROME,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await enter(page);
  const caught = await page.evaluate(async () => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    const win = window as Window & { __mfInstallPrompted?: number };
    Object.assign(event, {
      prompt: () => {
        win.__mfInstallPrompted = (win.__mfInstallPrompted || 0) + 1;
        return Promise.resolve();
      },
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    const prevented = !window.dispatchEvent(event);
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)));
    });
    return prevented;
  });
  expect(caught).toBe(true);
  await page.getByRole('button', { name: 'Установить на устройство' }).click();
  await expect.poll(() => page.evaluate(() => (window as Window & { __mfInstallPrompted?: number }).__mfInstallPrompted ?? 0)).toBe(1);
  await expect(page.getByRole('dialog', { name: 'Как установить' })).toHaveCount(0);
  await context.close();
});
