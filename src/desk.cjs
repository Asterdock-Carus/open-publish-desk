const fs = require('node:fs'),
  path = require('node:path'),
  { randomUUID } = require('node:crypto')
const { account, defaults, sites, str, fail } = require('./platforms.cjs')
const { Sessions, delay } = require('./browser.cjs')
const builtIn = require('./publish.cjs')
const custom = require('./custom.cjs')
const { batch, files, expand } = require('./planner.cjs')
const { validateSizes } = require('./album.cjs')
const photos = require('./photos.cjs')
const running = ['opening', 'uploading', 'filling', 'waiting']
const live = (s) =>
  s === 'paused' || s === 'queued' || s === 'sending' || running.includes(s)
const minute = 60000
function validate(d, accounts, now = Date.now()) {
  if (!['timer', 'now', 'fill'].includes(d.mode)) fail('请选择发布模式')
  if (d.mode !== 'fill' && d.consent !== true) fail('请确认发布范围')
  if (
    !Array.isArray(d.ids) ||
    !d.ids.length ||
    new Set(d.ids).size !== d.ids.length
  )
    fail('请至少选择一个账号')
  const selected = d.ids.map((id) =>
    accounts.find((a) => a.id === id && a.enabled),
  )
  if (selected.some((a) => !a)) fail('目标账号不可用，请刷新页面')
  if (!d.revisions || selected.some((a) => d.revisions[a.id] !== a.rev))
    fail('账号设置已变化，请刷新并确认')
  const format = d.format ?? 'video'
  if (!['video', 'photos'].includes(format)) fail('请选择视频或图文')
  const album = format === 'photos'
  if (album) {
    validateSizes(d.sizes)
    if (d.coverSize) fail('图文使用首图作为封面')
  }
  const has = (type) => selected.some((a) => a.type === type)
  const when = d.mode === 'timer' ? d.when : now
  if (
    !Number.isSafeInteger(when) ||
    (d.mode === 'timer' && (when <= now || when - now > 366 * 24 * 60 * minute))
  )
    fail('请选择未来一年内的时间')
  const title = str(d.title, 120, true),
    desc = str(d.desc, 800)
  if (
    !Array.isArray(d.tags) ||
    d.tags.length > 5 ||
    d.tags.some(
      (t) => typeof t !== 'string' || !t || t.length > 20 || /[\s#,，]/.test(t),
    )
  )
    fail('最多 5 个标签，每个 1–20 字')
  const tags = [...new Set(d.tags)]
  if (!album && has('bili') && !tags.length) fail('哔哩哔哩投稿需要标签')
  const short = !album && has('wx') ? str(d.short, 16, true) : ''
  if (
    !album &&
    has('wx') &&
    (short.length < 6 || /[^\p{L}\p{N} ]/u.test(short))
  )
    fail('视频号短标题需 6–16 字，不含标点')
  const extras = {}
  if (!album && has('wb')) {
    if (!d.coverSize) fail('请为微博选择封面')
    if (
      !['原创', '二创'].includes(d.kind) ||
      ![
        '含AI生成内容',
        '含虚构演绎内容',
        '我的内容无需声明',
        '内容为转载',
        '内容含营销信息',
        '个人观点，仅供参考',
      ].includes(d.statement)
    )
      fail('请核对微博类型和内容声明')
    Object.assign(extras, {
      kind: d.kind,
      statement: d.statement,
      category: str(d.category, 20, true),
      subcategory: str(d.subcategory || '', 20),
    })
  }
  const parts = {}
  for (const a of selected) {
    const limit = sites[a.type]?.limit || 120
    if (title.length > limit) fail(a.name + ' 的标题上限为 ' + limit + ' 字')
    if (a.type === 'custom' && d.mode !== 'fill') {
      if (!a.fields.submit || !a.fields.success || !a.fields.ready)
        fail(a.name + ' 仅支持预填，请补全自动发布选项')
      if (d.coverSize && !a.fields.cover) fail(a.name + ' 没有配置封面上传框')
      if (!a.fields.body && (desc || tags.length))
        fail(a.name + ' 没有配置正文框')
      if (!a.fields.title && !a.fields.body)
        fail(a.name + ' 至少需要配置标题或正文')
    }
    parts[a.id] = {
      name: a.name,
      type: a.type,
      origin: new URL(a.edit).origin,
      state: 'queued',
      note: d.mode === 'timer' ? '等待预上传' : '排队中',
    }
  }
  return {
    parts,
    format,
    mode: d.mode,
    when,
    title,
    desc,
    tags,
    short,
    ai: d.ai === true,
    ...extras,
  }
}
class Desk {
  constructor(
    root,
    sessions = new Sessions(root),
    drivers = { builtIn, custom },
  ) {
    this.root = root
    this.sessions = sessions
    this.drivers = drivers
    this.path = path.join(root, 'desk.json')
    fs.mkdirSync(root, { recursive: true, mode: 0o700 })
    this.pages = new Map()
    this.locks = new Set()
    const state = fs.existsSync(this.path)
      ? JSON.parse(fs.readFileSync(this.path, 'utf8'))
      : { accounts: defaults().map((a) => ({ ...a, rev: 1 })), jobs: [] }
    this.accounts = state.accounts
    this.jobs = state.jobs
    this.agents = state.agents || []
    for (const j of this.jobs)
      for (const part of Object.values(j.parts)) {
        if (part.state === 'sending')
          Object.assign(part, {
            state: 'unknown',
            note: '提交时程序退出，先核对平台记录',
          })
        else if (running.includes(part.state))
          Object.assign(part, { state: 'manual', note: '操作中断，未自动重发' })
      }
    this.save()
  }
  save() {
    fs.writeFileSync(
      this.path + '.tmp',
      JSON.stringify({
        accounts: this.accounts,
        jobs: this.jobs,
        agents: this.agents,
      }),
      { flush: true, mode: 0o600 },
    )
    fs.renameSync(this.path + '.tmp', this.path)
  }
  get(id) {
    const a = this.accounts.find((x) => x.id === id)
    if (!a) fail('找不到账号')
    return a
  }
  busy(id) {
    return this.jobs.some((j) => live(j.parts[id]?.state)) || this.locks.has(id)
  }
  configure(d) {
    const prev = d.id ? this.get(d.id) : null
    if (prev && (this.busy(d.id) || d.rev !== prev.rev))
      fail('有待执行任务或设置已更改，请刷新后再试')
    const a = account(d, prev)
    if (this.accounts.some((x) => x.id !== a.id && x.name === a.name))
      fail('请使用不同的账号名称')
    a.rev = (prev?.rev || 0) + 1
    if (prev) this.accounts[this.accounts.indexOf(prev)] = a
    else this.accounts.push(a)
    this.save()
    return a
  }
  async remove(id) {
    const a = this.get(id)
    if (this.busy(id) || this.sessions.launching?.has(id))
      fail('请先停止该账号任务或等待浏览器打开')
    a.enabled = false
    a.rev++
    this.save()
    await this.sessions.close(id)
    if (!/^[0-9a-f-]{36}$/.test(id)) fail('账号目录异常')
    fs.rmSync(path.join(this.root, 'profiles', id), {
      force: true,
      recursive: true,
      maxRetries: 3,
    })
    this.accounts = this.accounts.filter((x) => x.id !== id)
    this.save()
  }
  status() {
    return {
      accounts: this.accounts.map((a) => ({
        ...a,
        busy: this.busy(a.id),
        executing: this.locks.has(a.id),
        status: this.sessions.state(a),
      })),
      jobs: this.jobs.map(
        ({ hash, file, cover, images, requestKey, ...j }) => j,
      ),
      agents: this.agents.map(({ digest, ...a }) => ({
        ...a,
        inbox: path.join(this.root, 'inbox', a.id),
      })),
    }
  }
  add(input, asset, now = Date.now()) {
    const data = validate(input, this.accounts, now)
    for (const j of this.jobs)
      if (j.mode !== 'fill' && data.mode !== 'fill' && j.hash === asset.hash) {
        for (const id of Object.keys(data.parts)) {
          const old = j.parts[id]
          if (old && !['cancelled', 'missed', 'manual'].includes(old.state))
            fail(old.name + ' 已有相同视频或图文记录，请先核对平台')
        }
      }
    const list = expand(data, input, asset, now)
    this.jobs.unshift(...list)
    try {
      this.save()
    } catch (e) {
      this.jobs.splice(0, list.length)
      throw e
    }
    return list[0]
  }
  batch(d, now) {
    return batch(this, d, now)
  }
  change(part, state, note) {
    Object.assign(part, { state, note, at: Date.now() })
    this.save()
  }
  action({ job, id, op, when }) {
    const j = this.jobs.find((x) => x.id === job)
    if (!j) fail('任务已不存在')
    const part = Object.hasOwn(j.parts, id) ? j.parts[id] : null
    const parts = Object.values(j.parts)
    if (op === 'open' && part) {
      const page = this.pages.get(j.id + id)
      if (!page || page.isClosed()) fail('编辑页已关闭')
      return page.bringToFront()
    }
    if (op === 'cancel') {
      for (const x of id ? [part] : parts)
        if (x && live(x.state) && x.state !== 'sending')
          this.change(x, 'cancelled', '已停止自动提交，请检查平台草稿')
    } else if (op === 'move') {
      if (j.mode !== 'timer' || !parts.every((p) => p.state === 'queued'))
        fail('仅可改期尚未启动的预约')
      if (
        !Number.isSafeInteger(when) ||
        when <= Date.now() ||
        when > Date.now() + 366 * 24 * 60 * minute
      )
        fail('请选择未来一年内的时间')
      j.when = when
      this.save()
    } else if (op === 'resolve' && part?.state === 'unknown')
      this.change(part, 'checked', '已手动核对')
    else if (op === 'delete') {
      if (parts.some((x) => live(x.state) || x.state === 'unknown'))
        fail('请先停止任务或处理未确认的提交')
      this.jobs = this.jobs.filter((x) => x !== j)
      this.save()
      for (const id of Object.keys(j.parts)) this.pages.delete(j.id + id)
      for (const f of files(j))
        if (
          path.basename(f) === f &&
          !this.jobs.some((other) => files(other).includes(f))
        )
          fs.rmSync(path.join(this.root, f), { force: true })
    } else fail('操作无效')
  }
  tick(now = Date.now()) {
    for (const job of [...this.jobs].sort(
      (a, b) => a.when - b.when || a.created - b.created,
    ))
      for (const [id, part] of Object.entries(job.parts)) {
        if (part.state !== 'queued' || job.when > now + 10 * minute) continue
        if (now - job.when > 5 * minute) {
          this.change(part, 'missed', '错过执行时间，未补发')
          continue
        }
        if (this.locks.has(id)) continue
        this.locks.add(id)
        this.run(job, id, part).finally(() => this.locks.delete(id))
      }
  }
  async run(j, id, part) {
    const active = () => running.includes(part.state)
    const update = (s, n) => {
      if (active()) this.change(part, s, n)
    }
    const late = () => j.mode === 'timer' && Date.now() > j.when + 5 * minute
    this.change(part, 'opening', '打开创作后台')
    try {
      const a = this.get(id)
      if (!a.enabled || part.origin !== new URL(a.edit).origin)
        fail('账号配置改变')
      const album = j.format === 'photos'
      const file = album
        ? j.images.map((f) => path.join(this.root, f))
        : path.join(this.root, j.file)
      if (
        album
          ? file.some((f, i) => fs.statSync(f).size !== j.sizes[i])
          : fs.statSync(file).size !== j.bytes
      )
        fail('本地素材已更改')
      const ctx = await this.sessions.context(a)
      if (!active()) return
      const p = await ctx.newPage()
      this.pages.set(j.id + id, p)
      p.once('close', () => this.pages.delete(j.id + id))
      const opts = {
        ...j,
        coverPath: j.cover ? path.join(this.root, j.cover) : null,
      }
      const isCustom = a.type === 'custom'
      const verify = isCustom
        ? await this.drivers.custom.prepareCustom(
            p,
            a,
            opts,
            file,
            update,
            active,
          )
        : album
          ? await photos.prepare(p, a.type, opts, file, update, active)
          : await this.drivers.builtIn.prepare(
              p,
              a.type,
              opts,
              file,
              update,
              active,
            )
      if (!active()) return
      if (j.mode === 'fill') {
        update('filled', '已预填，未点击发布')
        return
      }
      if (j.when > Date.now()) update('waiting', '已预填，等待预约时间')
      while (active() && Date.now() < j.when) {
        if (p.isClosed()) fail('发布窗口已关闭')
        await delay(Math.min(500, j.when - Date.now()))
      }
      if (!active()) return
      if (late()) fail('超过预约时间 5 分钟，未补发')
      const button = await verify()
      if (!active()) return
      const mark = () => {
        if (!active() || late()) return false
        this.change(part, 'sending', '正在提交，请勿重复操作')
        return true
      }
      if (isCustom) await this.drivers.custom.sendCustom(p, a, button, mark)
      else if (album) await photos.send(p, a.type, button, mark)
      else await this.drivers.builtIn.send(p, a.type, button, mark)
      if (part.state === 'sending')
        this.change(
          part,
          'accepted',
          '检测到平台成功提示，请在后台核对审核结果',
        )
    } catch (e) {
      if (part.state === 'sending')
        this.change(part, 'unknown', '未取得明确回执，请先核对作品管理')
      else
        update(
          'manual',
          e.public || '页面或网络异常，请查看编辑页并检查登录、封面及必填项',
        )
    }
  }
}
module.exports = { Desk, validate }
