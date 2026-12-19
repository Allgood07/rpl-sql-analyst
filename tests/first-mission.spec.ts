import { expect, test, type Locator } from '@playwright/test';
import { chooseClub } from './choose-club';

async function readTable(table: Locator): Promise<string[][]> {
  const rows = await table.getByRole('row').all();
  return Promise.all(rows.map(row =>
    row.getByRole('columnheader').or(row.getByRole('cell')).allTextContents(),
  ));
}

for (const club of ['ЦСКА', 'Рубин'] as const) test(`Первый выезд за ${club}: разбор сохраняется и открывается из календаря Академии`, async ({ page }) => {
  await page.goto('/');
  await chooseClub(page, club);
  await page.getByRole('link', { name: 'Академия', exact: true }).click();
  await page.getByRole('link', {name:'Классические уроки и архив 1.3'}).click();
  await expect(page.getByRole('heading', { name: 'Первый выезд', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Начать первую миссию/ }).click();
  await page.getByRole('button', { name: /^Разобрать пример/ }).click();
  const field = page.getByRole('textbox', { name: 'Твой SQL-запрос' });
  await expect(field).toHaveValue(new RegExp(`home_team = '${club}'`));
  await page.getByRole('button', { name: 'Запустить пример', exact: true }).click();
  await expect(page.getByText(/^Пример выполнен\./)).toBeVisible();
  await expect(page.getByRole('row', { name: 'away_team home_goals', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Теперь моя очередь/ }).click();

  const sqlFor = (team: string) => `SELECT home_team AS "Соперник", away_goals AS "Голы ${team}"
FROM matches
WHERE away_team = '${team}'
ORDER BY round_no;`;
  const run = page.getByRole('button', { name: 'Запустить запрос', exact: true });
  const toNote = page.getByRole('button', { name: /^Выбрать записку/ });
  const result = page.getByRole('table').filter({
    has: page.getByRole('columnheader', { name: 'Соперник', exact: true }),
  });
  let wrongRows: string[][] = [];
  if (club === 'Рубин') {
    await field.fill(sqlFor('ЦСКА'));
    await run.click();
    await expect(page.locator('#result-feedback')).toContainText('Рубин');
    await expect(toNote).toHaveCount(0);
    wrongRows = (await readTable(result)).slice(1);
    expect(wrongRows.length).toBeGreaterThan(0);
  }
  const sql = sqlFor(club);
  await field.fill(sql);
  await run.click();
  await expect(toNote).toBeVisible();
  const [columns, ...rows] = await readTable(result);
  expect(columns).toEqual(['Соперник', `Голы ${club}`]);
  expect(rows.length).toBeGreaterThan(0);
  if (club === 'Рубин') expect(rows).not.toEqual(wrongRows);

  const scored = rows.filter(([, goals]) => Number(goals) > 0).length;
  const conclusion = scored === rows.length
    ? /забивала? в каждом выездном матче/
    : new RegExp(`\\b${scored} из ${rows.length} выездных матчей`);
  await toNote.click();
  expect(await readTable(result)).toEqual([columns, ...rows]);
  const note = await page.getByText(conclusion).innerText();
  expect(note).toContain(`«${club}»`);
  // Choosing a note replaces the radio group with the saved review immediately.
  await page.getByRole('radio', { name: note, exact: true }).click();

  const saved = page.getByText('Разбор сохранён', { exact: true });
  const savedSql = page.getByRole('textbox', { name: 'Сохранённый SQL-запрос' });
  const expectSavedReview = async () => {
    await expect(saved).toBeVisible();
    await expect(savedSql).toHaveValue(sql);
    await expect(page.getByText(note, { exact: true })).toBeVisible();
    expect(await readTable(result)).toEqual([columns, ...rows]);
  };
  await expectSavedReview();

  await page.reload();
  await expect(page.locator('#club-context')).toContainText(`Клуб: ${club}`);
  await expect(page).toHaveURL(/#academy-classic$/);
  await page.getByRole('button', { name: /К календарю/ }).click();
  await page.getByRole('button', { name: /^Открыть сохранённый разбор/ }).click();
  await expectSavedReview();
});
