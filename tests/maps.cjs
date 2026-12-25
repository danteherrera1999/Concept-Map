// Run against the static server in a fresh, isolated browser context.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function test() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (response) => {
      if (response.status() >= 400) errors.push(response.url());
    });
    await page.goto(process.env.MAP_URL || 'http://localhost:3000/');
    await page.waitForSelector('#descriptionInputField mjx-container');
    await page.keyboard.down('Alt');
    assert.equal(await page.locator('.chips:visible').count(), 23);
    await page.keyboard.up('Alt');
    assert.equal(await page.locator('.chips:visible').count(), 0);
    await page.click('#write');
    await page.fill('#descriptionInputField textarea', 'Inline $x^2$ and display $$y$$');
    await page.click('#preview');
    await page.waitForFunction(
      () => document.querySelectorAll('#descriptionInputField mjx-container').length === 2,
    );
    const root = path.resolve(__dirname, '..');
    const files = fs
      .readdirSync(path.join(root, 'Examples'))
      .filter((name) => name.endsWith('.json'))
      .map((name) => path.join(root, 'Examples', name));
    files.push(path.join(root, 'Proofs_2025_21_19_18.json'));
    for (const file of files) {
      const before = JSON.parse(fs.readFileSync(file, 'utf8'));
      await page.setInputFiles('#fileInput', file);
      await page.click('#modal .danger');
      await page.waitForFunction(
        (name) => document.querySelector('#mapNameInput').value === name,
        before.settings.mapName,
      );
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportButton')]);
      const after = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
      assert.deepEqual(after.allNodeData, before.allNodeData);
      assert.deepEqual(after.settings.rules, before.settings.rules);
      assert.equal(
        await page.locator('.edge').count(),
        before.allNodeData.reduce((sum, node) => sum + node.connections.length, 0),
      );
      console.log(path.basename(file), after.allNodeData.length, 'nodes');
    }
    await page.setInputFiles('#fileInput', {
      name: 'broken.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"allNodeData":[]}'),
    });
    await page.click('#modal .danger');
    await page.waitForSelector('#toast');
    assert.equal(await page.locator('#mapNameInput').inputValue(), 'Proofs');
    assert.equal(await page.locator('.node').count(), 7);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
