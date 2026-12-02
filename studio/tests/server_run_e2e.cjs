/** Export UI acceptance: downloads real ZIP and checks GitHub bootstrap, verifies manifest and checks both languages. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || '../frontend/node_modules/playwright');
const { unzipSync, strFromU8 } = require('../frontend/node_modules/fflate');
const { createHash } = require('node:crypto');
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const errors = [];
  const backendRequests = [];
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api")) backendRequests.push(request.url()); });
  page.on('pageerror', error => errors.push(String(error)));
  const directory = process.env.STUDIO_SCREENSHOT_DIR || '/tmp/legoizer-server-run-e2e';
  fs.mkdirSync(directory, { recursive: true });
  try {
    await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8137', { waitUntil: 'networkidle' });
    await page.getByText('Welcome to Legoizer', { exact: true }).waitFor();
    await page.getByRole('button', { name: /Open NAML Demo/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length > 5);
    await page.locator('.studio-tour-skip').click();
    // YAML export entry is available in both explicit build modes.
    const devices = page.getByRole('combobox').filter({ has: page.locator('option[value=auto]') });
    assert.equal(await devices.locator('option').count(), 4);
    await devices.selectOption('auto');
    await page.getByRole('button', { name: 'Generate Model', exact: true }).click();
    const testToken = 'hf_ExportTest123456';
    await page.getByLabel('Hugging Face Access Token (optional)', { exact: true }).fill(testToken);
    await page.getByRole('button', { name: 'Export and run on your server', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Run on your server' });
    await dialog.getByTestId('guide-install-code').waitFor();
    assert.equal(await dialog.getByPlaceholder('~/legoizer', { exact: true }).inputValue(), '~/legoizer');
    assert.equal(await dialog.getByPlaceholder('~/legoizer-export.zip', { exact: true }).inputValue(), '~/legoizer-export.zip');
    const close = dialog.locator('header').getByRole('button', { name: 'Close', exact: true });
    assert.equal(await close.locator('svg').count(), 1);
    assert.equal((await close.innerText()).trim(), '');
    // The guide always inherits the outer training device and has no device selector.
    assert.equal(await dialog.locator('option[value=auto]').count(), 0);
    assert.match(await dialog.getByTestId('guide-install-code').innerText(), /--torch auto/);

    assert.match(await dialog.getByTestId('guide-install-code').innerText(), /--profile training/);
    assert.match(await dialog.getByTestId('guide-train-code').innerText(), / train .*--bundle/);
    assert.equal(await dialog.locator('input[type=checkbox]').count(), 0);
    assert.equal(await dialog.locator('option[value=first]').count(), 0);
    await dialog.getByPlaceholder('~/legoizer-export.zip', { exact: true }).fill('~/legoizer/job.zip');
    await page.waitForFunction(() => document.querySelector('[data-testid=guide-train-code]')?.textContent.includes("'legoizer/job.zip'"));
    const zipWait = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download ZIP', exact: true }).click();
    const zip = await zipWait;
    const files = unzipSync(fs.readFileSync(await zip.path()));
    const credentialsName = Object.keys(files).find(n => n.endsWith('/credentials.json'));
    assert.ok(credentialsName);
    assert.equal(JSON.parse(strFromU8(files[credentialsName])).hf_token, testToken);
    for (const [name, bytes] of Object.entries(files)) {
      if (name !== credentialsName) assert.ok(!strFromU8(bytes).includes(testToken), name);
    }
    assert.ok(!(await dialog.innerText()).includes(testToken));
    const manifestName = Object.keys(files).find(n => n.endsWith('/manifest.json'));
    assert.ok(manifestName);
    const manifest = JSON.parse(strFromU8(files[manifestName]));
    assert.equal(manifest.format_version, 1);
    assert.equal(manifest.runtime.device, 'auto');
    const prefix = manifestName.slice(0, -'manifest.json'.length);
    for (const [name, checksum] of Object.entries(manifest.files)) {
      assert.equal(createHash('sha256').update(files[prefix + name]).digest('hex'), checksum);
    }
    assert.equal(await dialog.getByRole('button', { name: 'Download launcher', exact: true }).count(), 0);
    const install = await dialog.getByTestId('guide-install-code').innerText();
    assert.ok(install.includes(`https://raw.githubusercontent.com/zhhaon/Legoizer/main/studio/scripts/launch.sh`));
    assert.match(install, /curl --fail --location --retry 2/);
    assert.ok(!install.includes("--revision"));
    await close.click();
    await devices.selectOption('cuda:manual');
    const gpu = page.getByRole('spinbutton', { name: 'GPU index', exact: true });
    await gpu.fill('999');
    if (process.env.STUDIO_EXPECT_LOCAL === '1') {
      assert.equal(await page.getByRole('alert').filter({ hasText: 'Export is still allowed' }).count(), 0);
    } else {
      await page.getByRole('alert').filter({ hasText: 'Export is still allowed' }).waitFor();
    }
    await page.getByRole('button', { name: 'Export and run on your server', exact: true }).click();
    await dialog.getByTestId('guide-install-code').waitFor();
    const manualZipWait = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download ZIP', exact: true }).click();
    const manualFiles = unzipSync(fs.readFileSync(await (await manualZipWait).path()));
    const manualGraph = JSON.parse(strFromU8(manualFiles[Object.keys(manualFiles).find(name => name.endsWith('/graph.json'))]));
    assert.equal(manualGraph.train.device, 'cuda');
    assert.equal(manualGraph.train.cuda_index, 999);
    await close.click();
    assert.equal(await gpu.inputValue(), '999');
    await devices.selectOption('cuda');
    assert.equal(await page.getByRole('spinbutton', { name: 'GPU index', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Export and run on your server', exact: true }).click();
    await dialog.getByTestId('guide-install-code').waitFor();
    assert.match(await dialog.getByTestId('guide-install-code').innerText(), /--torch cu128/);
    const cudaZipWait = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download ZIP', exact: true }).click();
    const cudaFiles = unzipSync(fs.readFileSync(await (await cudaZipWait).path()));
    const cudaGraph = JSON.parse(strFromU8(cudaFiles[Object.keys(cudaFiles).find(name => name.endsWith('/graph.json'))]));
    assert.equal(cudaGraph.train.device, 'cuda');
    assert.equal(cudaGraph.train.cuda_index, null);
    await dialog.getByRole('combobox').filter({ has: page.locator('option[value=studio]') }).selectOption('studio');
    assert.match(await dialog.getByTestId('guide-install-code').innerText(), /--profile studio/);
    await dialog.getByRole('combobox').filter({ has: page.locator('option[value=existing]') }).selectOption('existing');
    assert.equal(await dialog.getByTestId('guide-install-code').count(), 0);
    const reuseCommand = await dialog.getByTestId('guide-train-code').innerText();
    assert.ok(reuseCommand.includes('.venv/bin/python -m studio.backend.executor.job train'));
    assert.ok(!reuseCommand.includes('legoizer-launch.sh'));
    assert.ok(!reuseCommand.includes('curl '));
    await dialog.getByRole('button', { name: 'Copy training command', exact: true }).waitFor();
    const reuseZipWait = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download ZIP', exact: true }).click();
    const reuseZip = await reuseZipWait;
    const reuseFiles = unzipSync(fs.readFileSync(await reuseZip.path()));
    const commandsName = Object.keys(reuseFiles).find(name => name.endsWith('/commands.txt'));
    const reuseCommands = strFromU8(reuseFiles[commandsName]);
    assert.equal(reuseCommands.trim(), reuseCommand.trim());
    assert.ok(!reuseCommands.includes('curl '));
    // All four settings survive dialog unmount/remount.
    await dialog.getByPlaceholder('~/legoizer', { exact: true }).fill('/srv/custom/Legoizer');
    await dialog.locator('input').nth(2).fill('persistent_model');
    await close.click();
    await page.getByRole('button', { name: 'Export and run on your server', exact: true }).click();
    assert.equal(await dialog.getByPlaceholder('~/legoizer', { exact: true }).inputValue(), '/srv/custom/Legoizer');
    assert.equal(await dialog.getByPlaceholder('~/legoizer-export.zip', { exact: true }).inputValue(), '~/legoizer/job.zip');
    assert.equal(await dialog.locator('input').nth(2).inputValue(), 'persistent_model');
    assert.equal(await dialog.getByRole('combobox').filter({ has: page.locator('option[value=existing]') }).inputValue(), 'existing');
    await dialog.getByTestId('guide-train-code').waitFor();
    assert.ok((await dialog.getByTestId('guide-train-code').innerText()).includes('/srv/custom/Legoizer'));
    await page.screenshot({ path: path.join(directory, 'english.png') });
    await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
    await page.getByRole('combobox', { name: 'Language / 语言' }).filter({ visible: true }).selectOption('zh-CN');
    await page.getByRole('button', { name: '导出并在服务器运行', exact: true }).click();
    const chinese = page.getByRole('dialog', { name: '在服务器运行' });
    assert.equal(await chinese.getByRole('combobox').filter({ has: page.locator('option[value=existing]') }).inputValue(), 'existing');
    await chinese.getByRole('combobox').filter({ has: page.locator('option[value=training]') }).selectOption('training');
    await chinese.getByText('2. 一键安装', { exact: true }).waitFor();
    await chinese.getByText('3. 一键训练', { exact: true }).waitFor();
    assert.equal(await chinese.getByRole('option', { name: 'CUDA（自动）', exact: true }).count(), 0);
    await page.waitForFunction(() => document.querySelector('[data-testid=guide-install-code]')?.textContent.includes('--torch cu128'));
    await chinese.getByRole('combobox').filter({ has: page.locator('option[value=existing]') }).selectOption('existing');
    await chinese.getByText('2. 一键训练', { exact: true }).waitFor();
    assert.equal(await chinese.getByTestId('guide-install-code').count(), 0);
    await chinese.getByRole('button', { name: '复制训练命令', exact: true }).waitFor();
    await page.screenshot({ path: path.join(directory, 'chinese.png') });
    // A full page reload restores the persisted preferences too.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length > 5);
    await page.getByRole('button', { name: '生成模型', exact: true }).click();
    await page.getByRole('button', { name: '导出并在服务器运行', exact: true }).click();
    assert.equal(await chinese.getByPlaceholder('~/legoizer', { exact: true }).inputValue(), '/srv/custom/Legoizer');
    assert.equal(await chinese.getByPlaceholder('~/legoizer-export.zip', { exact: true }).inputValue(), '~/legoizer/job.zip');
    assert.equal(await chinese.locator('input').nth(2).inputValue(), 'persistent_model');
    assert.equal(await chinese.getByRole('combobox').filter({ has: page.locator('option[value=existing]') }).inputValue(), 'existing');
    const cleanDownload = page.waitForEvent('download');
    await chinese.getByRole('button', { name: '下载 ZIP', exact: true }).click();
    const cleanFiles = unzipSync(fs.readFileSync(await (await cleanDownload).path()));
    assert.ok(!Object.keys(cleanFiles).some(n => n.endsWith('/credentials.json')));
    assert.deepEqual(errors, []);
    if (process.env.STUDIO_EXPECT_LOCAL === "1") assert.deepEqual(backendRequests, []);
    console.log('PASS: ZIP checksums, GitHub launcher bootstrap, profiles, English/Chinese UI');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
