import { expect, test, type Page } from '@playwright/test';
import { chooseClub } from './choose-club';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const sql = (p: Page) => p.getByRole('textbox', { name: 'Твой SQL-запрос' });
const start = async (page: Page, seed = 'v1-case') => {
  await page.goto('/#career');
  await chooseClub(page, 'Рубин');
  await page.getByRole('radio', { name: 'Сразу к делу' }).check();
  await page.getByLabel('Код сезона (необязательно)').fill(seed);
  await button(page, 'Начать сезон').click();
  await expect(page.getByRole('heading', {name:'Следующий матч · тур 4'})).toBeVisible();
};

async function caseSnapshot(page: Page) {
  const panels = page.locator('.work-run');
  await expect(panels).toHaveCount(2);
  return {
    sql: await panels.locator('pre').allTextContents(),
    rows: await panels.getByRole('table').allInnerTexts(),
    proof: await page.locator('.saved-proof li').allInnerTexts(),
    note: await page.locator('.review-body .coach-answer').innerText(),
  };
}

test('Дело перед дерби: два запроса, проверка доказательств, тур и неизменный архив', async ({page}) => {
  await start(page);
  await button(page, 'Открыть дело').click();
  const coach = (await page.locator('.coach').innerText()).match(/соперник «([^»]+)»/)![1];
  const halves = `SELECT half AS Тайм, COUNT(event_id) AS Голы FROM goal_halves WHERE scoring_team='${coach}' GROUP BY half ORDER BY half DESC;`;
  const matches = `SELECT COUNT(DISTINCT match_id) AS Встречи FROM goal_events WHERE '${coach}'=scoring_team AND minute>=46;`;
  await expect(sql(page)).toHaveValue('');
  await sql(page).fill(halves);
  await button(page, 'Запустить запрос').click();
  await button(page, 'К запросу 2').click();
  await expect(sql(page)).toHaveValue('');
  await sql(page).fill(matches);
  await button(page, 'Запустить запрос').click();
  await button(page, 'К записке').click();
  const byHalf = page.getByRole('table', {name:'Голы по таймам'});
  const byMatch = page.getByRole('table', {name:'Матчи с голами после перерыва'});
  const rc = await byHalf.locator('tbody tr').evaluateAll(rows => rows.map(row => [...(row as HTMLTableRowElement).cells].slice(1).map(c => Number(c.textContent))));
  const first = rc.find(row => row[0] === 1)?.[1] ?? 0;
  const second = rc.find(row => row[0] === 2)?.[1] ?? 0;
  const claim = second > first ? /После перерыва голов больше/ : second < first ? /После перерыва голов меньше/ : /По таймам голов поровну/;
  const beforeRows = await page.locator('.evidence-grid tbody').allInnerTexts();
  await page.getByRole('radio', {name:claim}).check();
  await byHalf.getByRole('checkbox').first().check();
  await button(page, 'Отправить записку').click();
  await expect(page.getByRole('alert').filter({hasText:'число встреч'})).toBeVisible();
  await expect(button(page, 'Сыграть тур')).toHaveCount(0);
  await button(page, 'К запросу 2').click();
  await sql(page).fill(matches + ' ');
  await expect(button(page, 'К записке')).toHaveCount(0);
  await button(page, 'Запустить запрос').click();
  await button(page, 'К записке').click();
  await expect(page.getByRole('checkbox', {checked:true})).toHaveCount(0);
  await page.getByRole('radio', {name:claim}).check();
  for (const box of await page.getByRole('checkbox').all()) await box.check();
  expect(await page.locator('.evidence-grid tbody').allInnerTexts()).toEqual(beforeRows);
  const proofCount = await byHalf.getByRole('checkbox').count() + await byMatch.getByRole('checkbox').count();
  await button(page, 'Отправить записку').click();
  const saved = await caseSnapshot(page);
  expect(saved.sql).toEqual([halves, matches + ' ']);
  expect(saved.proof).toHaveLength(proofCount);
  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
  expect(saved.rows.map(r => normalize(r.split('\n').slice(1).join('\n')))).toEqual(beforeRows.map(normalize));
  await button(page, 'Сыграть тур').click();
  await expect(page.getByRole('heading', {name:'Тур 4 сыгран'})).toBeVisible();
  await expect(page.getByText(saved.note, {exact:true})).toBeVisible();
  await button(page, 'Повторить анализ после тура').click();
  await expect(page.getByRole('table')).toHaveCount(2);
  await page.reload();
  await button(page, 'Папка аналитика').click();
  await button(page, 'Открыть разбор').click();
  expect(await caseSnapshot(page)).toEqual(saved);
});

test('Свободный кабинет: ошибка, пустая таблица, свежая находка и сохранения двух вкладок', async ({page, context}) => {
  await start(page, 'v1-freeqa');
  await button(page,'Свободный кабинет').click();
  const other = await context.newPage();
  await other.goto('/#career');
  await button(other,'Свободный кабинет').click();
  const run = async (p: Page, query: string) => { await sql(p).fill(query); await button(p,'Запустить запрос').click(); };
  await run(page,'SELECT отсутствует FROM matches;');
  await expect(page.getByText(/нет столбца/)).toBeVisible();
  await expect(sql(page)).toHaveValue('SELECT отсутствует FROM matches;');
  await run(page,'SELECT match_id FROM matches WHERE round_no > 3;');
  await expect(page.getByText('Запрос вернул 0 строк.')).toBeVisible();
  await expect(button(page,'Сохранить находку')).toBeEnabled();
  const query = 'SELECT MAX(round_no) AS Последний, COUNT(*) AS Матчей FROM matches;';
  await run(page,query);
  await expect(page.getByRole('columnheader',{name:'Последний'})).toBeVisible();
  await sql(page).fill(query+' ');
  await expect(button(page,'Сохранить находку')).toBeDisabled();
  await run(page,query);
  await expect(button(page,'Сохранить находку')).toBeEnabled();
  const table = await page.getByRole('table').innerText();
  await page.getByLabel('Название',{exact:true}).fill('Мой вопрос QA');
  await page.getByLabel('Короткая заметка').fill('Это наблюдение, не записка штабу.');
  await button(page,'Сохранить находку').click();
  await expect(page.getByRole('heading',{name:'Авторское наблюдение'})).toBeVisible();
  await expect(button(page,'Сыграть тур')).toHaveCount(0);
  await run(other,query);
  await expect(button(other,'Сохранить находку')).toBeEnabled();
  await other.getByLabel('Название',{exact:true}).fill('Вопрос старой вкладки');
  await other.getByLabel('Короткая заметка').fill('Эта работа не затирает первую.');
  await button(other,'Сохранить находку').click();
  await expect(other.getByRole('heading',{name:'Авторское наблюдение'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Следующий матч · тур 4'})).toBeVisible();
  await button(page,'Новый сезон').click();
  await page.getByLabel('Код сезона (необязательно)').fill('v1-freenext');
  await button(page,'Начать сезон').click();
  await button(page,'Папка аналитика').click();
  await expect(button(page,'Открыть находку')).toHaveCount(2);
  await page.locator('.review-entry').filter({hasText:'Мой вопрос QA'}).getByRole('button',{name:'Открыть находку'}).click();
  await expect(page.getByText(/v1-freeqa · после тура 3/)).toBeVisible();
  await expect(page.getByText('Это наблюдение, не записка штабу.',{exact:true})).toBeVisible();
  expect(await page.locator('.work-run pre').textContent()).toBe(query);
  expect(await page.getByRole('table').innerText()).toBe(table);
});
