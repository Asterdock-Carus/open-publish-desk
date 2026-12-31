const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const { Desk, validate } = require('../src/desk.cjs')
const { account } = require('../src/platforms.cjs')
const { start } = require('../src/main.cjs')
const { trusted } = require('../src/browser.cjs')
function tmp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opd-unit-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}
const config = {
  name: 'Studio',
  type: 'custom',
  edit: 'https://studio.example.com/post',
  fields: { file: '#video', title: '#title' },
}
function fixture(t) {
  const root = tmp(t),
    sent = []
  const sessions = {
    context: async () => ({
      newPage: async () => ({ once() {}, isClosed: () => false }),
    }),
    state: () => '',
    close: async () => {},
  }
  const builtIn = {
    prepare: async () => async () => true,
    send: async (p, k, b, mark) => {
      if (mark()) sent.push({ k, time: Date.now() })
    },
  }
  const d = new Desk(root, sessions, { builtIn })
  const targets = d.accounts.filter((a) => ['xhs', 'dy'].includes(a.type))
  const ids = targets.map((x) => x.id)
  const form = {
    ids,
    mode: 'now',
    title: '测试',
    desc: '',
    tags: [],
    consent: true,
    revisions: Object.fromEntries(targets.map((a) => [a.id, 1])),
  }
  const asset = { file: 'media.mp4', hash: 'abc', bytes: 4 }
  fs.writeFileSync(path.join(root, asset.file), 'test')
  return { d, form, asset, ids, sent, root }
}
test('isolated account identities and strict destinations', () => {
  const a = account(config)
  assert.notEqual(a.id, account(config).id)
  assert.equal(trusted(a, { url: () => config.edit }), true)
  assert.equal(
    trusted(a, { url: () => config.edit.replace('com/', 'com.evil.test/') }),
    false,
  )
  for (const edit of [
    'http://localhost:3000',
    'file:///video',
    'https://a:b@example.com/',
    'https://127.0.0.1/',
    'javascript:alert(1)',
  ])
    assert.throws(() => account({ ...config, edit }))
  assert.throws(() =>
    account({ ...config, edit: 'https://new.example.com' }, a),
  )
  assert.throws(() =>
    account({ ...config, fields: { ...config.fields, submit: 'button' } }),
  )
})
test('configuration changes invalidate old confirmations', (t) => {
  const { d, form, asset, ids } = fixture(t)
  d.configure({ ...d.get(ids[0]), name: 'Changed' })
  assert.throws(() => d.add(form, asset), /设置已变化/)
  assert.throws(() => d.configure({ ...config, name: 'Changed' }))
})
test('no automatic submission without consent and an explicit success marker', (t) => {
  const { d, form } = fixture(t)
  assert.throws(() => validate({ ...form, consent: false }, d.accounts))
  const a = d.configure(config)
  const data = { ...form, ids: [a.id], revisions: { [a.id]: a.rev } }
  assert.throws(() => validate(data, d.accounts), /仅支持预填/)
  assert.equal(
    validate({ ...data, mode: 'fill', consent: false }, d.accounts).mode,
    'fill',
  )
})
test('timed publish, duplicate check, cancellation, no early clicks', async (t) => {
  const { d, form, ids, asset, sent } = fixture(t)
  const job = d.add({ ...form, mode: 'timer', when: Date.now() + 5000 }, asset)
  assert.throws(() => d.add(form, asset), /相同视频/)
  assert.throws(() => d.configure(d.get(ids[0])), /待执行/)
  d.action({ job: job.id, op: 'move', when: Date.now() + 450 })
  d.tick()
  await sleep(60)
  assert.equal(sent.length, 0)
  d.action({ job: job.id, id: ids[0], op: 'cancel' })
  await sleep(600)
  d.tick()
  assert.equal(sent.length, 1)
  assert(sent[0].time >= job.when)
  assert.equal(job.parts[ids[0]].state, 'cancelled')
})
test('pre-fill never submits, stale jobs are skipped, interrupted clicks are not replayed', async (t) => {
  const { d, form, ids, asset, sent, root } = fixture(t)
  const j = d.add({ ...form, mode: 'fill' }, asset)
  d.tick()
  await sleep(40)
  assert.equal(sent.length, 0)
  assert.equal(j.parts[ids[1]].state, 'filled')
  const timed = d.add(
    { ...form, mode: 'timer', when: Date.now() + 30000 },
    asset,
  )
  d.tick(Date.now() + 400000)
  assert.equal(timed.parts[ids[0]].state, 'missed')
  d.change(timed.parts[ids[1]], 'sending', '')
  const recovered = new Desk(root)
  assert.equal(recovered.jobs[0].parts[ids[1]].state, 'unknown')
  assert.throws(() => recovered.action({ job: timed.id, op: 'delete' }))
})
test('local service rejects cross-origin changes and does not serve data files', async (t) => {
  const server = start({ port: 0, root: tmp(t) })
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  for (const origin of ['https://example.com', 'null'])
    assert.equal(
      (
        await fetch(url + '/state', {
          method: 'POST',
          headers: { Origin: origin, 'X-OPD': '1' },
        })
      ).status,
      403,
    )
  assert.notEqual((await fetch(url + '/desk.json')).status, 200)
  const headers = { Origin: url, 'X-OPD': '1' }
  const data = await (
    await fetch(url + '/state', { method: 'POST', headers })
  ).json()
  assert.equal(data.accounts.length, 5)
  assert.equal(data.jobs.length, 0)
})
