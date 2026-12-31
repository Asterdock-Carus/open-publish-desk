const { delay } = require('./browser.cjs')
const coverFile = (job) => job.coverPath
async function cover(p, k, j) {
  const wide = coverFile(j),
    square = coverFile(j, true)
  const ok = async (modal, names) => {
    const b = modal
      .locator('button,.d-button,.bcc-button')
      .filter({ hasText: names, visible: true })
      .last()
    await b.click({ timeout: 22000 })
    await modal.waitFor({ state: 'hidden', timeout: 65000 })
  }
  if (k === 'xhs') {
    await p
      .locator('.pk-cover-guide-confirm:visible')
      .first()
      .click({ timeout: 1000 })
      .catch(() => {})
    await p
      .locator('.cover-edit-entry:visible, .upload-cover:visible')
      .first()
      .click({ timeout: 30000 })
    const modal = p
      .locator('.d-modal:visible')
      .filter({ hasText: '设置封面' })
      .first()
    await modal.waitFor()
    const upload = modal.locator('input[aria-label="上传封面图片"]')
    await upload.setInputFiles(square, { timeout: 15000 })
    await modal
      .locator('img.uploaded-thumbnail-img')
      .waitFor({ timeout: 20000 })
    await delay(1600)
    await ok(modal, /^完成$|^确定$/)
  } else if (k === 'wx') {
    let count = 0
    for (const [sel, src] of [
      ['.vertical-cover-wrap', square],
      ['.horizon-cover-wrap,.horizontal-cover-wrap', wide],
    ]) {
      const slot = p.locator(sel).filter({ visible: true }).first()
      if (!(await slot.count())) continue
      await slot.hover()
      await slot.getByText('编辑', { exact: true }).first().click()
      const modal = p
        .locator('.weui-desktop-dialog:visible')
        .filter({ hasText: /封面|个人主页卡片/ })
        .last()
      await modal.locator('input[type=file]').first().setInputFiles(src)
      await delay(2200)
      const crop = p
        .locator('.weui-desktop-dialog:visible')
        .filter({ hasText: '裁剪封面图' })
        .last()
      if (
        await crop
          .getByText('确定', { exact: true })
          .isVisible()
          .catch(() => false)
      )
        await crop.getByText('确定', { exact: true }).click()
      await ok(modal, /^确认$|^完成$|^确定$/)
      count++
    }
    if (!count) throw Error('missing cover control')
  } else if (k === 'dy') {
    const area = p
      .locator('[class*="cover-"]:has(img)')
      .filter({ visible: true })
      .first()
    await area.hover({ timeout: 15000 })
    const edit = p
      .getByText(/^(编辑|选择|设置)封面$/)
      .filter({ visible: true })
      .first()
    await ((await edit.count()) ? edit : area).click()
    const modal = p.locator('.dy-creator-content-modal:visible').first()
    await modal.waitFor({ timeout: 12000 })
    const load = async (src) => {
      await modal
        .locator(
          '.semi-upload:has(.semi-upload-drag-area-main-text) input.semi-upload-hidden-input',
        )
        .first()
        .setInputFiles(src)
      await delay(3500)
    }
    let found = false
    for (const [tab, src] of [
      ['设置竖封面', square],
      ['设置横封面', wide],
    ]) {
      const b = modal.getByText(tab, { exact: true }).first()
      if (await b.isVisible()) {
        await b.click()
        await delay(800)
        await load(src)
        found = true
      }
    }
    if (!found) await load(j.portrait ? square : wide)
    await ok(modal, /^完成$/)
  } else if (k === 'bili') {
    const edit = p
      .getByText(/^(更改封面|设置封面|修改封面|编辑封面|更换封面)$/)
      .filter({ visible: true })
      .first()
    await edit.click({ timeout: 24000 })
    const panel = p
      .locator(
        '.bcc-dialog:visible,.cover-dialog:visible,.cover-editor:visible,.cover-modal:visible,[role=dialog]:visible,.cover-select:visible',
      )
      .filter({ hasText: '封面' })
      .last()
    await panel.waitFor()
    const tab = panel.getByText(/^(上传封面|本地上传|上传图片)$/).first()
    if (await tab.isVisible()) await tab.click()
    await panel.locator('input[type=file]').first().setInputFiles(wide)
    await delay(2500)
    await ok(panel, /^完成$|^确定$|^确认$/)
  }
}
module.exports = { coverFile, cover }
