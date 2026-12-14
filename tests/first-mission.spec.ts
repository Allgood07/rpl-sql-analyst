import { expect, test, type Locator } from '@playwright/test';

async function readTable(table: Locator): Promise<string[][]> {
  const rows = await table.getByRole('row').all();
  return Promise.all(rows.map(row =>
    row.getByRole('columnheader').or(row.getByRole('cell')).allTextContents(),
  ));
}

test('Первый выезд: разбор сохраняется и открывается из календаря', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Академия', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Первый выезд', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Начать первую миссию/ }).click();
  await page.getByRole('button', { name: /^Разобрать пример/ }).click();
  await page.getByRole('button', { name: 'Запустить пример', exact: true }).click();
  await expect(page.getByText(/^Пример выполнен\./)).toBeVisible();
  await expect(page.getByRole('row', { name: 'away_team home_goals', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Теперь моя очередь/ }).click();

  const sql = `SELECT home_team AS "Соперник", away_goals AS "Голы ЦСКА"
FROM matches
WHERE away_team = 'ЦСКА'
ORDER BY round_no;`;
  await page.getByRole('textbox', { name: 'Твой SQL-запрос' }).fill(sql);
  await page.getByRole('button', { name: 'Запустить запрос', exact: true }).click();

  const toNote = page.getByRole('button', { name: /^Выбрать записку/ });
  await expect(toNote).toBeVisible();
  const result = page.getByRole('table').filter({
    has: page.getByRole('columnheader', { name: 'Соперник', exact: true }),
  });
  const [columns, ...rows] = await readTable(result);
  expect(columns).toEqual(['Соперник', 'Голы ЦСКА']);
  expect(rows.length).toBeGreaterThan(0);

  const scored = rows.filter(([, goals]) => Number(goals) > 0).length;
  const conclusion = scored === rows.length
    ? /забивал в каждом выездном матче/
    : new RegExp(`\\b${scored} из ${rows.length} выездных матчей`);
  await toNote.click();
  expect(await readTable(result)).toEqual([columns, ...rows]);
  const note = await page.getByText(conclusion).innerText();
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
  await page.getByRole('button', { name: /К календарю/ }).click();
  await page.getByRole('button', { name: /^Открыть сохранённый разбор/ }).click();
  await expectSavedReview();
});
