const http = require('node:http'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { saveAlbum } = require('./album.cjs')
const agents = require('./agents.cjs')
const { Desk, validate } = require('./desk.cjs')
const { fail } = require('./platforms.cjs')
const { probe, suggest } = require('./custom.cjs')
const base =
  process.env.OPD_DATA ||
  path.join(
    process.env.LOCALAPPDATA ||
      process.env.XDG_DATA_HOME ||
      path.join(os.homedir(), '.local', 'share'),
    'OpenPublishDesk',
  )
const pages = {
  '/': 'index.html',
  '/calendar.js': 'calendar.js',
  '/studio.js': 'studio.js',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
  '/mark.svg': 'mark.svg',
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}
async function receive(req, desk, guard) {
  const meta = JSON.parse(
    Buffer.from(req.headers['x-meta'] || '', 'base64').toString('utf8'),
  )
  validate(meta, desk.accounts)
  if (meta.format === 'photos') return saveAlbum(req, desk, meta, guard)
  const filename = path.basename(meta.filename),
    ext = path.extname(filename).toLowerCase()
  const coverSize = meta.coverSize ?? 0
  const bytes = Number(req.headers['content-length']) - coverSize
  if (
    !Number.isSafeInteger(coverSize) ||
    coverSize < 0 ||
    coverSize > 5 * 1024 ** 2
  )
    fail('封面上限 5 MB')
  if (
    !['.mp4', '.mov', '.m4v'].includes(ext) ||
    !Number.isSafeInteger(bytes) ||
    bytes < 16 ||
    bytes > 8 * 1024 ** 3
  )
    fail('仅支持 8 GB 内的 MP4、MOV、M4V')
  const id = crypto.randomUUID(),
    file = id + ext
  const dest = path.join(desk.root, file)
  const hash = crypto.createHash('sha256'),
    image = []
  let remain = bytes,
    header = Buffer.alloc(0),
    cover
  const reader = new Transform({
    transform(chunk, encoding, cb) {
      if (chunk.length > remain) {
        image.push(chunk.subarray(remain))
        chunk = chunk.subarray(0, remain)
      }
      remain -= chunk.length
      if (header.length < 12)
        header = Buffer.concat([header, chunk.subarray(0, 12)])
      hash.update(chunk)
      cb(null, chunk)
    },
  })
  try {
    await pipeline(
      req,
      reader,
      fs.createWriteStream(dest, { flags: 'wx', mode: 0o600 }),
    )
    if (
      remain !== 0 ||
      !['ftyp', 'moov', 'wide', 'mdat', 'free'].includes(
        header.toString('ascii', 4, 8),
      )
    )
      fail('请检查视频文件格式')
    if (coverSize) {
      const img = Buffer.concat(image)
      const format =
        img.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          ? '.png'
          : img.subarray(0, 3).toString('hex') === 'ffd8ff'
            ? '.jpg'
            : null
      if (!format || img.length !== coverSize)
        fail('请选择有效的 JPG 或 PNG 封面')
      cover = id + format
      fs.writeFileSync(path.join(desk.root, cover), img, {
        flag: 'wx',
        mode: 0o600,
      })
    }
    const job = desk.add(meta, {
      filename,
      file,
      cover,
      bytes,
      hash: hash.digest('hex'),
      ...guard?.(),
    })
    return { id: job.id, count: job.count, series: job.series }
  } catch (e) {
    fs.rmSync(dest, { force: true })
    if (cover) fs.rmSync(path.join(desk.root, cover), { force: true })
    throw e
  }
}
function start({ port = 17843, root = base, sessions, drivers } = {}) {
  let desk
  const server = http.createServer(
    { maxHeaderSize: 32768, requestTimeout: 3600000 },
    async (req, res) => {
      const host = '127.0.0.1:' + server.address().port
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; media-src blob:; img-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'",
      )
      res.setHeader('Referrer-Policy', 'no-referrer')
      const reply = (data = {}, code = 200) => {
        res.writeHead(code, {
          'Content-Type': 'application/json; charset=utf-8',
        })
        res.end(JSON.stringify(data))
      }
      try {
        if (req.headers.host !== host) return reply({}, 403)
        if (req.url === '/mcp' || req.url.startsWith('/api/v1/'))
          return await agents.route(req, desk, reply, receive)
        if (req.method === 'GET' && Object.hasOwn(pages, req.url)) {
          const file = pages[req.url]
          const data = fs.readFileSync(
            path.join(__dirname, '..', 'public', file),
          )
          res.writeHead(200, { 'Content-Type': mime[path.extname(file)] })
          return res.end(data)
        }
        if (req.url === '/health' && req.method === 'GET')
          return reply({ app: 'OpenPublishDesk' })
        if (
          req.method !== 'POST' ||
          req.headers.origin !== 'http://' + host ||
          req.headers['x-opd'] !== '1'
        )
          return reply({}, 403)
        if (req.url === '/publish') return reply(await receive(req, desk))
        if (
          req.headers['transfer-encoding'] ||
          Number(req.headers['content-length']) > 16000
        )
          return reply({}, 413)
        req.setEncoding('utf8')
        let data = ''
        for await (const chunk of req) data += chunk
        const d = JSON.parse(data || '{}')
        switch (req.url) {
          case '/agent-create':
            return reply(agents.issue(desk, d))
          case '/agent-revoke':
            return reply(agents.revoke(desk, d.id))
          case '/batch':
            return reply(desk.batch(d))
          case '/state':
            return reply(desk.status())
          case '/save':
            return reply(desk.configure(d))
          case '/remove':
            await desk.remove(d.id)
            return reply()
          case '/login': {
            const a = desk.get(d.id)
            if (!a.enabled || desk.locks.has(a.id))
              fail('账号已停用或任务正在执行')
            await desk.sessions.login(a)
            return reply()
          }
          case '/suggest':
          case '/probe': {
            const a = desk.get(d.id)
            if (a.type !== 'custom') fail('仅可检测自定义表单')
            const page = desk.sessions.loginTabs.get(a.id)
            if (!page || page.isClosed()) fail('请先打开该账号的发布页面并登录')
            return reply(
              await (req.url === '/suggest' ? suggest : probe)(page, a),
            )
          }
          case '/action':
            await desk.action(d)
            return reply()
          default:
            return reply({}, 404)
        }
      } catch (e) {
        if (!res.headersSent)
          reply(
            { error: e.public || '操作失败，请检查浏览器、文件及本地空间' },
            400,
          )
      }
    },
  )
  server.listen(port, '127.0.0.1', () => {
    desk = new Desk(root, sessions, drivers)
    const interval = setInterval(() => desk.tick(), 750)
    server.once('close', () => clearInterval(interval))
    console.log('Open Publish Desk  http://127.0.0.1:' + server.address().port)
  })
  return server
}
if (require.main === module) {
  const port = Number(process.env.OPD_PORT || 17843)
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error('OPD_PORT must be 1024–65535')
  const open = () => {
    if (process.platform === 'win32' && process.argv.includes('--open'))
      require('node:child_process')
        .spawn('explorer.exe', ['http://127.0.0.1:' + port], {
          windowsHide: true,
        })
        .on('error', () => {})
  }
  start({ port })
    .once('listening', open)
    .on('error', async (e) => {
      if (e.code === 'EADDRINUSE') {
        try {
          const r = await fetch('http://127.0.0.1:' + port + '/health', {
            redirect: 'error',
            signal: AbortSignal.timeout(1800),
          })
          if ((await r.json()).app === 'OpenPublishDesk') {
            open()
            return
          }
        } catch {}
      }
      console.error(
        e.code === 'EADDRINUSE'
          ? 'Port in use. Check the running instance.'
          : e.message,
      )
      process.exitCode = 1
    })
}
module.exports = { start }
