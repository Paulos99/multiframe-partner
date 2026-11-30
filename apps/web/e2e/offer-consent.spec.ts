import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:4181';
const SHOTS = '/opt/cursor/artifacts';

async function tokenOf(request: APIRequestContext, login: string) {
  const res = await request.post(`${API}/auth/login`, {
    data: { login, password: 'ui-fixture-password-only' },
  });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { token: string }).token;
}

async function enter(page: Page) {
  await page.goto('/');
  await page.getByLabel('Логин', { exact: true }).fill('ui.owner');
  await page.getByLabel('Пароль', { exact: true }).fill('ui-fixture-password-only');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  await page.getByRole('region', { name: 'Список проектов' }).getByRole('button', { name: 'Тестовая квартира' }).first().click();
  await page.getByRole('tab', { name: 'Документы' }).click();
  await expect(page.getByTestId('offer-link-panel')).toBeVisible();
}

test('клиент открывает КП по ссылке, соглашается, менеджер переводит проект', async ({ page, browser, request }) => {
  test.setTimeout(120000);
  await request.post(`${API}/__reset`);
  const owner = await tokenOf(request, 'ui.owner');
  const auth = { Authorization: `Bearer ${owner}` };
  const room = await request.patch(`${API}/objects/ui_crew_room`, {
    headers: auth,
    data: {
      room: {
        areaM2: 24,
        answers: {
          roomType: 'living',
          ceilingAreaM2: 24,
          slabType: 'monolith',
          slabThickness: 'about_200_250',
          houseType: 'monolith',
          objectStage: 'renovation',
          noisyNeighbors: 'often_noisy',
          noiseKind: 'impact',
        },
      },
    },
  });
  expect(room.ok()).toBeTruthy();
  const project = await request.patch(`${API}/projects/ui_project`, {
    headers: auth,
    data: {
      status: 'proposal',
      description: 'ВнутренняяЗаметкаСекрет',
      clientPhone: '+7 900 555-01-02',
    },
  });
  expect(project.ok()).toBeTruthy();

  await enter(page);
  await page.getByTestId('offer-link-issue').click();
  const urlBox = page.getByTestId('offer-link-url');
  await expect(urlBox).toBeVisible();
  const url = await urlBox.inputValue();
  expect(url).toMatch(/#\/k\/[A-Za-z0-9_-]{32}$/);
  await page.screenshot({ path: `${SHOTS}/offer-manager-desktop.png`, fullPage: true });

  const client = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await client.goto(url);
  await expect(client.getByRole('heading', { name: 'Коммерческое предложение' })).toBeVisible();
  await expect(client.getByTestId('offer-stage')).toHaveText('КП');
  await expect(client.getByTestId('offer-room')).toHaveCount(2);
  await expect(client.getByText('Гостиная')).toBeVisible();
  await expect(client.getByTestId('offer-total')).toContainText('175');
  await expect(client.getByText('С MultiFrame')).toBeVisible();
  const clientText = await client.locator('body').innerText();
  for (const secret of ['555-01-02', 'ВнутренняяЗаметкаСекрет', 'ui.owner', 'ui_owner', 'ui_org']) {
    expect(clientText, secret).not.toContain(secret);
  }
  await client.screenshot({ path: `${SHOTS}/offer-client-desktop.png`, fullPage: true });
  await client.setViewportSize({ width: 390, height: 844 });
  await client.screenshot({ path: `${SHOTS}/offer-client-mobile.png`, fullPage: true });
  await client.setViewportSize({ width: 1280, height: 900 });

  const downloadPromise = client.waitForEvent('download', { timeout: 60000 });
  await client.getByTestId('offer-download').click();
  expect((await downloadPromise).suggestedFilename()).toMatch(/Коммерческое предложение.*\.pdf$/);

  await client.getByTestId('offer-agree').click();
  await expect(client.getByTestId('offer-agreed')).toBeVisible();
  await expect(client.getByTestId('offer-stage')).toHaveText('Договор');
  await client.screenshot({ path: `${SHOTS}/offer-client-agreed.png`, fullPage: true });

  await page.reload();
  await page.getByRole('tab', { name: 'Проекты', exact: true }).click();
  await page.getByRole('region', { name: 'Список проектов' }).getByRole('button', { name: 'Тестовая квартира' }).first().click();
  await page.getByRole('tab', { name: 'Документы' }).click();
  await expect(page.getByTestId('offer-link-status')).toContainText('Клиент открыл предложение');
  await expect(page.getByTestId('offer-link-status')).toContainText('Клиент согласен');
  await page.screenshot({ path: `${SHOTS}/offer-manager-agreed.png`, fullPage: true });
  await page.getByTestId('offer-link-move').click();
  await expect(page.getByTestId('offer-link-move')).toHaveCount(0);

  await page.getByTestId('offer-link-disable').click();
  await page.getByRole('button', { name: 'Отключить', exact: true }).click();
  await expect(page.getByTestId('offer-link-off')).toBeVisible();

  await client.reload();
  await expect(client.getByTestId('offer-unavailable')).toBeVisible();
  await client.close();
});
