import { expect, test, type Page } from '@playwright/test';
import { changeClub, chooseClub } from './choose-club';

async function fitsViewport(page: Page) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth === innerWidth
    && [...document.querySelectorAll('.club-emblem')].every(e => e.getBoundingClientRect().right <= innerWidth));
  expect(fits).toBe(true);
}

test('Клубный знак и название меняются вместе в Академии на 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.club-picker .club-emblem')).toHaveCount(16);
  const rubinOption = page.locator('.club-option').filter({ has: page.getByRole('radio', { name: 'Рубин', exact: true }) });
  await expect(rubinOption.locator('.club-emblem')).toHaveAttribute('data-club', 'Рубин');
  await fitsViewport(page);
  await chooseClub(page, 'Рубин');
  await page.getByRole('link', { name: 'Академия', exact: true }).click();
  const emblem = page.locator('.hero .club-emblem');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(/Аналитика\s*Рубин/);
  await expect(emblem).toHaveAttribute('data-club', 'Рубин');
  await expect(emblem).toHaveAttribute('data-emblem', 'game');
  await expect(emblem.locator('.club-badge')).toHaveText('РУБ');
  await expect(emblem.locator('img')).toHaveCount(0);
  await fitsViewport(page);

  await changeClub(page, 'Зенит');
  await expect(heading).toHaveText(/Аналитика\s*Зенит/);
  await expect(emblem).toHaveAttribute('data-club', 'Зенит');
  await expect(emblem.locator('.club-badge')).toHaveText('ЗЕН');
  await expect(page).toHaveURL(/#academy$/);
  await fitsViewport(page);
});
