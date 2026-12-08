import { expect, test, type Page } from '@playwright/test';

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

async function openMenu(page: Page) {
  const button = page.getByRole('button', { name: 'Кабинеты', exact: true });
  const menu = page.getByRole('menu', { name: 'Демо-кабинеты' });
  if (!(await menu.isVisible())) await button.click();
  await expect(menu).toBeVisible();
  return { button, menu };
}

async function switchRole(page: Page, role: (typeof ROLES)[number]) {
  const { menu } = await openMenu(page);
  await menu.getByRole('menuitemradio', { name: role.label }).click();
  await expect(page.getByRole('complementary', { name: 'Разделы кабинета' })).toBeVisible();
  await expect(page.getByRole('heading', { name: role.heading }).first()).toBeVisible();
  await expect(page.getByText(role.proof).first()).toBeVisible();
  await expect(page.getByText(role.detail).first()).toBeVisible();
  const again = await openMenu(page);
  await expect(again.menu.getByRole('menuitemradio', { name: role.label })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(again.menu).toBeHidden();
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
    await expect(page.getByRole('button', { name: 'Кабинеты', exact: true })).toBeVisible();
    for (const role of ROLES) await switchRole(page, role);
    await openMenu(page);
    const placed = await page.evaluate(() => {
      const dock = document.querySelector('[data-mf-switch]');
      const nav = document.querySelector('[aria-label="Разделы кабинета"]');
      const box = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      };
      return { dock: box(dock), nav: box(nav), height: window.innerHeight };
    });
    expect(placed.dock).not.toBeNull();
    expect(placed.nav).not.toBeNull();
    const dock = placed.dock!;
    const nav = placed.nav!;
    const gap = 4;
    const overlapsNav = dock.bottom > nav.top + gap && dock.top < nav.bottom - gap && dock.right > nav.left + gap && dock.left < nav.right - gap;
    expect(overlapsNav).toBe(false);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.waitForFunction(() =>
      [...document.querySelectorAll('body *')].every((el) => {
        const r = el.getBoundingClientRect();
        if (r.width < window.innerWidth * 0.8 || r.height < window.innerHeight * 0.5) return true;
        return Number(getComputedStyle(el).opacity) > 0.95;
      }),
    );
    await page.screenshot({
      path: `test-results/cabinet-switch-${viewport.width}.png`,
      fullPage: false,
      animations: 'disabled',
    });
  });
}
