// Run with Playwright installed and the static server on 8132.
const assert = require('node:assert/strict');
const playwright = require('playwright');
const origin = process.env.SITE_URL || 'http://127.0.0.1:8132/';
const engine = process.argv[2] || 'chromium';

async function check(browser, width) {
  const page = await browser.newPage({ viewport: {width, height: 844}, reducedMotion: 'no-preference' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('response', res => { if (res.status() >= 400) errors.push(res.url()); });
  async function layout() {
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.goto(origin);
  await layout();
  const pause = page.locator('.motion-control');
  await pause.click();
  const frame = () => page.locator('.hero-art canvas').evaluate(c => c.toDataURL());
  const still = await frame();
  await page.waitForTimeout(150);
  assert(still === await frame(), 'paused artwork changed');
  await pause.press('Enter');
  await page.waitForFunction(still => document.querySelector('.hero-art canvas').toDataURL() !== still, still);
  await page.emulateMedia({reducedMotion:'reduce'});
  await pause.waitFor({state:'hidden'});
  await page.locator('.example-link').click();
  await page.locator('summary').press('Enter');
  assert(await page.getByText(/Send 1200/).isVisible());
  await layout();
  await page.getByText('Request a demo').last().click();
  await page.locator('#demo').waitFor();
  await page.locator('.skip-link:visible').press('Enter');
  assert(await page.locator('#demo').isVisible());
  assert.equal(new URL(page.url()).hash, '#demo');
  assert.match(await page.locator('#demo a').getAttribute('href'), /^mailto:.*demo/);
  await layout();
  await page.reload();
  await page.locator('#demo').waitFor();
  await page.getByRole('navigation',{name:'Main navigation'}).getByText('Home').click();
  await page.getByText('Get updates').first().click();
  await page.waitForSelector('#signup-email');
  await page.fill('#signup-email','invalid');
  await page.click('#signup-submit');
  assert(await page.locator('#updates-form').isVisible());
  await page.fill('#signup-email','team+test@example.com');
  await page.click('#signup-submit');
  await page.waitForSelector('#signup-success');
  const draft = new URL(await page.locator('#signup-email-request').getAttribute('href'));
  assert.equal(draft.protocol,'mailto:');
  assert(draft.searchParams.get('body').includes('team+test@example.com'));
  await layout();
  await page.click('#signup-reset');
  assert.equal(await page.inputValue('#signup-email'),'');
  assert(await page.locator('#signup-email').evaluate(input => input === document.activeElement));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(engine, width, 'passed');
}

(async () => {
  const browser = await playwright[engine].launch({executablePath:process.env.BROWSER_PATH});
  try {
    for (const width of [320,390,768,1440]) await check(browser,width);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
