const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { once } = require('node:events')
const { Desk } = require('../src/desk.cjs')
const { start } = require('../src/main.cjs')
const { occurrences } = require('../public/calendar.js')
const rootFor = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opd-plan-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const hour = 3600000,
  day = 24 * hour
const photo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

test('calendar filters weekdays, bounds occurrences and preserves local wall time', () => {
  const fri = +new Date(2030, 0, 4, 14, 30)
  const dates = (rule) =>
    occurrences(fri, rule, fri - hour).map((n) => new Date(n).getDate())
  assert.deepEqual(dates({ kind: 'workdays', count: 3 }), [4, 7, 8])
  assert.deepEqual(
    dates({ kind: 'weekly', count: 3, days: [0, 3] }),
    [6, 9, 13],
  )
  assert.deepEqual(dates({ kind: 'interval', count: 3, step: 4 }), [4, 8, 12])
  for (const rule of [
    { kind: 'daily', count: 61 },
    { kind: 'weekly', days: [], count: 3 },
    { kind: 'interval', count: 60, step: 9 },
  ])
    assert.throws(() => dates(rule))
})
test('batch edits are atomic, paused series survive restart, shared media retained to last deletion', (t) => {
  const root = rootFor(t)
  let desk = new Desk(root)
  const a = desk.accounts[0],
    now = Date.now()
  fs.writeFileSync(path.join(root, 'one.png'), photo)
  desk.add(
    {
      format: 'photos',
      ids: [a.id],
      revisions: { [a.id]: a.rev },
      mode: 'timer',
      title: 'one',
      desc: '',
      tags: [],
      consent: true,
      sizes: [photo.length],
      when: now + hour,
      repeat: { kind: 'daily', count: 3 },
    },
    { hash: 'one', images: ['one.png'] },
    now,
  )
  const ids = desk.jobs.map((j) => j.id)
  assert.equal(new Set(desk.jobs.map((j) => j.series)).size, 1)
  desk.batch({ op: 'pause', ids: ids.slice(1) }, now)
  assert.throws(() => desk.batch({ op: 'pause', ids }, now))
  assert.equal(desk.jobs[0].parts[a.id].state, 'queued')
  desk.batch({ op: 'pause', ids: [ids[0]] }, now)
  desk = new Desk(root)
  desk.tick(now + day * 4)
  assert.ok(desk.jobs.every((j) => j.parts[a.id].state === 'paused'))
  assert.throws(() => desk.batch({ op: 'resume', ids }, now + 2 * hour))
  assert.throws(() =>
    desk.batch({ op: 'move', ids, when: now + 365 * day }, now),
  )
  assert.equal(desk.jobs[0].when, now + hour)
  desk.batch({ op: 'move', ids, when: now + 2 * hour, spacing: 30 }, now)
  assert.deepEqual(
    desk.jobs.map((j) => j.when),
    [now + 2 * hour, now + 2.5 * hour, now + 3 * hour],
  )
  desk.batch({ op: 'resume', ids }, now)
  desk.batch({ op: 'cancel', ids }, now)
  for (const job of ids) {
    assert.ok(fs.existsSync(path.join(root, 'one.png')))
    desk.action({ op: 'delete', job })
  }
  assert.ok(!fs.existsSync(path.join(root, 'one.png')))
})
test('REST + MCP scope, per-agent inbox, idempotency, batch and revocation', async (t) => {
  const root = rootFor(t),
    server = start({ root, port: 0 })
  await once(server, 'listening')
  t.after(() => server.close())
  const host = 'http://127.0.0.1:' + server.address().port
  const ui = async (url, d = {}) =>
    (
      await fetch(host + '/' + url, {
        method: 'POST',
        headers: { Origin: host, 'X-OPD': '1' },
        body: JSON.stringify(d),
      })
    ).json()
  const [a, b, c] = (await ui('state')).accounts.map((x) => x.id)
  const agent = await ui('agent-create', {
    name: 'planner',
    accounts: [a, b],
    scope: ['timer', 'manage'],
  })
  const viewer = await ui('agent-create', {
    name: 'viewer',
    accounts: [a],
    scope: [],
  })
  assert.ok(agent.key)
  assert.equal(
    fs.readFileSync(path.join(root, 'desk.json'), 'utf8').includes(agent.key),
    false,
  )
  assert.equal('digest' in (await ui('state')).agents[0], false)
  fs.writeFileSync(path.join(agent.inbox, 'photo.png'), photo)
  const send = async (url, d, key = agent.key, headers = {}) => {
    const r = await fetch(host + url, {
      method: d ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        ...headers,
      },
      body: Buffer.isBuffer(d) ? d : JSON.stringify(d),
    })
    return { status: r.status, body: await r.json() }
  }
  const rpc = async (method, params, key) =>
    (await send('/mcp', { jsonrpc: '2.0', id: 1, method, params }, key)).body
      .result
  const call = async (name, args, key) =>
    rpc('tools/call', { name, arguments: args }, key)
  assert.equal((await rpc('initialize')).protocolVersion, '2025-06-18')
  assert.deepEqual(
    (await rpc('tools/list', {}, viewer.key)).tools.map((x) => x.name),
    ['desk_status'],
  )
  assert.equal((await call('desk_publish', {}, viewer.key)).isError, true)
  assert.deepEqual(JSON.parse((await call('desk_files')).content[0].text), [
    'photo.png',
  ])
  const post = {
    ids: [a, b],
    title: 'Test',
    mode: 'timer',
    when: new Date(Date.now() + day).toISOString(),
    format: 'photos',
    files: ['photo.png'],
    confirm: true,
    requestKey: 'r1',
    repeat: { kind: 'daily', count: 2 },
  }
  for (const delta of [
    { ids: [c] },
    { confirm: false },
    { mode: 'now' },
    { files: ['../photo.png'] },
    { files: ['photo.png'], repeat: { kind: 'daily', count: 999 } },
  ]) {
    assert.equal(
      (await send('/api/v1/posts', { ...post, ...delta })).status,
      400,
    )
  }
  assert.equal(fs.readdirSync(root).filter((x) => x.endsWith('.png')).length, 0)
  const saved = await call('desk_publish', post)
  assert.equal(JSON.parse(saved.content[0].text).count, 2)
  assert.equal((await send('/api/v1/posts', post)).status, 400)
  const s = (await send('/api/v1/state')).body
  assert.deepEqual(
    s.accounts.map((x) => x.id),
    [a, b],
  )
  assert.equal(s.jobs.length, 2)
  assert.equal(s.jobs[0].source, 'planner')
  assert.equal(
    (await send('/api/v1/state', undefined, viewer.key)).body.jobs.length,
    0,
  )
  const batch = { ids: s.jobs.map((j) => j.id), op: 'pause', confirm: true }
  assert.equal((await send('/api/v1/batch', batch, viewer.key)).status, 400)
  assert.equal((await send('/api/v1/batch', batch)).body.updated, 2)
  assert.equal(
    JSON.parse(
      (await call('desk_batch', { ...batch, op: 'cancel' })).content[0].text,
    ).updated,
    2,
  )
  const upload = {
    ...post,
    requestKey: 'r2',
    sizes: [photo.length, photo.length],
  }
  const headers = {
    'X-Meta': Buffer.from(JSON.stringify(upload)).toString('base64'),
  }
  assert.equal(
    (
      await send(
        '/api/v1/posts',
        Buffer.alloc(photo.length * 2),
        agent.key,
        headers,
      )
    ).status,
    400,
  )
  assert.equal(
    (
      await send(
        '/api/v1/posts',
        Buffer.concat([photo, photo]),
        agent.key,
        headers,
      )
    ).status,
    200,
  )
  assert.equal((await ui('agent-revoke', { id: agent.id })).revoked, true)
  assert.equal((await send('/api/v1/state')).status, 401)
  assert.equal((await send('/mcp', {})).status, 401)
})
