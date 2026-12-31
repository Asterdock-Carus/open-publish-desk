const { trusted, delay } = require('./browser.cjs')
const { coverFile } = require('./covers.cjs')
const fail = (msg) => {
  throw Object.assign(Error(msg), { public: msg })
}
const norm = (t) => t.trim().replace(/\s+/g, ' ')
const caption = (j) =>
  [j.desc, j.tags.map((t) => '#' + t + '#').join(' ')]
    .filter(Boolean)
    .join('\n')
async function onScreen(p, sel, text) {
  const item = p.locator(sel).filter({ hasText: text, visible: true }).first()
  await item.scrollIntoViewIfNeeded({ timeout: 10000 })
  await item.click({ timeout: 7000 })
  await delay(450)
}
async function finishWB(p, j, file, update, active) {
  const title = p.locator('input[placeholder*=填写标题]')
  await title.fill(j.title)
  const body = p.locator('textarea[placeholder*=新鲜事]')
  await body.fill(caption(j))
  await body.blur()
  if (!active()) fail('任务已停止')
  await onScreen(p, '.wbpro-select', /请进行内容声明/)
  await p.getByRole('button', { name: j.statement, exact: true }).click()
  await p.getByRole('button', { name: '确定', exact: true }).click()
  await delay(650)
  update('filling', '设置微博封面')
  await p.locator('a').filter({ hasText: '上传封面' }).first().click()
  const dialog = p
    .locator('.wbpro-layer')
    .filter({ hasText: '编辑封面', visible: true })
    .last()
  await dialog.waitFor()
  await p
    .locator('input[type=file][accept^=".jpg"]')
    .first()
    .setInputFiles(coverFile(j, j.portrait))
  await delay(4200)
  await dialog
    .getByRole('button', { name: '完成', exact: true })
    .click({ timeout: 18000 })
  await dialog.waitFor({ state: 'hidden', timeout: 110000 })
  await delay(800)
  if (!active()) fail('任务已停止')
  const choose = async (text) => {
    const xy = await p.evaluate((t) => {
      const node = [
        ...document.querySelectorAll(
          '.wbpro-select span,.wbpro-select li,.wbpro-select div,[class*=option]',
        ),
      ]
        .reverse()
        .find(
          (e) =>
            e.innerText.trim() === t &&
            e.offsetWidth &&
            !e.closest('button,[role=button],a'),
        )
      if (!node) return
      node.scrollIntoView({ block: 'nearest' })
      const r = node.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    }, text)
    if (!xy) fail('请手动选择微博频道')
    await delay(400)
    await p.mouse.click(...xy)
    await delay(600)
  }
  await onScreen(p, '.wbpro-select', /请选择合适的频道/)
  await choose(j.category)
  if (j.subcategory) await choose(j.subcategory)
  await onScreen(p, 'label', new RegExp('^' + j.kind + '$'))
  await delay(800)
  return verifyWB(p, j)
}
function verifyWB(p, j) {
  return async () => {
    if (!trusted('wb', p) || new URL(p.url()).pathname !== '/upload/channel')
      fail('微博编辑页面已改变')
    const info = await p.evaluate(() => ({
      text: document.body.innerText,
      title: document.querySelector('input[placeholder*=填写标题]')?.value,
      desc: document.querySelector('textarea[placeholder*=新鲜事]')?.value,
      kind: document
        .querySelector('input[type=radio]:checked')
        ?.closest('label')
        ?.innerText.trim(),
      cover: [...document.images].some(
        (x) =>
          x.width === 200 &&
          x.naturalWidth > 100 &&
          x.className.includes('woo-picture'),
      ),
    }))
    if (
      !info.text.includes('上传完成') ||
      !info.text.includes(j.category) ||
      (j.subcategory && !info.text.includes(j.subcategory)) ||
      !info.text.includes(j.statement) ||
      !info.text.includes('公开') ||
      info.title !== j.title ||
      norm(info.desc || '') !== norm(caption(j)) ||
      info.kind !== j.kind ||
      !info.cover
    )
      fail('微博视频、文案、封面或声明需要核对')
    const submit = p
      .locator('button')
      .filter({ hasText: /^发布$/, visible: true })
    if ((await submit.count()) !== 1 || !(await submit.isEnabled()))
      fail('微博发布按钮不可用')
    return submit
  }
}

module.exports = { finishWB }
