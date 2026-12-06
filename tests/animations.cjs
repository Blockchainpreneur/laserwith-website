// Start `node serve.mjs 8432`, then run `node --test tests/animations.cjs`.
// Uses an existing Playwright installation; PLAYWRIGHT_MODULE can point to it.
// LASERWITH_URL and LASERWITH_BROWSERS override the local URL and browser list.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.LASERWITH_URL || 'http://localhost:8432/';
const browsers = (process.env.LASERWITH_BROWSERS || 'firefox,webkit').split(',');

for (const name of browsers) {
  test(`${name}: animation engine starts and responds to scrolling`, { timeout: 45000 }, async () => {
    const browser = await playwright[name].launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text());
      });

      // Both cold and cached loads must get past the loader and animate the world.
      for (let load = 0; load < 2; load++) {
        if (load === 0) await page.goto(url);
        else await page.reload();
        assert.deepEqual(errors, [], 'The animation module must load without errors');
        await page.waitForFunction(() =>
          getComputedStyle(document.querySelector('#preloader')).display === 'none',
        null, { timeout: 8000 });
        await page.waitForFunction(() => !!window.__world?.().cloud, null, { timeout: 8000 });
        const time = await page.evaluate(() => window.__world().cloud.material.uniforms.uTime.value);
        await page.waitForFunction(previous =>
          window.__world().cloud.material.uniforms.uTime.value > previous + 0.1,
        time, { timeout: 3000 });
      }

      const cardDelta = await page.locator('#front-cards').evaluate(el => el.getBoundingClientRect().top - 160);
      await page.mouse.wheel(0, cardDelta);
      await page.waitForFunction(() =>
        document.querySelector('#hud-num').textContent === '01' &&
        [...document.querySelectorAll('#front-cards .card')].every(el =>
          getComputedStyle(el).opacity === '1' && el.getBoundingClientRect().top < innerHeight),
      null, { timeout: 8000 });

      const prismDelta = await page.locator('#fotona').evaluate(el =>
        el.getBoundingClientRect().top + (el.offsetHeight - innerHeight) * 0.7);
      await page.mouse.wheel(0, prismDelta);
      await page.waitForFunction(() =>
        !!window.__world().sp_prism && getComputedStyle(document.querySelector('#sp-copy')).opacity === '1',
      null, { timeout: 8000 });
      const rotation = await page.evaluate(() => window.__world().sp_prism.rotation.y);
      await page.mouse.wheel(0, 240);
      await page.waitForFunction(previous =>
        window.__world().sp_prism.rotation.y > previous + 0.05,
      rotation, { timeout: 5000 });

      await page.locator('.hd-cta').click();
      await page.waitForFunction(() => document.querySelector('#hud-num').textContent === '07', null, { timeout: 8000 });
      await page.locator('.wordmark').click();
      await page.waitForFunction(() => document.querySelector('#hud-num').textContent === '00', null, { timeout: 8000 });
      assert.deepEqual(errors, [], 'Scrolling and WebGL must remain error-free');
    } finally {
      await browser.close();
    }
  });
}
