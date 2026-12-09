import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoSignIn } from './demo-login';

const ROLES = [
  {
    label: 'Партнёр (владелец компании)',
    heading: /Андрей/,
    proof: 'Ближайшие комнаты',
    detail: /\d+ комнат/,
  },
  {
    label: 'Менеджер партнёра',
    heading: /Елена/,
    proof: 'Ближайшие комнаты',
    detail: /\d+ комнат/,
  },
  {
    label: 'Замерщик',
    heading: /Игорь/,
    proof: 'на замер',
    detail: /Фёдорова|Громов|Белова/,
  },
  {
    label: 'Монтажник/бригада',
    heading: /Павел/,
    proof: 'на монтаж',
    detail: /Сидорова/,
  },
  {
    label: 'Менеджер StP',
    heading: 'Обучение',
    proof: 'Материалы',
    detail: 'Презентации',
  },
  {
    label: 'Админ StP',
    heading: /Марина/,
    proof: 'Потолки Столицы',
    detail: 'Москва',
  },
] as const;

const buttonOf = (page: Page) => page.getByRole('button', { name: 'Кабинеты', exact: true });

async function dismissCornerPrompt(page: Page) {
  const later = page.getByRole('button', { name: 'Не сейчас' });
  if ((await later.count()) > 0 && (await later.isVisible())) await later.click();
}

async function openMenu(page: Page) {
  await dismissCornerPrompt(page);
  const button = buttonOf(page);
  const menu = page.getByRole('menu', { name: 'Демо-кабинеты' });
  if (!(await menu.isVisible())) await button.click();
  await expect(menu).toBeVisible();
  return { button, menu };
}

async function scrollHome(page: Page, edge: 'start' | 'end') {
  await page.evaluate((where) => {
    const home = document.querySelector('[data-cabinet-home]');
    let node: Element | null = home;
    let scroller: Element | null = null;
    while (node) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) {
        scroller = node;
        break;
      }
      node = node.parentElement;
    }
    const top = where === 'start' ? 0 : 1e7;
    if (scroller) scroller.scrollTop = top;
    else window.scrollTo(0, top);
  }, edge);
}

async function switchRole(page: Page, role: (typeof ROLES)[number]) {
  const { menu } = await openMenu(page);
  await menu.getByRole('menuitemradio', { name: role.label }).click();
  // Вход идёт через API стенда (с одним повтором при сбое связи): ждём, пока меню закроется.
  await expect(menu).toBeHidden({ timeout: 15000 });
  await expect(page.getByRole('complementary', { name: 'Разделы кабинета' })).toBeVisible();
  await expect(page.getByRole('heading', { name: role.heading }).first()).toBeVisible();
  await expect(page.getByText(role.proof).first()).toBeVisible();
  await expect(page.getByText(role.detail).first()).toBeVisible();
  const again = await openMenu(page);
  await expect(again.menu.getByRole('menuitemradio', { name: role.label })).toHaveAttribute('aria-checked', 'true');
  const label = again.menu.locator('span', { hasText: role.label }).first();
  const wrapped = await label.evaluate((el) => el.scrollWidth > el.clientWidth + 1 || el.getClientRects().length > 1);
  expect(wrapped).toBe(false);
  await page.keyboard.press('Escape');
  await expect(again.menu).toBeHidden();
}

/** Кнопка висит поверх интерфейса: её наличие не сдвигает вёрстку главного экрана. */
async function assertLayoutUnchanged(page: Page) {
  const snapshot = () =>
    page.evaluate(() => {
      const home = document.querySelector('[data-cabinet-home]');
      if (!home) return null;
      const style = getComputedStyle(home);
      const nodes = [home, ...home.querySelectorAll('button, a, h2, h3')].slice(0, 40);
      return {
        padding: `${style.paddingTop}|${style.paddingRight}|${style.paddingBottom}|${style.paddingLeft}`,
        boxes: nodes.map((el) => {
          const r = el.getBoundingClientRect();
          return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',');
        }),
      };
    });
  const withSwitch = await snapshot();
  expect(withSwitch).not.toBeNull();
  await page.evaluate(() => {
    document.querySelectorAll<HTMLElement>('[data-mf-switch]').forEach((el) => {
      el.style.visibility = 'hidden';
      el.dataset.mfHidden = '1';
    });
  });
  const hidden = await snapshot();
  await page.evaluate(() => {
    document.querySelectorAll<HTMLElement>('[data-mf-switch]').forEach((el) => {
      el.style.visibility = '';
      delete el.dataset.mfHidden;
    });
  });
  expect(withSwitch).toEqual(hidden);
  const fixed = await page.evaluate(() => {
    const dock = document.querySelector('[data-mf-switch]');
    return dock ? getComputedStyle(dock).position : null;
  });
  expect(fixed).toBe('fixed');
}

function intersects(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function box(locator: Locator) {
  const value = await locator.boundingBox();
  expect(value).not.toBeNull();
  return value!;
}

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
] as const) {
  test(`переключение кабинетов на ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.route('**/auth/login', (route) => route.abort());
    await page.route('**/auth/me', (route) => route.abort());
    await page.goto('/?demo=1');
    await expect(page.getByLabel('Логин', { exact: true })).toBeVisible();
    await expect(buttonOf(page)).toHaveCount(0);

    await demoSignIn(page, 'owner');
    const button = buttonOf(page);
    await expect(button).toBeVisible();

    await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
    await expect(button).toBeHidden();
    await page.getByRole('tab', { name: 'Сегодня', exact: true }).click();
    await expect(button).toBeVisible();

    await page.getByRole('button', { name: 'Калькулятор', exact: true }).click();
    await expect(button).toBeHidden();
    await page.getByRole('button', { name: 'Кабинет', exact: true }).click();
    await expect(button).toBeVisible();

    if (viewport.width <= 640) {
      await page.getByRole('tab', { name: 'Профиль', exact: true }).click();
      await expect(button).toBeHidden();
      await page.getByRole('tab', { name: 'Сегодня', exact: true }).click();
    } else {
      await page.getByRole('button', { name: 'Мой профиль' }).click();
      await expect(button).toBeHidden();
      await page.keyboard.press('Escape');
    }
    await expect(button).toBeVisible();

    const trigger = await box(button);
    expect(trigger.width).toBeGreaterThanOrEqual(44);
    expect(trigger.width).toBeLessThanOrEqual(46);
    expect(trigger.height).toBeGreaterThanOrEqual(44);
    expect(trigger.height).toBeLessThanOrEqual(46);

    for (const role of ROLES) {
      await switchRole(page, role);
      if (viewport.width <= 640) {
        await scrollHome(page, 'start');
        await assertLayoutUnchanged(page);
      }
      if (viewport.width === 1440 && (role.label === 'Замерщик' || role.label === 'Монтажник/бригада')) {
        const { menu } = await openMenu(page);
        const menuBox = await box(menu);
        expect(menuBox.width).toBeLessThanOrEqual(260);
        for (const name of ['Проблемомер', 'Калькулятор'] as const) {
          const target = await box(page.getByRole('button', { name, exact: true }));
          expect(intersects(menuBox, target)).toBe(false);
        }
        const title = await box(page.getByRole('heading', { name: 'Для комнаты', exact: true }));
        expect(intersects(menuBox, title)).toBe(false);
        const fab = await box(button);
        expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(fab.y + 8);
        expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(fab.x + fab.width + 8);
        await page.keyboard.press('Escape');
      }
    }

    await openMenu(page);
    const placed = await page.evaluate(() => {
      const dock = document.querySelector('[data-mf-switch]');
      const nav = document.querySelector('[aria-label="Разделы кабинета"]');
      const rect = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      };
      return { dock: rect(dock), nav: rect(nav), width: window.innerWidth, height: window.innerHeight };
    });
    expect(placed.dock).not.toBeNull();
    expect(placed.nav).not.toBeNull();
    const dock = placed.dock!;
    const nav = placed.nav!;
    const gap = 4;
    const overlapsNav = dock.bottom > nav.top + gap && dock.top < nav.bottom - gap && dock.right > nav.left + gap && dock.left < nav.right - gap;
    expect(overlapsNav).toBe(false);
    expect(placed.width - dock.right).toBeLessThanOrEqual(32);
    if (viewport.width <= 640) {
      const sheet = page.getByRole('dialog', { name: 'Демо-кабинеты' });
      await expect(sheet).toBeVisible();
      const close = sheet.getByRole('button', { name: 'Закрыть', exact: true });
      const closeBox = await box(close);
      expect(closeBox.width).toBeGreaterThanOrEqual(44);
      expect(closeBox.height).toBeGreaterThanOrEqual(44);
      await page.mouse.click(12, 12);
      await expect(sheet).toBeHidden();
      await openMenu(page);
      await close.click();
      await expect(sheet).toBeHidden();
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.waitForFunction(() =>
      [...document.querySelectorAll('body *')].every((el) => {
        const r = el.getBoundingClientRect();
        if (r.width < window.innerWidth * 0.8 || r.height < window.innerHeight * 0.5) return true;
        return Number(getComputedStyle(el).opacity) > 0.95;
      }),
    );
    if (viewport.width <= 640) await openMenu(page);
    await page.screenshot({
      path: `test-results/cabinet-switch-${viewport.width}.png`,
      fullPage: false,
      animations: 'disabled',
    });
  });
}
