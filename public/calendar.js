// Shared by the local browser and Node. Calendar days use the machine's time zone.
function occurrences(when, rule, now = Date.now()) {
  function reject(message) {
    throw Object.assign(Error(message), { public: message })
  }
  if (!Number.isSafeInteger(when) || when <= now || when > now + 366 * 86400000)
    reject('请选择未来一年内的首次发布时间')
  if (!rule) return [when]
  const { kind, count, days } = rule
  if (!Number.isInteger(count) || count < 2 || count > 60)
    reject('重复次数为 2–60 次，含首次')
  if (!['daily', 'workdays', 'weekly', 'interval'].includes(kind))
    reject('未知的定时规则')
  const step = kind === 'interval' ? rule.step : 1
  if (!Number.isInteger(step) || step < 1 || step > 90)
    reject('间隔天数须为 1–90 天')
  if (
    kind === 'weekly' &&
    (!Array.isArray(days) ||
      !days.length ||
      days.some((x) => !Number.isInteger(x) || x < 0 || x > 6))
  )
    reject('请勾选每周执行日')
  const first = new Date(when),
    times = []
  for (let i = 0; i <= 366 && times.length < count; i += step) {
    const date = new Date(first)
    date.setDate(first.getDate() + i)
    if (date.getTime() > now + 366 * 86400000) break
    if (kind === 'workdays' && [0, 6].includes(date.getDay())) continue
    if (kind === 'weekly' && !days.includes(date.getDay())) continue
    if (date.getHours() !== first.getHours())
      reject('存在夏令时跳过的时刻，请另选时间')
    times.push(date.getTime())
  }
  if (times.length !== count) reject('所有预约需在未来一年内，请减少次数')
  return times
}
if (typeof module !== 'undefined') module.exports = { occurrences }
