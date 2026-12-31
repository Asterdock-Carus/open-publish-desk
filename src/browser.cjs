const { chromium } = require('playwright-core')
const path = require('node:path')
const { sites, fail } = require('./platforms.cjs')
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
function trusted(k, frame) {
  try {
    return (
      new URL(frame.url()).origin ===
      new URL(typeof k === 'string' ? sites[k].edit : k.edit).origin
    )
  } catch {
    return false
  }
}
class Sessions {
  constructor(base) {
    this.base = base
    this.open = new Map()
    this.loginTabs = new Map()
    this.launching = new Set()
  }
  async context(account) {
    const id = account.id
    if (!this.open.has(id)) {
      const launch = async () => {
        const dir = path.join(this.base, 'profiles', id)
        for (const channel of process.env.OPD_BROWSER
          ? [process.env.OPD_BROWSER]
          : ['chrome', 'msedge']) {
          try {
            const ctx = await chromium.launchPersistentContext(dir, {
              channel,
              headless: false,
              viewport: null,
              locale: 'zh-CN',
              args: ['--start-maximized'],
            })
            ctx.on('close', () => {
              this.open.delete(id)
              this.loginTabs.delete(id)
            })
            ctx.setDefaultTimeout(10000)
            return ctx
          } catch {}
        }
        fail(
          '无法启动浏览器，请检查是否已安装 Chrome 或 Edge，或关闭占用此账号的窗口',
        )
      }
      this.open.set(
        id,
        launch().catch((e) => {
          this.open.delete(id)
          throw e
        }),
      )
    }
    return this.open.get(id)
  }
  async login(a) {
    if (this.launching.has(a.id)) return
    this.launching.add(a.id)
    try {
      const ctx = await this.context(a)
      let tab = this.loginTabs.get(a.id)
      if (tab && !tab.isClosed()) {
        await tab.bringToFront()
        return
      }
      tab =
        ctx.pages().find((p) => p.url() === 'about:blank') ||
        (await ctx.newPage())
      this.loginTabs.set(a.id, tab)
      await tab.bringToFront()
      await tab.goto(a.edit, { waitUntil: 'domcontentloaded', timeout: 45000 })
      if (a.type === 'xhs' && trusted(a, tab))
        await tab
          .locator('div[class*="login-box"] img.css-wemwzq')
          .first()
          .click({ timeout: 1800 })
          .catch(() => {})
    } finally {
      this.launching.delete(a.id)
    }
  }
  state(a) {
    if (this.launching.has(a.id)) return '打开中'
    const p = this.loginTabs.get(a.id)
    if (p && !p.isClosed()) return trusted(a, p) ? '后台已打开' : '核对登录'
    return this.open.has(a.id) ? '浏览器已打开' : '未打开'
  }
  async close(id) {
    const ctx = await this.open.get(id)
    if (ctx) await ctx.close()
  }
}
module.exports = { Sessions, trusted, delay }
