import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } })
const address = server.httpServer.address()
const url = 'http://127.0.0.1:' + address.port
let browser
try {
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'msedge' })
  for (const startup_animation of [true, false]) {
    const page = await browser.newPage({ reducedMotion: startup_animation ? 'no-preference' : 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/api/v1/*', route => {
      const was = new URL(route.request().url()).pathname.split('/').at(-1)
      if (was === 'settings') return route.fulfill({ json: { startup_animation, reduced_motion: !startup_animation, theme: 'dark', mode: 'text', model: 'test' } })
      if (was === 'profiles') return route.fulfill({ json: [] })
      return route.fulfill({ json: { llm: { ready: false }, speech_recognition: false } })
    })
    await page.goto(url)
    const intro = page.getByRole('img', { name: 'Alteris startup' })
    for (const refresh of [false, true]) {
      if (refresh) await page.reload()
      await page.getByRole('main').waitFor()
      assert.equal(await page.locator('main').evaluate(main => main.inert), false)
      assert.equal(await intro.count(), 0)
    }
    await page.getByRole('button', { name: 'Profile Studio', exact: true }).click()
    await page.getByRole('heading', { name: 'Create a profile' }).waitFor()
    assert.equal(await intro.count(), 0)
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.info('Direct startup, refresh and Profile Studio passed.')
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
