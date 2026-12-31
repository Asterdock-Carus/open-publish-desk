const { delay, trusted } = require('./browser.cjs')
const { fail } = require('./platforms.cjs')
// Only use the platform's public creator interface. A missing control stops this account.
const specs = {
  xhs: {
    url: 'https://creator.xiaohongshu.com/publish/publish?from=homepage&target=image',
    title: 'input[placeholder*="标题"]',
    body: '.tiptap[contenteditable=true],.ProseMirror[contenteditable=true]',
    label: /^发\s*布$/,
    done: /^发布成功|^笔记已发布/,
    preview:
      '.img-preview,.upload-img-item,.img-item,.image-item,.image-preview-item,.img-container img',
  },
  dy: {
    url: 'https://creator.douyin.com/creator-micro/content/upload',
    enter: ['发布图文'],
    title: 'input[placeholder*="标题"]',
    body: '.zone-container[contenteditable=true],.editor-kit-container [contenteditable=true]',
    label: /^发\s*布$/,
    done: /^发布成功|^已提交审核/,
    preview:
      '[class*=image-item],[class*=imageItem],[class*=upload-item],[class*=photoItem]',
  },
  wx: {
    url: 'https://channels.weixin.qq.com/platform',
    enter: ['图文', '发表图文'],
    title: 'input[placeholder*="标题"]:not([placeholder*="短标题"])',
    body: '.input-editor[contenteditable],textarea[placeholder*="描述"],[contenteditable][data-placeholder*="正文"]',
    label: /^发\s*表$/,
    done: /^发表成功|^已提交审核/,
    preview: '.image-item,.img-item,.upload-img-item,.picture-item,.pic-item',
  },
  bili: {
    url: 'https://t.bilibili.com/',
    body: '.bili-rich-textarea__inner[contenteditable],.bili-dyn-publishing__input [contenteditable],.bili-dyn-publishing [contenteditable]',
    label: /^发布动态$|^发\s*布$/,
    done: /^发布成功|^动态发布成功/,
    preview:
      '.bili-dyn-publishing__pics__item,.bili-upload-img,.bili-dyn-publishing__pic',
  },
  wb: {
    url: 'https://weibo.com/',
    body: 'textarea[placeholder*="新鲜事"]',
    label: /^发\s*送$/,
    done: /^发布成功|^发送成功|^微博已发布/,
    preview:
      '[class*=picList] .woo-picture,[class*=pic_list] img,[class*=picbox] img,[class*=upload] .woo-picture-img,[class*=picItem] img',
  },
}
const onPage = (k, p) => trusted({ edit: specs[k].url }, p)
const text = (s) => s.replace(/\s+/g, ' ').trim()
async function until(p, k, active, fn, msg, ms = 30000) {
  const end = Date.now() + ms
  do {
    if (!active() || p.isClosed()) fail('图文任务已停止或窗口已关闭')
    if (onPage(k, p)) {
      const v = await fn()
      if (v) return v
    } else if (/login|passport/.test(p.url())) fail('请在平台后台登录')
    await delay(450)
  } while (Date.now() < end)
  fail(msg)
}
async function unique(p, css) {
  if (!css) return
  const loc = p.locator(css).filter({ visible: true })
  if ((await loc.count()) === 1) return loc
}
async function prepare(p, k, j, paths, update, active) {
  const spec = specs[k]
  await p.goto(spec.url, { waitUntil: 'domcontentloaded', timeout: 45000 })
  for (const label of spec.enter || []) {
    const button = await until(
      p,
      k,
      active,
      async () => {
        const b = p.getByText(label, { exact: true }).filter({ visible: true })
        return (await b.count()) === 1 ? b : null
      },
      '未找到「' + label + '」入口，请核对账号权限',
    )
    await button.click()
  }
  update('uploading', '上传 ' + paths.length + ' 张图片')
  const upload = await until(
    p,
    k,
    active,
    async () => {
      const inputs = p.locator('input[type=file]:not([disabled])')
      const matches = []
      for (const input of await inputs.all()) {
        const accept = (await input.getAttribute('accept')) || ''
        if (!/image|jpeg|jpg|png|webp/i.test(accept)) continue
        if (paths.length > 1 && !(await input.evaluate((e) => e.multiple)))
          continue
        matches.push(input)
      }
      return matches.length === 1 ? matches[0] : null
    },
    '未找到唯一的图文上传框，请检查图文权限或打开方式',
  )
  if (!active() || !onPage(k, p)) fail('发布页面已变化')
  if (await p.locator(spec.preview).filter({ visible: true }).count())
    fail('页面已有图片，请先检查草稿')
  await upload.setInputFiles(paths, { timeout: 90000 })
  const body = await until(
    p,
    k,
    active,
    () => unique(p, spec.body),
    '找不到正文框，请在创作后台检查',
  )
  const title = await unique(p, spec.title)
  const caption = [
    !title && j.title,
    j.desc,
    j.tags.map((t) => '#' + t + (k === 'wb' ? '#' : '')).join(' '),
  ]
    .filter(Boolean)
    .join('\n')
  update('filling', '填写图文标题和正文')
  if (title) await title.fill(j.title)
  await body.fill(caption)
  await body.blur()
  if (k === 'xhs' && j.ai) {
    await p.getByText('添加内容类型声明', { exact: false }).first().click()
    await p.getByText('笔记含AI合成内容', { exact: true }).first().click()
  }
  if (j.mode === 'fill') return
  async function check() {
    const current = await body.evaluate((e) =>
      'value' in e ? e.value : e.innerText,
    )
    if (
      text(current) !== text(caption) ||
      (title && text(await title.inputValue()) !== text(j.title))
    )
      fail('图文内容发生变化，请在创作页核对')
    const pageText = await p.locator('body').first().innerText()
    if (/上传失败|图片违规|不支持该格式|需要验证|照片过大/.test(pageText))
      fail('图片上传失败或需要验证')
    if (/上传中|正在上传|图片处理中|正在处理/.test(pageText)) return
    const previews = p.locator(spec.preview).filter({ visible: true })
    if ((await previews.count()) !== paths.length) return
    if (await p.getByText(spec.done).filter({ visible: true }).count())
      fail('页面已显示成功提示，停止重复操作')
    const submit = p
      .locator('button,[role=button],.bili-dyn-publishing__action__btn')
      .filter({ visible: true, hasText: spec.label })
    if (
      (await submit.count()) === 1 &&
      (await submit.isEnabled()) &&
      !/disabled/.test((await submit.getAttribute('class')) || '')
    )
      return submit
  }
  await delay(1500)
  await until(
    p,
    k,
    active,
    check,
    '未能核对图片数量或发布按钮，请在页面检查',
    90000,
  )
  return () => until(p, k, active, check, '图文提交前检查未通过', 3000)
}
async function send(p, k, button, mark) {
  await button.click({ trial: true })
  if (!onPage(k, p) || !mark()) fail('停止提交')
  await button.click()
  await until(
    p,
    k,
    () => true,
    () => p.getByText(specs[k].done).filter({ visible: true }).count(),
    '未确认结果，请检查作品管理',
  )
}
module.exports = { prepare, send }
