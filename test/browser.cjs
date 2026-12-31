// All creator sites are intercepted. No external request or public submission.
const { chromium } = require('playwright-core')
const { once } = require('node:events')
const { start } = require('../src/main.cjs')
const { probe, suggest } = require('../src/custom.cjs')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const assert = require('node:assert/strict')
async function test() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opd-ui-'))
  const browser = await chromium.launch({
    channel: process.env.OPD_BROWSER || 'chrome',
  })
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  })
  const sessions = {
    context: async () => ctx,
    state: () => '未打开',
    close: async () => {},
    loginTabs: new Map(),
  }
  const server = start({ port: 0, root, sessions })
  await once(server, 'listening')
  try {
    const host = 'http://127.0.0.1:' + server.address().port
    const url = 'https://studio.example.com/video'
    let clicks = 0
    await ctx.exposeFunction('submitted', () => clicks++)
    await ctx.route('**/*', (r) => {
      const u = r.request().url()
      if (u.startsWith(host + '/')) return r.continue()
      if (u !== url) return r.abort()
      return r.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<input type=file id="video" onchange="document.querySelector(\'#ready\').hidden=false"><input id="title"><textarea></textarea><p id="ready" hidden>上传完成</p><button onclick="submitted();document.querySelector(\'#ok\').hidden=false">提交</button><span hidden id="ok">完成</span>',
      })
    })
    const p = await ctx.newPage()
    p.setDefaultTimeout(7000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(host)
    await p.waitForSelector('.target')
    assert.equal(await p.locator('.target').count(), 5)
    assert.equal(await p.locator('.target :checked').count(), 0)
    await p.fill('#title', '清晨的城市')
    await p.fill('#desc', '从清晨第一班地铁出发，记录街道慢慢苏醒的十分钟。')
    await p.fill('#tags', '城市 日常')
    await p.locator('.target input').first().check()
    await p.locator('.target input').nth(2).check()
    if (process.env.OPD_SCREENSHOT)
      await p.screenshot({ path: process.env.OPD_SCREENSHOT, fullPage: true })
    await p.setViewportSize({ width: 390, height: 844 })
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      0,
    )
    await p.setViewportSize({ width: 1440, height: 950 })
    await p.reload()
    await p.waitForSelector('.target')
    await p.click('#add')
    const fields = {
      file: '#video',
      title: '#title',
      body: 'textarea',
      ready: '#ready',
      submit: 'button',
      success: '#ok',
    }
    await p.fill('#name', '示例账号')
    await p.fill('#edit', url)
    await p.click('#auto summary')
    for (const [key, v] of Object.entries(fields)) await p.fill('#f-' + key, v)
    await p.click('#config .primary')
    await p.waitForSelector('#editor', { state: 'hidden' })
    await p.getByText('示例账号', { exact: true }).first().waitFor()
    await p.fill('#title', '本地表单测试')
    await p.fill('#desc', '模拟页面')
    const media = Buffer.from('000000186674797069736f6d0000000069736f6d', 'hex')
    await p.setInputFiles('#file', {
      name: 'test.mp4',
      mimeType: 'video/mp4',
      buffer: media,
    })
    await p.click('#submit')
    await p.click('#ok')
    await p.waitForSelector('[data-state=filled]', { timeout: 11000 })
    assert.equal(clicks, 0)
    const editor = ctx.pages().find((x) => x.url() === url)
    assert.equal(await editor.inputValue('#title'), '本地表单测试')
    assert.equal(
      (await suggest(editor, { edit: url })).file,
      'input[id="video"]',
    )
    assert.equal((await probe(editor, { edit: url, fields })).ready, 1)
    await p.click('[data-view=compose]')
    await p.click('[data-mode=now]')
    await p.click('#submit')
    await p.click('#ok')
    await p.waitForSelector('[data-state=accepted]', { timeout: 11000 })
    assert.equal(clicks, 1)
    await p.click('[data-view=settings]')
    await p.locator('.account').last().getByText('编辑').click()
    await p.fill('#name', '新名称')
    await p.click('#config .primary')
    await p.locator('.account').last().getByText('新名称').waitFor()
    await p.locator('.account').last().getByText('删除').click()
    await p.click('#ok')
    await p
      .locator('#accounts')
      .getByText('新名称', { exact: true })
      .waitFor({ state: 'detached' })
    assert.equal(await p.locator('.account').count(), 5)
    assert.deepEqual(errors, [])
    console.log(
      'PASS Desktop, mobile, account CRUD, CSS checks, prefill and one simulated submission',
    )
  } finally {
    await browser.close()
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
