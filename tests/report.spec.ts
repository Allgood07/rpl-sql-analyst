import { expect, test, type Page } from '@playwright/test';
import { chooseClub } from './choose-club';

test('Аудит выездов: неполный отчёт, два решения, доказательство, тур и архив', async ({ page }) => {
  const b = (name: string) => page.getByRole('button', { name, exact: true });
  const h = (name: string) => page.getByRole('heading', { name, exact: true });
  const field = page.getByRole('textbox', { name: 'Твой SQL-запрос' });
  const coach = page.locator('.coach');
  const summary = page.locator('#report-comparison');
  await page.goto('/#career');
  await chooseClub(page, 'Рубин');
  await page.getByRole('radio', { name: 'Сразу к делу' }).check();
  await page.getByLabel('Код сезона (необязательно)').fill('v1-audit1');
  await b('Начать сезон').click();
  await b('Открыть аудит отчёта').click();
  const opponent = (await coach.innerText()).match(/соперник «([^»]+)»/)![1];
  const intern = (await page.locator('.work-sql').textContent())!;
  await expect(h('Тренировочный пример')).toHaveCount(0);
  await b('Запустить отчёт стажёра').click();
  await page.getByRole('radio', { name: /Выезд, в котором соперник не забил/ }).check();
  await b('Проверить предположение').click();
  await b('Исправить отчёт').click();
  await expect(field).toHaveValue('');
  await field.fill(intern);
  await b('Запустить запрос').click();
  await expect(page.getByText(/В отчёте не все выезды/)).toBeVisible();
  await expect(b('Сравнить отчёты')).toHaveCount(0);

  const direct = `SELECT match_id AS 'Матч QA',round_no,home_team,away_goals FROM matches WHERE away_team='${opponent}' ORDER BY match_id DESC;`;
  const joined = `SELECT m.match_id AS 'Матч QA',m.round_no,m.home_team,COUNT(g.event_id) AS goals FROM matches m
LEFT JOIN goal_events g ON g.match_id=m.match_id AND g.scoring_team=m.away_team AND g.venue='away'
WHERE m.away_team='${opponent}' GROUP BY m.match_id ORDER BY m.match_id;`;
  await field.fill(direct);
  await b('Запустить запрос').click();
  await b('Сравнить отчёты').click();
  const initial = await summary.getByRole('table').nth(1).locator('tbody tr').allInnerTexts();
  await b('К редактору').click();
  await field.fill(joined);
  await expect(b('Сравнить отчёты')).toHaveCount(0);
  await b('Запустить запрос').click();
  await b('Сравнить отчёты').click();
  const tables = await summary.getByRole('table').allInnerTexts();
  const restored = await summary.getByRole('table').nth(1).locator('tbody tr').allInnerTexts();
  expect(restored).toEqual([...initial].reverse());
  const delta = await summary.locator('.report-delta').innerText();
  const citation = delta.match(/Матч (\d+)/)![1];
  const claim = page.getByRole('radio', {name:/не забивал хотя бы в одном/});
  const note = await claim.evaluate((el: HTMLInputElement) => el.labels![0].innerText.trim());
  await claim.check();
  const scoring = await summary.getByRole('table').nth(1).locator('tbody tr').evaluateAll(trs => trs.map(tr => [...tr.querySelectorAll('td')].map(td=>td.innerText)).find(row=>Number(row[3])>0)![0]);
  const citations = page.getByRole('group', {name:'Встреча для ссылки в записке'});
  await citations.getByRole('radio', {name:new RegExp(`^Матч ${scoring} ·`)}).check();
  await b('Отправить записку').click();
  await expect(page.getByRole('alert').filter({hasText:'пропущенный выезд'})).toBeVisible();
  await citations.getByRole('radio', {name:new RegExp(`^Матч ${citation} ·`)}).check();
  await b('Отправить записку').click();
  await h('Сохранённый аудит').waitFor();
  await expect(b('Попробовать без футбола')).toBeVisible();
  // Play without opening the optional exercise.
  await b('Сыграть тур').click();
  await h('Тур 4 сыгран').waitFor();
  await expect(page.getByText(note, {exact:true})).toBeVisible();
  await page.reload();
  await h('Следующий матч · тур 5').waitFor();
  await b('Последний матч').click();
  await b('Открыть предматчевый разбор').click();
  await expect(h('Сохранённый аудит')).toBeVisible();
  expect(await page.locator('pre[aria-label="SQL стажёра"]').textContent()).toBe(intern);
  expect(await page.locator('pre[aria-label="Мой SQL"]').textContent()).toBe(joined);
  expect(await summary.getByRole('table').allInnerTexts()).toEqual(tables);
  expect(await summary.locator('.report-delta').innerText()).toBe(delta);
  await expect(page.getByText(note,{exact:true})).toBeVisible();
  await expect(page.locator('.review-body')).toContainText(`Матч ${citation}`);
  await b('Попробовать без футбола').click();
  await expect(field).toHaveValue('');
  await field.fill('SELECT c.client_id,c.name FROM clients c WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.client_id=c.client_id);');
  await b('Запустить запрос').click();
  await expect(page.getByText('Результат верен: показаны клиенты без заказов.',{exact:true})).toBeVisible();
  await expect(page.getByText(/клиенты без заказов не попадут/)).toBeVisible();
  await b('К сохранённому делу').click();
  expect(await summary.getByRole('table').allInnerTexts()).toEqual(tables);
  await b('К календарю клуба').click();
  await expect(h('Следующий матч · тур 5')).toBeVisible();
  await b('Папка аналитика').click();
  await b('Открыть разбор').click();
  await expect(h('Сохранённый аудит')).toBeVisible();
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const sql = (page: Page) => page.getByRole('textbox', { name: 'Твой SQL-запрос' });

async function startProbe(page: Page) {
  await page.getByRole('radio', { name: 'Учу SQL' }).check();
  await page.getByLabel('Код сезона (необязательно)').fill('v1-probe1');
  await button(page, 'Начать сезон').click();
  await button(page, 'Открыть аудит отчёта').click();
}

async function prepareComparison(page: Page) {
  const opponent = (await page.locator('.coach').innerText()).match(/соперник «([^»]+)»/)![1];
  await button(page, 'Запустить отчёт стажёра').click();
  await page.getByRole('radio', { name: 'Выезд, в котором соперник не забил.' }).check();
  await button(page, 'Проверить предположение').click();
  await button(page, 'Исправить отчёт').click();
  await sql(page).fill(`SELECT match_id,round_no,home_team,away_goals FROM matches WHERE away_team='${opponent}';`);
  await button(page, 'Запустить запрос').click();
  await expect(button(page, 'Сравнить отчёты')).toBeEnabled();
}

for (const width of [390, 1280]) {
  test(`Сравнение на ${width} px: Enter фокусирует отчёт игрока при открытой помощи`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#career');
    await chooseClub(page, 'Динамо');
    await startProbe(page);
    await button(page, 'Разобранный пример').click();
    await button(page, 'Выполнить тренировочное сравнение').click();
    const training = page.locator('#training-comparison');
    await expect(training.getByRole('table')).toHaveCount(3);
    await prepareComparison(page);
    await button(page, 'Сравнить отчёты').press('Enter');
    const player = page.locator('#report-comparison');
    const playerHeading = player.getByRole('heading', { level: 2 });
    await expect(playerHeading).toBeFocused();
    await expect(playerHeading).toBeInViewport({ ratio: 1 });
    await expect(playerHeading).toHaveText('Сравнение моего отчёта с отчётом стажёра');
    await expect(page.locator('#report-comparison')).toHaveCount(1);
    await expect(training.getByRole('heading', { name: 'Тренировочное сравнение' })).toBeVisible();
    await expect(training.getByText(/Полный отчёт опровергает вывод/)).toBeVisible();
    await expect(player.getByText(/Отчёты совпали/)).toBeVisible();
    await expect(button(page, 'Скрыть помощь')).toBeVisible();
  });
}

async function saveProbe(page: Page) {
  await prepareComparison(page);
  await button(page, 'Сравнить отчёты').click();
  await page.getByRole('radio', { name: /полный календарь подтверждает/ }).check();
  await button(page, 'Отправить записку').click();
  await expect(page.getByRole('heading', { name: 'Сохранённый аудит' })).toBeVisible();
}

async function openProbeInterview(page: Page) {
  await button(page, 'Открыть сравнение отчётов').click();
  await button(page, 'Попробовать без футбола').click();
}

async function interviewArchiveSnapshot(page: Page) {
  return {
    note: await page.locator('.review-body').innerText(),
    queries: await page.locator('pre[aria-label]').allTextContents(),
    results: await page.locator('#report-comparison').getByRole('table').allInnerTexts(),
  };
}

test('Черновик собеседования: автосохранение текста по аудиту, без результата и с защитой от старой вкладки', async ({ page, context }) => {
  await page.goto('/#career');
  await chooseClub(page, 'Динамо');
  await startProbe(page);
  await saveProbe(page);
  const archive = await interviewArchiveSnapshot(page);
  await button(page, 'Попробовать без футбола').click();
  const unfinished = '\nSELECT\n  ';
  await sql(page).fill(unfinished);
  await button(page, 'К сохранённому делу').click();
  await button(page, 'Попробовать без футбола').click();
  await expect(sql(page)).toHaveValue(unfinished, { timeout: 2000 });

  const invalid = 'SELECT несуществующий_столбец FROM clients;';
  await sql(page).fill(invalid);
  await button(page, 'Запустить запрос').click();
  await expect(page.getByText(/нет столбца/)).toBeVisible();
  await page.reload();
  await openProbeInterview(page);
  await expect(sql(page)).toHaveValue(invalid);
  await expect(page.locator('.editor + :is(.result, .feedback)')).toHaveCount(0);

  const oldTab = await context.newPage();
  await oldTab.goto('/#career');
  await openProbeInterview(oldTab);
  await expect(sql(oldTab)).toHaveValue(invalid);
  const corrected = 'SELECT client_id, name FROM clients WHERE client_id NOT IN (SELECT client_id FROM orders);';
  await sql(page).fill(corrected);
  await button(page, 'Запустить запрос').click();
  await expect(page.getByText('Результат верен: показаны клиенты без заказов.', { exact: true })).toBeVisible();
  await sql(oldTab).fill('SELECT 0;');
  await expect(oldTab.getByRole('alert')).toContainText('Этот черновик изменился в другой вкладке');
  await oldTab.close();
  await button(page, 'К сохранённому делу').click();
  expect(await interviewArchiveSnapshot(page)).toEqual(archive);
  await button(page, 'Попробовать без футбола').click();
  await expect(sql(page)).toHaveValue(corrected);
  await expect(page.locator('.editor + :is(.result, .feedback)')).toHaveCount(0);
  await button(page, 'К сохранённому делу').click();
  await button(page, 'К календарю клуба').click();
  await expect(page.getByRole('heading', { name: 'Следующий матч · тур 4' })).toBeVisible();

  // Same club, seed and round, but a new season and a different saved audit.
  await button(page, 'Новый сезон').click();
  await startProbe(page);
  await saveProbe(page);
  await button(page, 'Попробовать без футбола').click();
  await expect(sql(page)).toHaveValue('');
});
