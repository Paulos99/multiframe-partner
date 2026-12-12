import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoSignIn } from './demo-login';

const password = 'ui-fixture-password-only';

test.beforeEach(async ({ request }) => {
  await request.post('http://127.0.0.1:4181/__reset');
});

async function enter(page: Page, role: string) {
  await page.goto('/');
  await page.getByLabel('Логин', { exact: true }).fill(`ui.${role}`);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Проекты', exact: true })).toBeVisible();
}

async function openBoard(page: Page) {
  await page.getByRole('button', { name: 'Канбан', exact: true }).click();
  await expect(page.locator('[data-project-stage]')).toHaveCount(5);
  // Колонки и карточки появляются анимацией (GSAP): жесты начинаем, когда всё встало на место.
  await expect
    .poll(() =>
      page
        .locator('[data-project-stage], [data-flip-id]')
        .evaluateAll((els) => els.every((el) => !(el as HTMLElement).style.transform && !(el as HTMLElement).style.opacity)),
    )
    .toBe(true);
}

/** Настоящий жест мышью: нажать, несколько шагов движения, отпустить. Без клавиатуры и dispatchEvent. */
async function drag(page: Page, from: Locator, to: Locator, steps = 12) {
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error('нет координат для переноса');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  if (steps > 1) await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 4, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + 90, { steps });
  // Доска могла подкрутиться у края, пока шёл жест: догоняем колонку, как живой человек, и только потом отпускаем.
  let x = b.x + b.width / 2;
  for (let i = 0; i < 5; i += 1) {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
    const now = await to.boundingBox();
    if (!now || Math.abs(now.x + now.width / 2 - x) <= 8) break;
    x = now.x + now.width / 2;
    await page.mouse.move(x, now.y + 90, { steps: 5 });
  }
  await page.mouse.up();
}

for (const role of ['owner', 'sales']) {
  test(`${role}: карточку проекта можно перетащить на другую стадию, она сохраняется`, async ({ page }) => {
    await enter(page, role);
    await openBoard(page);
    const card = page.locator('[data-project-id="ui_project"]');
    await expect(page.locator('[data-project-stage="install"] [data-project-id="ui_project"]')).toBeVisible();

    await drag(page, card, page.locator('[data-project-stage="proposal"]'));
    await expect(page.locator('[data-project-stage="proposal"] [data-project-id="ui_project"]')).toBeVisible();
    await expect(page.locator('[data-project-stage="install"] [data-project-id="ui_project"]')).toHaveCount(0);
    // Перенос не открыл страницу проекта.
    await expect(page).not.toHaveURL(/#project\//);
    await expect(page.getByRole('alert')).toHaveCount(0);

    await page.reload();
    await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
    await expect(page.locator('[data-project-stage="proposal"] [data-project-id="ui_project"]')).toBeVisible();
    await expect(page.locator('[data-project-stage="install"] [data-project-id="ui_project"]')).toHaveCount(0);

    // Обычный щелчок по-прежнему открывает страницу проекта.
    await page.locator('[data-project-id="ui_project"]').click();
    await expect(page).toHaveURL(/#project\/ui_project\/overview$/);
    await expect(page.getByRole('region', { name: 'Проект' }).getByRole('heading', { level: 1, name: 'Тестовая квартира' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

for (const [name, steps] of [['быстрый жест в один прыжок', 1], ['медленный жест мелкими шагами', 60]] as const) {
  test(`мышь: ${name}`, async ({ page }) => {
    await enter(page, 'owner');
    await openBoard(page);
    const card = page.locator('[data-project-id="ui_project"]');
    await drag(page, card, page.locator('[data-project-stage="proposal"]'), steps);
    await expect(page.locator('[data-project-stage="proposal"] [data-project-id="ui_project"]')).toBeVisible();
    await expect(page).not.toHaveURL(/#project\//);
    await expect(page.getByRole('alert')).toHaveCount(0);
    // Выделения текста нет, а следующий перенос работает.
    expect(await page.evaluate(() => String(getSelection()))).toBe('');
    await drag(page, page.locator('[data-project-id="ui_project"]'), page.locator('[data-project-stage="measure"]'), steps);
    await expect(page.locator('[data-project-stage="measure"] [data-project-id="ui_project"]')).toBeVisible();
    await page.reload();
    await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
    await expect(page.locator('[data-project-stage="measure"] [data-project-id="ui_project"]')).toBeVisible();
  });
}

test('перенос с клавиатуры: Alt и стрелка', async ({ page }) => {
  await enter(page, 'owner');
  await openBoard(page);
  const card = page.locator('[data-project-id="ui_project"]');
  await card.focus();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('[data-project-stage="proposal"] [data-project-id="ui_project"]')).toBeVisible();
  await expect(page.locator('[data-project-stage] [data-project-id="ui_project"]')).toHaveCount(1);
  await page.reload();
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  await expect(page.locator('[data-project-stage="proposal"] [data-project-id="ui_project"]')).toBeVisible();
});

test('у замерщика доски нет, проект не переносится', async ({ page }) => {
  await enter(page, 'owner');
  await page.locator('[data-project-id="ui_project"], button:has-text("Тестовая квартира")').first().click();
  await page.getByRole('region', { name: 'Проект' }).getByRole('button', { name: 'Настройки проекта', exact: true }).click();
  await page.getByRole('combobox', { name: 'Замерщик', exact: true }).selectOption('ui_measurer');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
  await page.getByRole('region', { name: 'Проект' }).getByRole('tab', { name: 'Комнаты', exact: true }).click();
  await page.getByRole('region', { name: 'Проект' }).getByRole('button', { name: 'Кухня' }).click();
  await page.getByRole('region', { name: 'Комната' }).getByLabel('Исполнитель').selectOption('ui_measurer');
  await expect(page.getByRole('status').filter({ hasText: 'Сохранено' })).toBeVisible();
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();

  await enter(page, 'measurer');
  await expect(page.getByRole('button', { name: 'Канбан', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-project-stage]')).toHaveCount(0);
  await expect(page.locator('[data-project-id="ui_project"]')).not.toHaveAttribute('aria-roledescription', /.+/);
});

test('демо: перенос сохраняется после перезагрузки', async ({ page }) => {
  await demoSignIn(page, 'owner');
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  await openBoard(page);
  const first = page.locator('[data-project-stage="new"] [data-project-id]').first();
  await expect(first).toBeVisible();
  const id = await first.getAttribute('data-project-id');
  expect(id).toBeTruthy();
  const card = page.locator(`[data-project-id="${id}"]`);
  await drag(page, card, page.locator('[data-project-stage="measure"]'));
  await expect(page.locator(`[data-project-stage="measure"] [data-project-id="${id}"]`)).toBeVisible();

  await page.reload();
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  await expect(page.locator(`[data-project-stage="measure"] [data-project-id="${id}"]`)).toBeVisible();
  await expect(page.locator(`[data-project-stage="new"] [data-project-id="${id}"]`)).toHaveCount(0);
});

test.describe('телефон', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('карточку можно перенести долгим касанием, а короткое касание открывает проект', async ({ page }) => {
    test.setTimeout(90_000);
    await enter(page, 'owner');
    await openBoard(page);
    const target = page.locator('[data-project-stage="proposal"]');
    const card = page.locator('[data-project-id="ui_project"]');
    await card.scrollIntoViewIfNeeded();
    const start = await card.boundingBox();
    if (!start) throw new Error('нет координат карточки');
    const cdp = await page.context().newCDPSession(page);
    const x = start.x + start.width / 2;
    const y = start.y + start.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(550);
    // Сдвиг больше допуска датчика, иначе долгое касание не становится переносом.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 12, y }] });
    // Живой жест: ведём палец к краю, где лежит нужная колонка, и держим. Доска должна прокрутиться сама.
    const viewport = page.viewportSize();
    if (!viewport) throw new Error('нет размера экрана');
    const before = await target.boundingBox();
    if (!before) throw new Error('нет координат колонки');
    const edgeX = before.x < start.x ? 6 : viewport.width - 6;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: edgeX, y }] });
    // Ждём внутри страницы, чтобы заметить колонку в тот кадр, когда она появилась: автопрокрутка быстрая.
    const seen = await target.evaluate(
      (el, width) =>
        new Promise<{ ok: boolean; log: string }>((resolve) => {
          const t0 = performance.now();
          const log: string[] = [];
          const tick = () => {
            const r = el.getBoundingClientRect();
            if (log.length < 40) log.push(`${Math.round(performance.now() - t0)}мс x=${Math.round(r.x)}`);
            if (r.x >= 8 && r.x + 90 <= width) return resolve({ ok: true, log: log.join(' | ') });
            if (performance.now() - t0 > 10_000 || r.x + r.width < 0) return resolve({ ok: false, log: log.join(' | ') });
            requestAnimationFrame(tick);
          };
          tick();
        }),
      viewport.width,
    );
    expect(seen.ok, `доска не довезла колонку «Предложение» под палец: ${seen.log}`).toBe(true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: viewport.width / 2, y }] });
    const column = await target.boundingBox();
    if (!column) throw new Error('нет координат колонки');
    const tx = Math.min(viewport.width - 16, column.x + Math.min(column.width / 2, 70));
    const ty = Math.min(viewport.height - 16, Math.max(16, column.y + 90));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: tx, y: ty }] });
    await page.waitForTimeout(300);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('[data-project-stage="proposal"] [data-project-id="ui_project"]')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page).not.toHaveURL(/#project\//);

    await page.locator('[data-project-id="ui_project"]').tap();
    await expect(page).toHaveURL(/#project\/ui_project\/overview$/);
  });
});
