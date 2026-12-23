import { expect, test } from '@playwright/test';
import { createFreshRoom } from './helpers';

test('rail wye is in the railroad palette', async ({ page }) => {
  await createFreshRoom(page);
  await expect(page.getByTestId('app-version')).toHaveText(/^v1\./);
  await page.getByRole('button', { name: 'Rails', exact: true }).click();
  const right = page.locator('button[title="Rail Wye Right (2×2)"]');
  const left = page.locator('button[title="Rail Wye Left (2×2)"]');
  await expect(right).toBeVisible();
  await expect(left).toBeVisible();
  await expect(right.getByTestId('rail-wye-icon')).toBeVisible();
  await expect(left.getByTestId('rail-wye-left-icon')).toBeVisible();
  await right.click();
  await expect(right).toHaveClass(/border-blue-500/);
  await left.click();
  await expect(left).toHaveClass(/border-blue-500/);
  await expect(right).not.toHaveClass(/border-blue-500/);
});
