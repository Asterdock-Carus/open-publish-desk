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
      const mocks = {
        't.bilibili.com': [
          '',
          'bili-rich-textarea__inner',
          'bili-dyn-publishing__pics__item',
          '发布动态',
        ],
        'creator.xiaohongshu.com': ['', 'tiptap', 'image-item', '发布'],
        'creator.douyin.com': [
          '<button>发布图文</button>',
          'zone-container',
          'image-item',
          '发布',
        ],
        'channels.weixin.qq.com': [
          '<button>图文</button><button>发表图文</button>',
          'input-editor',
          'picture-item',
          '发表',
        ],
        'weibo.com': ['', '', 'picItem', '发送'],
      }
      const fixture = mocks[new URL(u).hostname]
      if (fixture) {
        const [enter, cls, preview, post] = fixture
        return r.fulfill({
          contentType: 'text/html; charset=utf-8',
          body:
            enter +
            '<input type=file accept="image/*" multiple onchange="for(const file of this.files){let box=document.createElement(\'div\');box.className=\'' +
            preview +
            "';box.innerHTML='<img width=30 height=30>';document.body.append(box)}\">" +
            (cls
              ? '<input placeholder="标题"><div class="' +
                cls +
                '" contenteditable="true"></div>'
              : '<textarea placeholder="新鲜事"></textarea>') +
            '<button onclick="submitted();document.querySelector(\'span\').hidden=false">' +
            post +
            '</button><span hidden>' +
            (post === '发表' ? '发表成功' : '发布成功') +
            '</span>',
        })
      }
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
    await p.reload()
    await p.waitForSelector('.target')
    await p.click('[data-format=photos]')
    const photo = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    )
    await p.setInputFiles(
      '#photos',
      ['a.png', 'b.png'].map((name) => ({
        name,
        mimeType: 'image/png',
        buffer: photo,
      })),
    )
    await p.locator('#gallery button[title=后移]').first().click()
    assert.equal(
      await p.locator('#gallery img').first().getAttribute('alt'),
      'b.png',
    )
    await p.click('#all')
    await p.fill('#title', '城市散步指南')
    await p.fill('#desc', '清晨沿着河岸散步。')
    await p.click('[data-mode=timer]')
    await p.selectOption('#rule', 'weekly')
    await p.locator('#weekdays input').first().check()
    await p.click('#dates summary')
    assert.equal(await p.locator('#dateList div').count(), 3)
    await p.setViewportSize({ width: 390, height: 844 })
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      0,
    )
    await p.setViewportSize({ width: 1440, height: 950 })
    await p.click('#submit')
    await p.click('#ok')
    await p.waitForSelector('#jobs .jobTitle input')
    assert.equal(await p.locator('#jobs .jobTitle input').count(), 3)
    await p.locator('#jobs').getByText('选中同组').first().click()
    await p.click('[data-op=pause]')
    await p.click('#ok')
    await p.waitForSelector('[data-state=paused]')
    assert.equal(await p.locator('[data-state=paused]').count(), 15)
    await p.click('#pickAll')
    await p.click('[data-op=move]')
    await p.fill('#gap', '180')
    await p.click('#ok')
    await p.waitForSelector('[data-op=move]:disabled')
    await p.click('#pickAll')
    await p.click('[data-op=resume]')
    await p.click('#ok')
    await p.waitForSelector('[data-state=queued]')
    await p.click('#pickAll')
    await p.click('[data-op=cancel]')
    await p.click('#ok')
    await p.waitForSelector('[data-state=cancelled]')
    await p.click('[data-view=agents]')
    await p.fill('#agentName', '测试助手')
    await p.locator('#granted input').first().check()
    await p.click('#grant button')
    await p.waitForSelector('#secret[open]')
    assert.match(await p.textContent('#keyValue'), /^opd_/)
    await p.click('#doneKey')
    await p.click('#tokens .danger')
    await p.click('#ok')
    await p.waitForSelector('#tokens article', { state: 'detached' })
    await p.click('[data-view=compose]')
    await p.click('[data-mode=now]')
    await p.click('#submit')
    await p.click('#ok')
    await p.waitForFunction(
      () => document.querySelectorAll('[data-state=accepted]').length === 6,
      null,
      { timeout: 45000 },
    )
    assert.equal(clicks, 6)
    assert.deepEqual(errors, [])
    console.log(
      'PASS Desktop, mobile, account CRUD, CSS checks, prefill video, album, five mock sites, series, batch and Agent access',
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
