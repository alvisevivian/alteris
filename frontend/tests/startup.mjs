import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 3000, strictPort: true } });
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge' });
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({ reducedMotion });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/v1/health', route => route.abort());
    await page.goto('http://127.0.0.1:3000');
    const intro = page.getByRole('img', { name: 'Alteris startup' });
    await intro.waitFor();
    assert.equal(await page.locator('main').evaluate(main => main.inert), true);
    await intro.waitFor({ state: 'detached', timeout: 25000 });
    await page.getByRole('button', { name: 'Cinematic', exact: true }).click();
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
