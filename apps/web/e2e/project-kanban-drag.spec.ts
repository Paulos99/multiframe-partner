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
  test.describe.configure({ retries: 1 });
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('карточку можно перенести долгим касанием, а короткое касание открывает проект', async ({ page }) => {
    test.setTimeout(90_000);
    await enter(page, 'owner');
    await openBoard(page);
    await expect(page.locator('[data-project-stage="install"] [data-project-id="ui_project"]')).toBeVisible();
    // Колонка шире окна. Стык «Предложение» и «Монтаж» держим в середине,
    // иначе точка отпускания за краем и жест садится не в ту колонку.
    await page.evaluate(() => {
      const proposal = document.querySelector('[data-project-stage="proposal"]');
      const card = document.querySelector('[data-project-id="ui_project"]');
      const board = proposal?.parentElement;
      const column = card?.closest('[data-project-stage]');
      if (!(proposal instanceof HTMLElement) || !(board instanceof HTMLElement) || !(column instanceof HTMLElement)) return;
      // Стык колонок — в середине доски, подальше от края, где жест сам прокручивает доску.
      const mid = (proposal.offsetLeft + proposal.offsetWidth + column.offsetLeft) / 2;
      board.scrollLeft = Math.max(0, mid - board.clientWidth / 2);
    });
    const points = await page.evaluate(() => {
      const spot = (selector: string, stage: string) => {
        const el = document.querySelector(selector);
        const column = selector.includes('project-id') ? el?.closest('[data-project-stage]') : el;
        const board = column?.parentElement;
        if (!(column instanceof HTMLElement) || !(board instanceof HTMLElement)) return null;
        const rect = column.getBoundingClientRect();
        const frame = board.getBoundingClientRect();
        const left = Math.max(rect.left + 20, frame.left + 48, 8);
        const right = Math.min(rect.right - 20, frame.right - 48, window.innerWidth - 8);
        const top = Math.max(rect.top + 36, frame.top + 12, 8);
        const bottom = Math.min(rect.bottom - 16, frame.bottom - 12, window.innerHeight - 96);
        let best: { x: number; y: number } | null = null;
        for (let y = top; y < bottom; y += 6) {
          for (let x = left; x < right; x += 6) {
            const hit = document.elementFromPoint(x, y)?.closest('[data-project-stage]')?.getAttribute('data-project-stage');
            if (hit !== stage) continue;
            // Берём внутренние края соседних колонок: короткий жест не долетает до следующей.
            const nearer = stage === 'proposal' ? !best || x > best.x : !best || x < best.x;
            if (nearer) best = { x, y };
          }
        }
        return best;
      };
      return { from: spot('[data-project-id="ui_project"]', 'install'), to: spot('[data-project-stage="proposal"]', 'proposal') };
    });
    if (!points.from || !points.to) throw new Error(`нет видимой точки для жеста: ${JSON.stringify(points)}`);
    const { x, y } = points.from;
    const { x: tx, y: ty } = points.to;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', point?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    await touch('touchStart', { x, y });
    await page.waitForTimeout(550);
    await touch('touchMove', { x: x + 3, y: y + 3 });
    const steps = 8;
    for (let i = 1; i <= steps; i += 1) {
      await touch('touchMove', { x: x + ((tx - x) * i) / steps, y: y + ((ty - y) * i) / steps });
    }
    await page.waitForTimeout(300);
    await touch('touchEnd');
    await expect(page.locator('[data-project-stage="proposal"] [data-project-id="ui_project"]')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page).not.toHaveURL(/#project\//);

    await page.locator('[data-project-id="ui_project"]').tap();
    await expect(page).toHaveURL(/#project\/ui_project\/overview$/);
  });
});
