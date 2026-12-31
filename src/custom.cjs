const { trusted } = require('./browser.cjs')
const { fail } = require('./platforms.cjs')
const clean = (t) => t.trim().replace(/\s+/g, ' ')
async function field(p, a, key) {
  if (!trusted(a, p)) fail('已跳转至其他域名，请在账号页完成登录')
  const css = a.fields[key]
  if (!css) fail('未设置 ' + key + ' 选择器')
  // Only standard CSS in the main document. Never evaluate user-provided script.
  const valid = await p.evaluate((s) => {
    try {
      document.querySelector(s)
      return true
    } catch {
      return false
    }
  }, css)
  if (!valid) fail(key + ' 选择器不是有效 CSS')
  return p.locator('css=' + css)
}
async function probe(p, a) {
  const report = {}
  for (const key of Object.keys(a.fields)) {
    if (!a.fields[key]) continue
    report[key] = await (await field(p, a, key)).count()
  }
  return report
}
async function setFile(p, a, key, file, active) {
  const loc = await field(p, a, key)
  await loc.waitFor({ state: 'attached', timeout: 25000 })
  if (!(await loc.evaluate((e) => e.tagName === 'INPUT' && e.type === 'file')))
    fail('上传框必须是文件输入控件')
  if (!active() || !trusted(a, p)) fail('已停止或发布页域名改变')
  if (
    Array.isArray(file) &&
    file.length > 1 &&
    !(await loc.evaluate((e) => e.multiple))
  )
    fail('该发布页仅支持单图')
  await loc.setInputFiles(file, { timeout: 120000 })
}
async function prepareCustom(p, a, j, file, update, active) {
  await p.goto(a.edit, { waitUntil: 'domcontentloaded', timeout: 45000 })
  update('uploading', '上传素材并等待表单')
  await setFile(
    p,
    a,
    Array.isArray(file) && a.fields.photos ? 'photos' : 'file',
    file,
    active,
  )
  const f = a.fields
  if (j.coverPath && f.cover) await setFile(p, a, 'cover', j.coverPath, active)
  const entries = []
  const body = [
    !f.title && j.title,
    j.desc,
    j.tags.map((t) => '#' + t).join(' '),
  ]
    .filter(Boolean)
    .join('\n')
  for (const [key, value] of [
    ['title', j.title],
    ['body', body],
  ]) {
    if (!f[key]) continue
    const loc = await field(p, a, key)
    await loc.waitFor({ state: 'visible', timeout: 60000 })
    if (!active() || !trusted(a, p)) fail('已停止或发布页域名改变')
    if (
      !(await loc.evaluate(
        (el) =>
          el.isContentEditable ||
          el.tagName === 'TEXTAREA' ||
          (el.tagName === 'INPUT' && ['text', 'search'].includes(el.type)),
      ))
    )
      fail('仅支持普通文本输入框')
    await loc.fill(value)
    await loc.blur()
    entries.push([loc, value])
  }
  if (f.ready)
    await (
      await field(p, a, 'ready')
    ).waitFor({ state: 'visible', timeout: 1800000 })
  return async () => {
    if (!active() || !trusted(a, p)) fail('请检查发布页面和账号')
    if (!f.submit || !f.ready || !f.success) fail('自动提交配置不完整')
    if (!(await (await field(p, a, 'ready')).isVisible()))
      fail('上传完成标志已消失')
    if (await (await field(p, a, 'success')).filter({ visible: true }).count())
      fail('页面已出现成功标志，停止重复提交')
    for (const [loc, value] of entries) {
      const actual = await loc.evaluate((e) =>
        e.isContentEditable ? e.innerText : e.value,
      )
      if (clean(actual) !== clean(value)) fail('表单内容发生变化')
    }
    const button = await field(p, a, 'submit')
    if (
      !(await button.evaluate((e) =>
        e.matches('button, input[type=submit], [role=button]'),
      ))
    )
      fail('请将发布控件设为按钮')
    return button
  }
}
async function sendCustom(p, a, button, mark) {
  await button.click({ trial: true })
  if (!trusted(a, p) || !mark()) fail('已停止提交')
  await button.click()
  await (
    await field(p, a, 'success')
  ).waitFor({ state: 'visible', timeout: 30000 })
  if (!trusted(a, p)) fail('无法确认回执域名')
}
async function suggest(p, a) {
  if (!trusted(a, p)) fail('请先完成登录，返回发布页再识别')
  // Read structure only. Never return input values, cookies or page text.
  return p.evaluate(() => {
    const matches = (q, filter = () => true) =>
      [...document.querySelectorAll(q)].filter(filter)
    const output = {}
    function choose(k, nodes) {
      if (nodes.length !== 1) return
      const node = nodes[0],
        tag = node.localName
      for (const attr of ['name', 'id', 'data-testid', 'type', 'accept']) {
        const val = node.getAttribute(attr)
        if (!val || val.length > 64 || !/^[a-z0-9_.,/* -]+$/i.test(val))
          continue
        const selector = tag + '[' + attr + '="' + val + '"]'
        if (document.querySelectorAll(selector).length === 1) {
          output[k] = selector
          return
        }
      }
      if (document.querySelectorAll(tag).length === 1) {
        output[k] = tag
        return
      }
      const parts = []
      for (
        let current = node;
        current && current !== document.body;
        current = current.parentElement
      ) {
        const children = [...current.parentElement.children].filter(
          (x) => x.localName === current.localName,
        )
        parts.unshift(
          CSS.escape(current.localName) +
            ':nth-of-type(' +
            (children.indexOf(current) + 1) +
            ')',
        )
        const css = parts.join(' > ')
        if (css.length > 240) return
        if (document.querySelectorAll(css).length === 1) {
          output[k] = css
          return
        }
      }
    }
    const files = matches('input[type=file]')
    const videos = files.filter((e) => /video|mp4|mov/i.test(e.accept))
    const pictures = files.filter(
      (e) => /image|png|jpg|jpeg|webp/i.test(e.accept) && !videos.includes(e),
    )
    const albums = pictures.filter((e) => e.multiple)
    const generic = files.filter((e) => !e.accept)
    choose('file', videos.length ? videos : generic.length ? generic : pictures)
    choose('photos', albums.length ? albums : !videos.length ? pictures : [])
    if (videos.length || generic.length)
      choose(
        'cover',
        pictures.filter((e) => !e.multiple),
      )
    choose(
      'title',
      matches('input[type=text],input:not([type])', (e) =>
        /title|标题/i.test(
          [e.name, e.id, e.placeholder, e.getAttribute('aria-label')].join(' '),
        ),
      ),
    )
    choose(
      'body',
      matches(
        'textarea,[contenteditable=true]',
        (e) => e.getClientRects().length,
      ),
    )
    return output
  })
}
module.exports = { prepareCustom, sendCustom, probe, suggest }
