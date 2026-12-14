import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { login, openProjects, shot } from '../src/cabinet';
import { installReadOnlyGuard, summarizeWrites, type WriteHit } from '../src/guard';
import type { RoleCase } from '../src/env';

/**
 * Автотест прода после выкатки (OpenSpec deploy-smoke-check).
 * Входит скрытым аккаунтом «Проверка СТП», открывает проекты и калькулятор. Ничего не сохраняет:
 * guard обрывает любую запись, кроме входа, а события аналитики отвечает локально.
 * Запускается только workflow «Prod smoke» (PROD_SMOKE=1), в обычном e2e smoke пропускается.
 */
const ARTIFACTS = path.join(process.cwd(), 'artifacts');
const STEP_FILE = path.join(ARTIFACTS, 'prod-smoke-step.txt');

const checkRole: RoleCase = {
  id: 'owner',
  loginEnv: 'STP_CHECK_LOGIN',
  passwordEnv: 'STP_CHECK_PASSWORD',
  title: /.*/,
  homeText: 'Сегодня',
  objectsHeading: 'Проекты',
};

test.skip(process.env.PROD_SMOKE !== '1', 'Только для workflow Prod smoke (PROD_SMOKE=1)');

test('прод: вход «Проверка СТП», проекты, калькулятор', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Достаточно одного прогона на десктопе');
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const hits: WriteHit[] = [];
  await installReadOnlyGuard(page, hits);
  let step = 'вход';
  const mark = (name: string) => {
    step = name;
    fs.writeFileSync(STEP_FILE, name);
  };
  try {
    mark('вход');
    await login(page, checkRole);

    mark('список проектов');
    const projects = await openProjects(page);
    expect(projects, 'Список проектов должен открыться').toBe('opened');

    mark('калькулятор');
    await page.getByRole('tab', { name: 'Инструменты', exact: true }).click();
    await page.getByRole('button', { name: 'Открыть Калькулятор' }).first().click();
    await expect(page.getByText('Калькулятор', { exact: true }).first()).toBeVisible();

    mark('без записи');
    expect(summarizeWrites(hits), 'Автотест не должен ничего сохранять').toEqual([]);
    fs.rmSync(STEP_FILE, { force: true });
  } catch (error) {
    await shot(page, info, `fail-${step.replace(/\s+/g, '-')}`).catch(() => undefined);
    throw error;
  }
});
