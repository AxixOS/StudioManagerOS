import { product } from '@studio/config/product';
import { expect, test } from '@playwright/test';
import { shot } from './support/screens.ts';

test.describe('health', () => {
  test('the front page shows a ready foundation @public', async ({ page }, testInfo) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1, name: product.name })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    const status = page.getByRole('region', { name: 'All systems ready' });
    await expect(status).toBeVisible();
    await expect(status.getByText('test', { exact: true })).toBeVisible();
    await expect(status.getByText('Sandboxed')).toBeVisible();
    await expect(status.getByText('Connected')).toBeVisible();
    await expect(status.getByText(/^Up to date/)).toBeVisible();

    await shot(page, testInfo, 'health-01-status-page');
  });

  test('/healthz answers ok with three fields and nothing else', async ({ page }, testInfo) => {
    const response = await page.request.get('/healthz');

    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'ok', database: 'ok', migrations: 'current' });

    await page.goto('/healthz');
    await shot(page, testInfo, 'health-02-healthz-json');
  });
});
