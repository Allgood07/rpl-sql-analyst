import { existsSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { changeClub, chooseClub } from './choose-club';

async function fitsViewport(page: Page) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth === innerWidth
    && [...document.querySelectorAll('.club-emblem')].every(e => e.getBoundingClientRect().right <= innerWidth));
  expect(fits).toBe(true);
}

async function checkEmblem(emblem: Locator, club: string, file: string, initials: string) {
  await expect(emblem).toHaveAttribute('data-club', club);
  const image = emblem.locator('img');
  const gameBadge = emblem.locator('.club-badge');
  if (!existsSync(new URL(`../src/local-club-emblems/${file}`, import.meta.url))) {
    await expect(emblem).toHaveAttribute('data-emblem', 'game');
    await expect(gameBadge).toHaveText(initials);
    await expect(gameBadge).toBeVisible();
    await expect(image).toHaveCount(0);
    return null;
  }
  await expect(emblem).toHaveAttribute('data-emblem', 'image');
  await expect(image).toBeVisible();
  await expect(gameBadge).toBeHidden();
  const {src, width, origin} = await image.evaluate(img => ({
    src: (img as HTMLImageElement).currentSrc,
    width: (img as HTMLImageElement).naturalWidth,
    origin: location.origin,
  }));
  expect(width).toBeGreaterThan(0);
  expect(new URL(src).origin).toBe(origin);
  return src;
}

test('Клубный знак и название меняются вместе в Академии на 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.club-picker .club-emblem')).toHaveCount(16);
  const rubinOption = page.locator('.club-option').filter({ has: page.getByRole('radio', { name: 'Рубин', exact: true }) });
  const rubin = await checkEmblem(rubinOption.locator('.club-emblem'), 'Рубин', 'rubin.png', 'РУБ');
  await fitsViewport(page);
  await chooseClub(page, 'Рубин');
  await page.getByRole('link', { name: 'Академия', exact: true }).click();
  const emblem = page.locator('.hero .club-emblem');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(/Аналитика\s*Рубин/);
  expect(await checkEmblem(emblem, 'Рубин', 'rubin.png', 'РУБ')).toBe(rubin);
  await fitsViewport(page);

  await changeClub(page, 'Зенит');
  await expect(heading).toHaveText(/Аналитика\s*Зенит/);
  const zenit = await checkEmblem(emblem, 'Зенит', 'zenit.png', 'ЗЕН');
  if (rubin && zenit) expect(zenit).not.toBe(rubin);
  await expect(page).toHaveURL(/#academy$/);
  await fitsViewport(page);

  if (rubin) {
    await page.route(rubin, route => route.fulfill({ status: 404 }));
    const missing = page.waitForResponse(response => response.url() === rubin && response.status() === 404);
    await changeClub(page, 'Рубин');
    await missing;
    await expect(emblem).toHaveAttribute('data-emblem', 'game');
    await expect(emblem.locator('.club-badge')).toBeVisible();
    await expect(emblem.locator('img')).toBeHidden();
  }
});
