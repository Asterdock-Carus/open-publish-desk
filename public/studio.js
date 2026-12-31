'use strict'
let isAlbum = false,
  pictures = [],
  queueIds = new Set(),
  lastGrants = ''
for (const b of document.querySelectorAll('[data-format]'))
  b.onclick = () => {
    isAlbum = b.dataset.format === 'photos'
    for (const el of document.querySelectorAll('[data-format]'))
      el.classList.toggle('on', b === el)
    $('photoArea').hidden = !isAlbum
    $('videoArea').hidden = isAlbum
    if (isAlbum) $('preview').pause()
    sync()
  }
function renderPhotos() {
  const gallery = $('gallery')
  for (const img of gallery.querySelectorAll('img'))
    URL.revokeObjectURL(img.src)
  gallery.replaceChildren()
  pictures.forEach((file, i) => {
    const tile = node(gallery, 'div', '')
    const img = node(tile, 'img', '')
    img.src = URL.createObjectURL(file)
    img.alt = file.name
    const row = node(tile, 'div', '', 'row')
    node(row, 'small', i ? String(i + 1) : '首图')
    function move(to) {
      pictures.splice(i, 1)
      pictures.splice(to, 0, file)
      renderPhotos()
    }
    const left = button(row, '←', () => move(i - 1))
    left.title = '前移'
    left.disabled = i === 0
    const right = button(row, '→', () => move(i + 1))
    right.title = '后移'
    right.disabled = i === pictures.length - 1
    button(
      row,
      '×',
      () => {
        pictures.splice(i, 1)
        renderPhotos()
      },
      'danger',
    ).title = '移除'
  })
}
function addPhotos(list) {
  const files = Array.from(list)
  if (
    files.some(
      (f) => !/\.(jpe?g|png|webp)$/i.test(f.name) || f.size > 10 * 1024 ** 2,
    ) ||
    files.length + pictures.length > 9
  )
    return toast('最多 9 张 JPG、PNG 或 WebP，每张不超过 10 MB')
  pictures.push(...files)
  renderPhotos()
}
$('photos').onchange = (e) => {
  addPhotos(e.target.files)
  e.target.value = ''
}
$('photoDrop').ondragover = (e) => e.preventDefault()
$('photoDrop').ondrop = (e) => {
  e.preventDefault()
  addPhotos(e.dataTransfer.files)
}
$('photoDrop').onkeydown = (e) => {
  if (['Enter', ' '].includes(e.key)) {
    e.preventDefault()
    $('photos').click()
  }
}
function choice(id, label, value) {
  const l = node($(id), 'label', '', 'check')
  const c = node(l, 'input', '')
  c.type = 'checkbox'
  c.value = value
  node(l, 'span', label)
}
const values = (id) =>
  Array.from($(id).querySelectorAll(':checked'), (e) => e.value)
Array.from('一二三四五六日').forEach((label, i) =>
  choice('weekdays', '周' + label, (i + 1) % 7),
)
function ruleValue() {
  const kind = $('rule').value
  if (!kind) return null
  const rule = { kind, count: Number($('times').value) }
  if (kind === 'interval') rule.step = Number($('step').value)
  if (kind === 'weekly') rule.days = values('weekdays').map(Number)
  return rule
}
function previewDates() {
  $('schedule').hidden = $('schedule').disabled = mode !== 'timer'
  if (mode !== 'timer') return
  const rule = ruleValue()
  $('weekdays').hidden = rule?.kind !== 'weekly'
  $('stepRow').hidden = $('step').disabled = rule?.kind !== 'interval'
  $('timesRow').hidden = $('times').disabled = $('dates').hidden = !rule
  $('dateList').replaceChildren()
  if (!rule) return
  try {
    const times = occurrences(Date.parse($('when').value), rule)
    $('dateSummary').textContent =
      '同一内容共 ' + times.length + ' 次 · 展开时间表'
    for (const time of times)
      node(
        $('dateList'),
        'div',
        display(time) + ' 周' + '日一二三四五六'[new Date(time).getDay()],
      )
  } catch (e) {
    $('dateSummary').textContent = e.message
  }
}
function eligible(j) {
  return (
    j.mode === 'timer' &&
    Object.values(j.parts).every((p) => ['queued', 'paused'].includes(p.state))
  )
}
function filtered() {
  const q = $('query').value.trim().toLowerCase(),
    f = $('filter').value
  const list = jobs.filter((j) => {
    const parts = Object.values(j.parts)
    return (
      [j.title, j.source, ...parts.map((p) => p.name)]
        .join(' ')
        .toLowerCase()
        .includes(q) &&
      (!f ||
        (f === 'attention'
          ? parts.some((p) => ['unknown', 'manual', 'missed'].includes(p.state))
          : eligible(j) && parts.every((p) => p.state === f)))
    )
  })
  return f ? list.sort((a, b) => a.when - b.when) : list
}
function clearFilters() {
  $('query').value = $('filter').value = ''
  queueIds.clear()
  lastJobs = ''
}
function updateSelection(list) {
  const options = list.filter(eligible)
  queueIds = new Set(options.filter((j) => queueIds.has(j.id)).map((j) => j.id))
  const chosen = options.filter((j) => queueIds.has(j.id))
  $('pickedCount').textContent =
    '已选 ' + queueIds.size + ' / ' + options.length
  $('pickAll').disabled = !options.length
  $('pickAll').textContent =
    queueIds.size && queueIds.size === options.length
      ? '取消全选'
      : '全选可管理项'
  for (const b of document.querySelectorAll('[data-op]')) {
    const required = { pause: 'queued', resume: 'paused' }[b.dataset.op]
    b.disabled =
      !chosen.length ||
      chosen.length > 200 ||
      (!!required &&
        chosen.some((j) =>
          Object.values(j.parts).some((p) => p.state !== required),
        ))
  }
}
function jobHeading(top, j) {
  const label = node(top, 'div', '', 'jobTitle')
  if (eligible(j)) {
    const c = node(label, 'input', '')
    c.type = 'checkbox'
    c.checked = queueIds.has(j.id)
    c.setAttribute('aria-label', '选择预约 ' + j.title)
    c.onchange = () => {
      if (c.checked) queueIds.add(j.id)
      else queueIds.delete(j.id)
      updateSelection(filtered())
    }
  }
  node(label, 'h3', j.title)
}
function selectSeries(j) {
  clearFilters()
  queueIds = new Set(
    jobs.filter((x) => x.series === j.series && eligible(x)).map((x) => x.id),
  )
  renderJobs()
  toast('已选中同组 ' + queueIds.size + ' 个预约')
}
$('query').oninput = $('filter').onchange = () => {
  queueIds.clear()
  renderJobs()
}
$('pickAll').onclick = () => {
  const options = filtered().filter(eligible)
  if (options.length > 200)
    return toast('每次最多管理 200 个预约，请筛选后再选')
  queueIds =
    queueIds.size === options.length
      ? new Set()
      : new Set(options.map((j) => j.id))
  renderJobs()
}
for (const b of document.querySelectorAll('[data-op]'))
  b.onclick = async () => {
    const ids = [...queueIds],
      op = b.dataset.op
    const group = jobs
      .filter((j) => queueIds.has(j.id))
      .sort((a, b) => a.when - b.when)
    const prompt = {
      pause: '暂停后将停止预上传和提交，直至手动恢复。',
      resume: '恢复后将按预约时间自动发布。',
      cancel: '取消后无法恢复。',
      move: '选择最早一项的新时间。默认其余预约同步平移，暂停状态保留。',
    }[op]
    if (
      !(await confirmAction(
        b.textContent + ' · ' + ids.length + ' 项',
        prompt +
          '\n\n' +
          group.map((j) => display(j.when) + '　' + j.title).join('\n'),
        op === 'move' ? '确认改期' : '确认',
        op === 'move'
          ? Math.max(Date.now() + 3600000, group[0].when)
          : undefined,
      ))
    )
      return
    const data = { op, ids }
    if (op === 'move') {
      data.when = Date.parse($('reschedule').value)
      if ($('gap').value) data.spacing = Number($('gap').value)
    }
    try {
      const result = await api('batch', data)
      queueIds.clear()
      lastJobs = ''
      await refresh()
      toast('已更新 ' + result.updated + ' 个预约')
    } catch (e) {
      toast(e.message)
      await refresh()
    }
  }
const rights = {
  fill: '上传预填',
  timer: '定时发布',
  now: '立即发布',
  manage: '管理预约',
}
for (const [k, v] of Object.entries(rights)) choice('scopes', v, k)
$('endpoints').textContent =
  'MCP   ' + location.origin + '/mcp\nREST  ' + location.origin + '/api/v1'
function renderAgents(agents) {
  const key = JSON.stringify([
    agents,
    accounts.map(({ id, name, enabled }) => [id, name, enabled]),
  ])
  if (lastGrants === key) return
  const keep = values('granted')
  $('granted').replaceChildren()
  for (const a of accounts.filter((a) => a.enabled))
    choice('granted', a.name, a.id)
  for (const c of $('granted').querySelectorAll('input'))
    c.checked = keep.includes(c.value)
  $('tokens').replaceChildren()
  for (const a of agents) {
    const item = node($('tokens'), 'article', '', 'card'),
      row = node(item, 'div', '', 'row')
    node(row, 'h3', a.name)
    button(
      row,
      '撤销授权',
      async () => {
        if (
          !(await confirmAction(
            '撤销 ' + a.name,
            '密钥将立即失效。已创建的预约仍会执行，可在预约与记录中单独取消。',
            '撤销',
          ))
        )
          return
        await api('agent-revoke', { id: a.id })
        await refresh()
      },
      'danger',
    )
    node(
      item,
      'p',
      a.accounts
        .map((id) => accounts.find((x) => x.id === id)?.name || '已删除账号')
        .join('、') +
        ' · ' +
        (a.scope.map((k) => rights[k]).join('、') || '只读'),
    )
    node(item, 'code', a.inbox)
  }
  lastGrants = key
}
$('grant').onsubmit = async (e) => {
  e.preventDefault()
  const data = {
    name: $('agentName').value,
    accounts: values('granted'),
    scope: values('scopes'),
  }
  if (!data.accounts.length) return toast('请勾选至少一个账号')
  if (
    data.scope.length &&
    !(await confirmAction(
      '授权给 ' + data.name,
      data.accounts
        .map((id) => accounts.find((a) => a.id === id).name)
        .join('、') +
        '\n' +
        data.scope.map((k) => rights[k]).join('、') +
        '\n授权后，Agent 可直接执行上述操作。',
      '确认授权',
    ))
  )
    return
  try {
    const result = await api('agent-create', data)
    $('grant').reset()
    $('keyValue').textContent = result.key
    $('inbox').textContent = result.inbox
    $('copyKey').textContent = '复制密钥'
    $('secret').showModal()
    await refresh()
  } catch (e) {
    toast(e.message)
  }
}
$('copyKey').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('keyValue').textContent)
    $('copyKey').textContent = '已复制'
  } catch {
    $('copyKey').textContent = '请手动复制'
  }
}
$('doneKey').onclick = () => $('secret').close()
$('secret').onclose = () => {
  $('keyValue').textContent = ''
}
sync()
refresh()
setInterval(refresh, 3000)
