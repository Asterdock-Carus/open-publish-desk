const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { Readable } = require('node:stream')
const { fail, str } = require('./platforms.cjs')
const digest = (s) => crypto.createHash('sha256').update(s).digest('hex')
const perms = ['fill', 'timer', 'now', 'manage']
const inbox = (desk, a) => path.join(desk.root, 'inbox', a.id)
function issue(desk, d) {
  const name = str(d.name, 36, true)
  if (!Array.isArray(d.scope) || d.scope.some((x) => !perms.includes(x)))
    fail('请核对权限')
  if (!Array.isArray(d.accounts) || !d.accounts.length) fail('至少授权一个账号')
  const ids = [...new Set(d.accounts)]
  for (const id of ids) desk.get(id)
  if (desk.agents.some((a) => a.name === name)) fail('Agent 名称重复')
  const key = 'opd_' + crypto.randomBytes(32).toString('base64url')
  const a = {
    name,
    id: crypto.randomUUID(),
    digest: digest(key),
    scope: [...new Set(d.scope)],
    accounts: ids,
    created: Date.now(),
  }
  fs.mkdirSync(inbox(desk, a), { recursive: true, mode: 0o700 })
  desk.agents.push(a)
  try {
    desk.save()
  } catch (e) {
    desk.agents.pop()
    throw e
  }
  return { key, id: a.id, inbox: inbox(desk, a) }
}
function revoke(desk, id) {
  if (!desk.agents.some((a) => a.id === id)) fail('未找到授权')
  const old = desk.agents
  desk.agents = old.filter((a) => a.id !== id)
  try {
    desk.save()
  } catch (e) {
    desk.agents = old
    throw e
  }
  return { revoked: true }
}
function allowed(a, j) {
  return Object.keys(j.parts).every((id) => a.accounts.includes(id))
}
function snapshot(desk, a) {
  const accounts = desk.accounts
    .filter((x) => a.accounts.includes(x.id))
    .map(({ id, name, type, rev, enabled, edit }) => ({
      id,
      name,
      type,
      rev,
      enabled,
      origin: new URL(edit).origin,
    }))
  const jobs = desk.jobs
    .filter((j) => allowed(a, j))
    .map(
      ({ id, title, format = 'video', mode, when, series, parts, source }) => ({
        id,
        title,
        format,
        mode,
        when,
        series,
        parts,
        source,
      }),
    )
  return {
    accounts,
    jobs,
    scope: a.scope,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }
}
function authorize(desk, a, d) {
  if (!desk.agents.includes(a)) fail('已撤销授权')
  if (!a.scope.includes(d.mode) || !['fill', 'now', 'timer'].includes(d.mode))
    fail('授权范围不包含此发布方式')
  if (!Array.isArray(d.ids) || d.ids.some((id) => !a.accounts.includes(id)))
    fail('目标账号超出范围')
  if (d.confirm !== true) fail('需明确设置 confirm 为 true')
  const requestKey = str(d.requestKey, 100, true)
  if (desk.jobs.some((j) => j.agentId === a.id && j.requestKey === requestKey))
    fail('该请求已登记，请查询任务列表')
  return { source: a.name, agentId: a.id, requestKey }
}
function manage(desk, a, d) {
  if (
    !a.scope.includes('manage') ||
    !Array.isArray(d.ids) ||
    !d.ids.every((id) => desk.jobs.some((j) => j.id === id && allowed(a, j)))
  )
    fail('未授权管理这些预约')
  if (d.confirm !== true) fail('请确认批量操作')
  return desk.batch(d)
}
function listFiles(desk, a) {
  return fs
    .readdirSync(inbox(desk, a), { withFileTypes: true })
    .filter(
      (e) => e.isFile() && /\.(jpg|jpeg|png|webp|mov|m4v|mp4)$/i.test(e.name),
    )
    .map((e) => e.name)
}
function localMedia(desk, a, n) {
  if (
    typeof n !== 'string' ||
    !n ||
    /[\\/:]/.test(n) ||
    n !== path.basename(n) ||
    !listFiles(desk, a).includes(n)
  )
    fail('文件必须位于该 Agent 的专用素材目录')
  const root = inbox(desk, a),
    file = path.join(root, n)
  const st = fs.lstatSync(file)
  if (
    !st.isFile() ||
    st.nlink !== 1 ||
    fs.realpathSync(file) !== path.join(fs.realpathSync(root), n)
  )
    fail('仅可使用普通文件')
  return { file, size: st.size }
}
async function create(desk, a, d, receive, input) {
  authorize(desk, a, d)
  const meta = { ...d, consent: true }
  if (typeof d.when === 'string') {
    if (!/(Z|[+-]\d\d:\d\d)$/i.test(d.when)) fail('预约时间需要时区')
    meta.when = Date.parse(d.when)
  }
  meta.revisions = Object.fromEntries(d.ids.map((id) => [id, desk.get(id).rev]))
  meta.tags ??= []
  meta.desc ??= ''
  if (!input) {
    const names = d.files
    if (!Array.isArray(names) || names.length < 1 || names.length > 9)
      fail('请指定素材文件名')
    const files = names.map((n) => localMedia(desk, a, n))
    if (d.format === 'photos') {
      meta.sizes = files.map((x) => x.size)
      meta.coverSize = 0
    } else {
      if (files.length !== 1) fail('每次发布一个视频')
      meta.filename = names[0]
      meta.coverSize = 0
      if (d.cover) {
        const f = localMedia(desk, a, d.cover)
        files.push(f)
        meta.coverSize = f.size
      }
    }
    input = Readable.from(
      (async function* () {
        for (const f of files) yield* fs.createReadStream(f.file)
      })(),
    )
    input.headers = {
      'content-length': String(files.reduce((s, f) => s + f.size, 0)),
    }
  }
  input.headers['x-meta'] = Buffer.from(JSON.stringify(meta)).toString('base64')
  return receive(input, desk, () => authorize(desk, a, d))
}
const string = { type: 'string' },
  strings = { type: 'array', items: string },
  confirm = { type: 'boolean', const: true }
const tool = (name, description, properties = {}, required = []) => ({
  name,
  description,
  inputSchema: {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  },
})
function tools(a) {
  const result = [tool('desk_status', '查询授权账号、服务时区和任务状态')]
  if (a.scope.some((k) => ['fill', 'now', 'timer'].includes(k))) {
    result.push(tool('desk_files', '列出专用素材目录中的文件名'))
    result.push(
      tool(
        'desk_publish',
        '向已授权账号上传素材。fill 会真实上传并预填。timer 和 now 会对外提交，必须先取得用户授权。',
        {
          ids: strings,
          format: { enum: ['video', 'photos'] },
          files: strings,
          cover: string,
          mode: { enum: a.scope.filter((x) => x !== 'manage') },
          title: string,
          desc: string,
          tags: strings,
          requestKey: string,
          when: { type: 'string', description: '带时区的 ISO 8601 时间' },
          repeat: {
            type: 'object',
            properties: {
              kind: { enum: ['daily', 'weekly', 'workdays', 'interval'] },
              count: { type: 'integer' },
              days: { type: 'array', items: { type: 'integer' } },
              step: { type: 'integer' },
            },
          },
          short: string,
          kind: string,
          statement: string,
          category: string,
          subcategory: string,
          ai: { type: 'boolean' },
          confirm,
        },
        ['ids', 'title', 'format', 'files', 'mode', 'requestKey', 'confirm'],
      ),
    )
  }
  if (a.scope.includes('manage'))
    result.push(
      tool(
        'desk_batch',
        '批量修改已授权的待执行预约。move 的 when 是 Unix 毫秒，spacing 为分钟；取消无法撤销。',
        {
          ids: strings,
          op: { enum: ['pause', 'resume', 'cancel', 'move'] },
          when: { type: 'integer' },
          spacing: { type: 'integer' },
          confirm,
        },
        ['ids', 'op', 'confirm'],
      ),
    )
  return result
}
async function rpc(desk, a, d, receive, reply) {
  if (d.jsonrpc !== '2.0' || typeof d.method !== 'string')
    return reply(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request' },
      },
      400,
    )
  if (!Object.hasOwn(d, 'id')) return reply({}, 202)
  const ok = (result) => reply({ jsonrpc: '2.0', id: d.id, result })
  if (d.method === 'initialize')
    return ok({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: {
        name: 'open-publish-desk',
        version: require('../package.json').version,
      },
    })
  if (d.method === 'ping') return ok({})
  if (d.method === 'tools/list') return ok({ tools: tools(a) })
  if (d.method !== 'tools/call')
    return reply({
      jsonrpc: '2.0',
      id: d.id,
      error: { code: -32601, message: 'Method not found' },
    })
  try {
    const { name, arguments: args = {} } = d.params || {}
    if (!tools(a).some((t) => t.name === name)) fail('工具未授权')
    const data =
      name === 'desk_status'
        ? snapshot(desk, a)
        : name === 'desk_files'
          ? listFiles(desk, a)
          : name === 'desk_batch'
            ? manage(desk, a, args)
            : await create(desk, a, args, receive)
    return ok({ content: [{ type: 'text', text: JSON.stringify(data) }] })
  } catch (e) {
    return ok({
      isError: true,
      content: [
        { type: 'text', text: e.public || '工具执行失败，请核对参数或素材' },
      ],
    })
  }
}
async function route(req, desk, reply, receive) {
  if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)
    return reply({ error: 'Origin not allowed' }, 403)
  const auth = req.headers.authorization || ''
  const key = auth.startsWith('Bearer ') ? digest(auth.slice(7)) : null
  const a = desk.agents.find((x) => x.digest === key)
  if (!a) return reply({ error: 'Unauthorized' }, 401)
  if (req.url === '/api/v1/state' && req.method === 'GET')
    return reply(snapshot(desk, a))
  if (req.method !== 'POST') return reply({}, 405)
  if (req.url === '/api/v1/posts' && req.headers['x-meta']) {
    const meta = JSON.parse(
      Buffer.from(req.headers['x-meta'], 'base64').toString('utf8'),
    )
    return reply(await create(desk, a, meta, receive, req))
  }
  let data = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    data += chunk
    if (data.length > 65536) return reply({}, 413)
  }
  if (!desk.agents.includes(a)) return reply({}, 401)
  const d = JSON.parse(data || '{}')
  if (req.url === '/mcp') return rpc(desk, a, d, receive, reply)
  if (req.url === '/api/v1/posts')
    return reply(await create(desk, a, d, receive))
  if (req.url === '/api/v1/batch') return reply(manage(desk, a, d))
  return reply({}, 404)
}
module.exports = { issue, revoke, route }
