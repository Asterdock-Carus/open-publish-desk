const { fail } = require('./platforms.cjs')
const { occurrences } = require('../public/calendar.js')
const { randomUUID } = require('node:crypto')
const pending = (p) => ['queued', 'paused'].includes(p.state)
function expand(data, input, asset, now) {
  if (input.repeat && data.mode !== 'timer') fail('只有定时任务可重复')
  const times =
    data.mode === 'timer'
      ? occurrences(data.when, input.repeat, now)
      : [data.when]
  const series = times.length > 1 ? randomUUID() : null
  return times.map((when, i) => ({
    ...data,
    ...asset,
    parts: structuredClone(data.parts),
    id: randomUUID(),
    created: now,
    when,
    series,
    index: i + 1,
    count: times.length,
  }))
}
function batch(desk, { op, ids, when, spacing }, now = Date.now()) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 200 ||
    new Set(ids).size !== ids.length
  )
    fail('请选择 1–200 个不同的预约')
  if (!['pause', 'resume', 'cancel', 'move'].includes(op)) fail('未知批量操作')
  const selected = ids.map((id) => desk.jobs.find((j) => j.id === id))
  if (
    selected.some(
      (j) => !j || j.mode !== 'timer' || !Object.values(j.parts).every(pending),
    )
  )
    fail('所选预约中有任务已开始或状态改变，请刷新')
  selected.sort((a, b) => a.when - b.when || a.created - b.created)
  if (
    op === 'move' &&
    spacing != null &&
    (!Number.isInteger(spacing) || spacing < 1 || spacing > 10080)
  )
    fail('间隔须为 1–10080 分钟')
  const changes = selected.map((job, i) => {
    const parts = Object.values(job.parts)
    if (op === 'pause' && parts.some((p) => p.state !== 'queued'))
      fail('只能暂停等待中的预约')
    if (op === 'resume' && parts.some((p) => p.state !== 'paused'))
      fail('只能恢复已暂停的预约')
    const time =
      op === 'move'
        ? when +
          (spacing == null ? job.when - selected[0].when : i * spacing * 60000)
        : job.when
    if (op === 'move' || op === 'resume') occurrences(time, null, now)
    const state =
      { pause: 'paused', resume: 'queued', cancel: 'cancelled' }[op] ||
      parts[0].state
    return { job, time, state }
  })
  const backup = changes.map(({ job }) => ({
    when: job.when,
    parts: structuredClone(job.parts),
  }))
  for (const { job, time, state } of changes) {
    job.when = time
    for (const p of Object.values(job.parts))
      Object.assign(p, {
        state,
        note: {
          paused: '排期已暂停',
          queued: '等待预上传',
          cancelled: '已取消预约',
        }[state],
        at: now,
      })
  }
  try {
    desk.save()
  } catch (e) {
    changes.forEach(({ job }, i) => Object.assign(job, backup[i]))
    throw e
  }
  return { updated: changes.length }
}
function files(job) {
  return [job.file, job.cover, ...(job.images || [])].filter(Boolean)
}
module.exports = { batch, expand, files }
