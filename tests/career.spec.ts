import { expect, test } from '@playwright/test';

test('Карьера: предматчевый разбор переживает тур и перезагрузку', async ({ page }) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto('/');
  await page.getByRole('link', { name: 'Карьера', exact: true }).click();
  await page.getByRole('radio', { name: 'Рубин', exact: true }).check();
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
