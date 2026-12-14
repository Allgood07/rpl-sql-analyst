import { expect, test, type Page } from '@playwright/test';
import { changeClub, chooseClub } from './choose-club';

test('Карьера: предматчевый разбор переживает тур и перезагрузку', async ({ page }) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto('/');
  await chooseClub(page, 'Рубин');
  await page.getByRole('link', { name: 'Карьера', exact: true }).click();
  await page.getByRole('radio', { name: 'Сразу к делу' }).check();
  await page.getByLabel('Код сезона (необязательно)').fill('v1-smoke');
  await click('Начать сезон');
  await expect(page.getByRole('heading', { name: 'Следующий матч · тур 4' })).toBeVisible();
  await click('Изучить соперника');
  const question = await page.getByRole('blockquote').innerText();
  const opponent = question.match(/команда «([^»]+)»/)![1];
  const sql = `SELECT DISTINCT m.match_id AS Игра, m.round_no, m.home_team, m.away_team
FROM matches m JOIN goal_events g ON g.match_id = m.match_id
WHERE g.scoring_team = '${opponent}' AND g.minute > 45
ORDER BY m.match_id DESC;`;
  const field = page.getByRole('textbox', { name: 'Твой SQL-запрос' });
  await expect(field).toHaveValue('');
  await field.fill(sql);
  await click('Запустить запрос');
  await click('Выбрать записку');
  const result = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Игра', exact: true }) });
  const table = await result.innerText();
  const empty = await result.getByText('Запрос вернул 0 строк.', { exact: true }).count();
  const choice = page.getByRole('radio', { name: empty ? /не нашлось ни одной/ : /хотя бы в одной/ });
  const note = await choice.evaluate((el: HTMLInputElement) => el.labels![0].innerText.trim());
  await choice.click();
  await expect(page.getByRole('heading', { name: 'Сохранённый разбор' })).toBeVisible();
  await click('Сыграть тур');
  await expect(page.getByRole('heading', { name: 'Тур 4 сыгран' })).toBeVisible();
  const score = await page.getByRole('heading', { name: /^Счёт:/ }).innerText();
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Следующий матч · тур 5' })).toBeVisible();
  await click('Последний матч');
  await expect(page.getByRole('heading', { name: score, exact: true })).toBeVisible();
  await click('Папка аналитика');
  await click('Открыть разбор');
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  expect(await page.getByLabel('Сохранённый SQL-запрос').textContent()).toBe(sql);
  expect(await result.innerText()).toBe(table);
  await expect(page.getByText('Рубин · v1-smoke · после тура 3', { exact: true })).toBeVisible();
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const sqlField = (page: Page) => page.getByRole('textbox', { name: 'Твой SQL-запрос' });
const club = 'Рубин';
const seed = 'v1-finalqa';

async function startSeason(page: Page, code: string) {
  await expect(page.getByRole('heading', { name: 'Новый сезон', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Сразу к делу' }).check();
  await page.getByLabel('Код сезона (необязательно)').fill(code);
  await button(page, 'Начать сезон').click();
  await expect(page.getByRole('heading', { name: 'Следующий матч · тур 4' })).toBeVisible();
}

async function submitScouting(page: Page) {
  await button(page, 'Изучить соперника').click();
  const question = await page.getByRole('blockquote').innerText();
  const opponent = question.match(/команда «([^»]+)»/)![1];
  await sqlField(page).fill(`SELECT DISTINCT m.match_id, m.round_no, m.home_team, m.away_team
FROM matches m JOIN goal_events g ON m.match_id = g.match_id
WHERE g.scoring_team = '${opponent}' AND g.minute > 45;`);
  await button(page, 'Запустить запрос').click();
  await button(page, 'Выбрать записку').click();
  const empty = await page.getByText('Запрос вернул 0 строк.', { exact: true }).isVisible();
  await page.getByRole('radio', { name: empty ? /не нашлось ни одной/ : /хотя бы в одной/ }).click();
  await expect(page.getByRole('heading', { name: 'Сохранённый разбор' })).toBeVisible();
}

async function calendarRows(page: Page) {
  const calendar = page.locator('details').filter({ hasText: 'Календарь клуба' });
  await calendar.locator('summary').click();
  const rows = calendar.getByRole('listitem');
  expect(await rows.count()).toBeGreaterThan(4);
  await expect(rows.first()).toBeVisible();
  return rows.allInnerTexts();
}

async function clubMatchesInSql(page: Page) {
  await button(page, 'Сравнить команды').click();
  await sqlField(page).fill(`SELECT match_id AS 'ID сверки', round_no, home_team, away_team, home_goals, away_goals
FROM matches WHERE '${club}' IN (home_team, away_team) ORDER BY round_no;`);
  await button(page, 'Запустить запрос').click();
  const table = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'ID сверки', exact: true }) });
  await expect(table).toBeVisible();
  const rows = await table.locator('tbody tr').evaluateAll(trs => trs.map(tr => Array.from(tr.cells, cell => cell.innerText)));
  await button(page, 'К календарю клуба').click();
  return rows;
}

function checkCalendar(calendar: string[], rows: string[][]) {
  expect(rows.some(([, , home]) => home === club)).toBe(true);
  expect(rows.some(([, , , away]) => away === club)).toBe(true);
  for (const [id, round, home, away, hg, ag] of rows) {
    expect(calendar[Number(round) - 1], `строка календаря для match_id=${id}`).toBe(`Тур ${round} · ${home} — ${away} · ${hg}:${ag}`);
  }
  for (const future of calendar.slice(rows.length)) expect(future).toMatch(/· ещё не сыгран$/);
}

async function readReview(page: Page) {
  const review = page.locator('.review-body');
  await expect(review.getByRole('heading', { name: 'Сохранённый разбор' })).toBeVisible();
  return [await review.locator('pre').textContent(), await review.getByRole('table').innerText(), await review.locator('.coach-answer').innerText()];
}

test('Календарь клуба показывает счёт SQLite по match_id, в том числе после тура', async ({ page }) => {
  await page.goto('/#career');
  await chooseClub(page, club);
  await startSeason(page, seed);
  const before = await calendarRows(page);
  const played = await clubMatchesInSql(page);
  expect(played).toHaveLength(3);
  checkCalendar(before, played);

  await submitScouting(page);
  await button(page, 'Сыграть тур').click();
  await expect(page.getByRole('heading', { name: 'Тур 4 сыгран' })).toBeVisible();
  const summary = page.locator('.match-summary');
  const cardTeams = await summary.locator('.club-versus b').allInnerTexts();
  const score = await summary.getByRole('heading', { name: /^Счёт:/ }).innerText();
  await button(page, 'К календарю клуба').click();
  const after = await calendarRows(page);
  const updated = await clubMatchesInSql(page);
  expect(updated).toHaveLength(4);
  checkCalendar(after, updated);
  const [, , home, away, hg, ag] = updated[3];
  expect(cardTeams).toEqual([home, away]);
  expect(score).toBe(`Счёт: ${hg}:${ag}`);
});

test('Черновик в старой вкладке не перезаписывает сезоны, активный клуб, тур и записку', async ({ page, context }) => {
  await page.goto('/#career');
  await chooseClub(page, club);
  await startSeason(page, seed);
  await submitScouting(page);
  const originalReview = await readReview(page);
  await button(page, 'К календарю клуба').click();

  const oldTab = await context.newPage();
  await oldTab.goto('/#career');
  await button(oldTab, 'Сравнить команды').click();
  await expect(sqlField(oldTab)).toHaveValue('');

  await changeClub(page, 'Зенит');
  await startSeason(page, 'v1-otherseason');
  const seasonDetails = page.locator('.career-title .lead');
  await expect(seasonDetails).toContainText('Клуб: Зенит · Код сезона: v1-otherseason');

  const draft = '-- черновик Рубина из второй вкладки';
  await sqlField(oldTab).fill(draft);
  await page.reload();
  await expect(seasonDetails).toContainText('Клуб: Зенит · Код сезона: v1-otherseason');
  await expect(oldTab.locator('#club-context')).toContainText('Клуб: Рубин');
  await button(page, 'Сравнить команды').click();
  await expect(sqlField(page)).toHaveValue('');
  await button(page, 'К календарю клуба').click();

  await changeClub(page, club);
  await expect(seasonDetails).toContainText('Клуб: Рубин · Код сезона: v1-finalqa · Сыграно туров: 3');
  await button(page, 'Сравнить команды').click();
  await expect(sqlField(page)).toHaveValue(draft);
  await button(page, 'К календарю клуба').click();
  await button(page, 'Предматчевая записка').click();
  expect(await readReview(page)).toEqual(originalReview);
  await button(page, 'Сыграть тур').click();
  await expect(page.getByRole('heading', { name: 'Тур 4 сыгран' })).toBeVisible();

  await sqlField(oldTab).fill(`${draft}\nSELECT 1;`);
  await expect(oldTab.getByRole('alert')).toHaveText(/Обнови вкладку/);
  await expect(sqlField(oldTab)).toHaveValue(`${draft}\nSELECT 1;`);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Следующий матч · тур 5' })).toBeVisible();
  await expect(seasonDetails).toContainText('Клуб: Рубин · Код сезона: v1-finalqa');
  await button(page, 'Последний матч').click();
  await button(page, 'Открыть предматчевый разбор').click();
  expect(await readReview(page)).toEqual(originalReview);
  await changeClub(page, 'Зенит');
  await expect(seasonDetails).toContainText('Клуб: Зенит · Код сезона: v1-otherseason · Сыграно туров: 3');
});
