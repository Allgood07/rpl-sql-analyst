import { expect, type Page } from '@playwright/test';

export async function chooseClub(page: Page, club: string) {
  await page.getByRole('heading', { name: 'Выбери любимый клуб' }).waitFor();
  await page.getByRole('radio', { name: club, exact: true }).check();
  await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(page.locator('#club-context')).toHaveText(new RegExp(`Клуб: ${club}`));
  await expect(page.locator('#club-context .club-badge')).toBeVisible();
}

export async function changeClub(page: Page, club: string) {
  await page.getByRole('button', { name: 'Сменить клуб', exact: true }).click();
  await chooseClub(page, club);
}
