const sites = require('./platforms.cjs')
const { trusted, delay } = require('./browser.cjs')
const fields = {
  wb: {
    title: 'input[placeholder*="填写标题"]',
    body: 'textarea[placeholder*="新鲜事"]',
    button: 'button,[role=button]',
    label: /^发\s*布$/,
    done: /发布成功|已成功发布|再发一条视频/,
  },
  xhs: {
    title: 'input[placeholder*="标题"]',
    body: '.tiptap[contenteditable=true], .ProseMirror[contenteditable=true], #post-textarea[contenteditable=true]',
    button: 'button, [role=button], d-button, xhs-publish-btn',
    label: /^发\s*布$/,
    done: /发布成功|笔记已发布|已提交审核/,
  },
  wx: {
    title: 'input[placeholder*="短标题"], .short-title input',
    body: 'div.input-editor[contenteditable],div.input-editor[contenteditable=true], div.input-editor [contenteditable=true], [contenteditable=true][data-placeholder*="描述"]',
    button: 'button, [role=button]',
    label: /^发\s*表$/,
    done: /发表成功|发布成功|已提交审核/,
  },
  dy: {
    title: 'input[placeholder*="作品标题"],input[placeholder*="填写标题"]',
    body: 'div.zone-container[contenteditable=true],.editor-kit-container [contenteditable=true],.public-DraftEditor-content[contenteditable=true]',
    button: 'button, [role=button]',
    label: /^发\s*布$/,
    done: /发布成功|已提交审核|作品已发布/,
  },
  bili: {
    title:
      'input[placeholder*="标题"],.video-title input,.title-input-wrp input',
    body: '.ql-editor[contenteditable=true], .desc-v2-container [contenteditable=true],textarea[placeholder*="简介"],.ProseMirror[contenteditable=true]',
    button:
      'button,[role=button],.submit-add,.submit-btn,.submit-button,span.submit-add',
    label: /^立即投稿$|^提交投稿$|^投\s*稿$/,
    done: /投稿成功|稿件提交成功|已成功投稿/,
  },
}
function stop(msg) {
  throw Object.assign(new Error(msg), { public: msg })
}
const norm = (s) => s.replace(/\s+/g, ' ').trim()
const frameList = (p, k) => p.frames().filter((f) => trusted(k, f))
async function until(p, check, ms, reason, active) {
  const end = Date.now() + ms
  do {
    if (!active()) stop('任务已停止')
    if (p.isClosed()) stop('创作页面已关闭')
    let result = await check()
    if (result) return result
    await delay(700)
  } while (Date.now() < end)
  stop(reason)
}
async function locate(p, k, selector, match) {
  for (const f of frameList(p, k)) {
    let l = f.locator(selector).filter({ visible: true })
    if (match) l = l.filter({ hasText: match })
    if ((await l.count()) === 1) return l.first()
  }
}
async function findUpload(p, k, active) {
  let entered = false
  return until(
    p,
    async () => {
      const u = new URL(p.url())
      if (u.hostname === 'passport.bilibili.com' || /^\/login/.test(u.pathname))
        stop('登录已失效，请重新扫码')
      if (!trusted(k, p)) return
      if (k === 'wb') {
        if (u.pathname.includes('login')) stop('请先扫码登录微博')
        if (u.pathname === '/upload/channel') {
          const upload = p
            .getByRole('button', { name: '上传视频', exact: true })
            .first()
          if (await upload.isVisible())
            return {
              setInputFiles: async (file) => {
                const [choice] = await Promise.all([
                  p.waitForEvent('filechooser', { timeout: 9000 }),
                  upload.click(),
                ])
                if (!trusted(k, p) || !active()) stop('停止上传')
                await choice.setFiles(file)
              },
            }
        }
        return
      }
      const text = await p
        .locator('body')
        .first()
        .innerText({ timeout: 1500 })
        .catch(() => '')
      if (/扫码登录|短信登录|登录视频号助手|密码登录/.test(text))
        stop('请先在创作后台扫码登录')
      if (k === 'wx' && !entered && !u.pathname.includes('post/create')) {
        const b = p.getByRole('button', { name: '发表视频', exact: true })
        if ((await b.count()) === 1 && (await b.isVisible())) {
          entered = true
          await b.click()
          return
        }
      }
      if (k === 'wx' && !u.pathname.includes('post/create')) return
      for (const f of frameList(p, k)) {
        const files = f.locator('input[type=file]:not([disabled])')
        let eligible = []
        for (let i = 0; i < (await files.count()); i++) {
          let file = files.nth(i),
            accept = (await file.getAttribute('accept')) || ''
          if (/video|mp4|mov|m4v/i.test(accept)) return file
          if (!accept || accept === '*/*') eligible.push(file)
        }
        if (
          eligible.length === 1 &&
          /上传视频|选择视频|上传文件|上传作品|点击上传|视频拖|发表视频|选择文件/.test(
            await f
              .locator('body')
              .first()
              .innerText({ timeout: 1500 })
              .catch(() => ''),
          )
        )
          return eligible[0]
      }
    },
    45000,
    '未识别视频上传框，请检查登录、弹窗或页面版本',
    active,
  )
}
const value = async (l) =>
  norm(await l.evaluate((el) => ('value' in el ? el.value : el.innerText)))
async function prepare(p, k, job, file, update, active) {
  const spec = fields[k],
    site = sites[k]
  update('opening', '检查创作后台')
  await p.goto(k === 'wb' ? 'https://weibo.com/upload/channel' : site.edit, {
    waitUntil: 'domcontentloaded',
    timeout: 50000,
  })
  const uploader = await findUpload(p, k, active)
  if (!trusted(k, p) || !active()) stop('页面已变化，未上传')
  update('uploading', '上传视频')
  await uploader.setInputFiles(file, { timeout: 120000 })
  if (k === 'wb') {
    await until(
      p,
      async () => {
        if (
          await p
            .getByText(/上传失败|视频格式不支持/)
            .filter({ visible: true })
            .count()
        )
          stop('微博上传失败')
        return await p
          .getByText(/上传完成|上传成功/)
          .filter({ visible: true })
          .count()
      },
      1800000,
      '微博上传未确认',
      active,
    )
    return require('./weibo.cjs').finishWB(p, job, file, update, active)
  }
  const title = await until(
    p,
    async () => {
      let input = await locate(p, k, spec.title)
      if (input) return input
      if (
        (await p
          .getByText(/视频上传失败|格式不支持|不支持该格式|上传出错/)
          .count()) > 0
      )
        stop('视频上传失败，请检查格式和网络')
    },
    1800000,
    '等待标题框超时，请检查上传情况',
    active,
  )
  update('filling', '填写标题和简介')
  const desired = k === 'wx' ? job.short : job.title
  const description = [
    job.desc,
    k === 'bili'
      ? ''
      : job.tags.map((t) => '#' + t + (k === 'wb' ? '#' : '')).join(' '),
  ]
    .filter(Boolean)
    .join('\n')
  await title.fill(desired)
  await title.blur()
  let body = await locate(p, k, spec.body)
  if (description && !body)
    body = await until(
      p,
      () => locate(p, k, spec.body),
      12000,
      '未识别文案编辑框',
      active,
    )
  if (body) {
    await body.fill(description)
    await body.blur()
  }
  if (k === 'bili') {
    const tag = await locate(
      p,
      k,
      'input[placeholder*="标签"],input[placeholder*="按回车"],.tag-input-wrp input,.tag-input input',
    )
    if (!tag) stop('未识别 B 站标签框，请手动核对')
    for (const t of job.tags) {
      await tag.fill(t)
      if (!active()) stop('任务已停止')
      await tag.press('Enter')
      await delay(350)
    }
    await tag.blur()
  }
  update('uploading', '等待上传完成和平台校验')
  await until(
    p,
    async () => {
      const text = (
        await Promise.all(
          frameList(p, k).map((f) =>
            f.evaluate(() => document.body.innerText).catch(() => ''),
          ),
        )
      ).join('\n')
      if (/视频上传失败|转码失败/.test(text)) stop('上传失败，请查看平台')
      return (
        !/正在上传|上传中|正在转码|正在处理视频/.test(text) &&
        /上传成功|上传完成|重新上传|设置封面|修改封面|编辑封面|更换视频|替换视频|封面预览|删除视频|100%|已上传/.test(
          text,
        )
      )
    },
    1800000,
    '等待上传完成超时',
    active,
  )
  if (job.coverPath) {
    update('filling', '设置封面')
    try {
      await require('./covers.cjs').cover(p, k, job)
    } catch {
      stop('未确认封面已应用，请在创作页检查封面')
    }
  }
  if (k === 'xhs' && job.ai) {
    await p.getByText('添加内容类型声明', { exact: false }).first().click()
    await p.getByText('笔记含AI合成内容', { exact: true }).first().click()
  }
  if (job.mode === 'fill') return
  const check = async () => {
    if (!trusted(k, p)) stop('页面已跳转，请核对后台')
    if (
      (await value(title)) !== norm(desired) ||
      (body && (await value(body)) !== norm(description))
    )
      stop('后台标题或文案与填写内容不一致，请核对')
    const frames = frameList(p, k)
    const text = (
      await Promise.all(
        frames.map((f) =>
          f.evaluate(() => document.body.innerText).catch(() => ''),
        ),
      )
    ).join('\n')
    if (
      /视频上传失败|上传出错|转码失败|格式不支持|重新登录|请完成安全验证|验证码登录/.test(
        text,
      )
    )
      stop('上传异常或需要验证，请查看创作页')
    if (/正在上传|上传中|正在转码|转码中|正在处理视频|正在校验/.test(text))
      return
    if (k === 'bili' && job.tags.some((t) => !text.includes(t)))
      stop('B 站标签未全部生效，请手动检查')
    if (
      await locate(
        p,
        k,
        'input[type=checkbox]:checked + [class*=schedule], input[type=radio]:checked + [class*=schedule], [class*=schedule] [aria-checked=true], [class*=timer] [aria-checked=true]',
      )
    )
      stop('后台已选择定时，请核对时间')
    let submit = await locate(p, k, spec.button, spec.label)
    if (k === 'xhs' && !submit) {
      const host = p.locator('xhs-publish-btn')
      const b = await host.boundingBox().catch(() => null)
      if (
        b &&
        b.width === 864 &&
        b.height === 90 &&
        !(await p.locator('.d-datepicker-input-filter input:visible').count())
      ) {
        submit = {
          isEnabled: async () => true,
          getAttribute: async () => '',
          click: (opts) => host.click({ ...opts, position: { x: 504, y: 45 } }),
        }
      }
    }
    if (
      !submit ||
      !(await submit.isEnabled()) ||
      /disabled/.test((await submit.getAttribute('class')) || '')
    )
      return
    if (
      !/上传成功|上传完成|上传完毕|重新上传|重新选择视频|更换视频|替换视频|修改封面|设置封面|编辑封面|封面预览|100%|删除视频|上传已完成|已上传/.test(
        text,
      ) &&
      !(await locate(
        p,
        k,
        'video[src], .media-status-content .tag-inner, .video-preview, .cover-preview img',
      ))
    )
      return
    return submit
  }
  await delay(1800)
  await until(
    p,
    check,
    1800000,
    '未确认上传完成或发布按钮不可用，请在后台核对',
    active,
  )
  return async () => {
    if (!active()) stop('任务已停止')
    let submit = await check()
    if (!submit || !active()) stop('提交前页面已变化，请人工核对')
    return submit
  }
}
async function send(p, k, button, mark) {
  await button.click({ trial: true, timeout: 6000 })
  if (!trusted(k, p) || !mark()) stop('提交已停止')
  await button.click({ timeout: 7000 })
  const receipt = await until(
    p,
    async () => {
      for (const f of frameList(p, k)) {
        if (
          (await f
            .getByText(fields[k].done)
            .filter({ visible: true })
            .count()) > 0
        )
          return true
      }
    },
    25000,
    '未收到明确回执，请查作品管理，避免重复发布',
    () => true,
  )
  return receipt
}
module.exports = { prepare, send, stop }
