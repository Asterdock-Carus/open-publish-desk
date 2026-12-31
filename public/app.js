'use strict'
const $ = (id) => document.getElementById(id)
const labels = {
  xhs: '小红书',
  wx: '微信视频号',
  bili: '哔哩哔哩',
  dy: '抖音',
  wb: '微博',
  custom: '自定义平台',
}
const symbols = { xhs: '小红书', wx: '视', bili: 'B', dy: '抖', wb: '微' }
const titles = {
  agents: '按账号分配权限，管理本机 MCP 和 REST 接入。',
  compose: '视频与图文，一次编辑，同步到多个账号。',
  settings: '每个账号使用独立的浏览器配置。请在平台官方网站登录。',
  history: '时间以本机为准，公开状态请在各平台核对。',
}
const modes = { fill: '仅预填', now: '立即发布', timer: '定时发布' }
const fieldNames = {
  file: '通用上传框',
  photos: '图文上传框',
  title: '标题框',
  body: '正文框',
  cover: '封面框',
  ready: '上传完成',
  submit: '发布按钮',
  success: '提交成功',
}
let accounts = [],
  jobs = [],
  selected = new Set(),
  mode = 'fill',
  editing,
  video,
  cover,
  timer,
  lastAccounts = '',
  lastJobs = '',
  saving = false,
  manualShort = false
function node(parent, tag, text, cls) {
  const el = document.createElement(tag)
  el.textContent = text
  if (cls) el.className = cls
  parent.append(el)
  return el
}
function button(parent, text, fn, cls) {
  const b = node(parent, 'button', text, cls)
  b.type = 'button'
  b.onclick = async (e) => {
    e.stopPropagation()
    try {
      await fn()
    } catch (err) {
      toast(err.message)
    }
  }
  return b
}
function toast(text) {
  clearTimeout(timer)
  $('toast').hidden = false
  $('toast').textContent = text
  timer = setTimeout(() => ($('toast').hidden = true), 5200)
}
function confirmAction(name, text, ok, when) {
  $('confirmName').textContent = name
  $('message').textContent = text
  $('ok').textContent = ok
  $('reschedule').hidden = !when
  if (when) $('reschedule').value = local(when)
  $('gapRow').hidden = ok !== '确认改期'
  $('gap').value = ''
  $('confirm').returnValue = ''
  $('confirm').showModal()
  $('back').focus()
  return new Promise((resolve) => {
    $('confirm').onclose = () => resolve($('confirm').returnValue === 'yes')
  })
}
$('ok').onclick = () => $('confirm').close('yes')
$('back').onclick = () => $('confirm').close()
function local(t) {
  const d = new Date(t)
  return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
function display(t) {
  return local(t).replace('T', ' ')
}
$('when').value = local(Date.now() + 3600000)
async function api(route, data = {}, file) {
  const headers = { 'X-OPD': '1' }
  if (file)
    headers['X-Meta'] = btoa(
      Array.from(new TextEncoder().encode(JSON.stringify(data)), (b) =>
        String.fromCharCode(b),
      ).join(''),
    )
  const r = await fetch('/' + route, {
    method: 'POST',
    headers,
    body: file || JSON.stringify(data),
  })
  const value = await r.json()
  if (!r.ok) throw Error(value.error || '请求失败，请重试')
  return value
}
function view(id) {
  for (const b of document.querySelectorAll('[data-view]')) {
    const on = b.dataset.view === id
    b.classList.toggle('on', on)
    $(b.dataset.view).hidden = !on
    if (on) $('heading').textContent = b.textContent.replace(/\s*\d+$/, '')
  }
  $('sub').textContent = titles[id]
  window.scrollTo(0, 0)
}
for (const b of document.querySelectorAll('[data-view]'))
  b.onclick = () => view(b.dataset.view)
view('compose')
function customFields() {
  const custom = $('type').value === 'custom'
  $('custom').hidden = $('custom').disabled = !custom
}
$('type').onchange = customFields
function edit(a) {
  editing = a
  $('config').reset()
  $('configErr').textContent = ''
  $('editHeading').textContent = a ? '编辑账号' : '添加平台或账号'
  $('type').disabled = !!a
  $('type').value = a?.type || 'custom'
  $('enabled').checked = a?.enabled ?? true
  $('name').value = a?.name || ''
  $('edit').value = a?.edit || ''
  for (const k of Object.keys(fieldNames))
    $('f-' + k).value =
      a?.fields?.[k] || (k === 'file' ? 'input[type=file]' : '')
  $('auto').open = !!a?.fields?.submit
  customFields()
  $('editor').showModal()
}
$('add').onclick = $('plus').onclick = () => edit()
$('dismiss').onclick = () => $('editor').close()
$('config').onsubmit = async (e) => {
  e.preventDefault()
  const fields = Object.fromEntries(
    Object.keys(fieldNames).map((k) => [k, $('f-' + k).value]),
  )
  try {
    const result = await api('save', {
      id: editing?.id,
      rev: editing?.rev,
      type: $('type').value,
      name: $('name').value,
      enabled: $('enabled').checked,
      edit: $('edit').value,
      fields,
    })
    if (result.enabled && !editing) selected.add(result.id)
    $('editor').close()
    await refresh()
    toast('已保存，请打开后台完成登录')
  } catch (err) {
    $('configErr').textContent = err.message
  }
}
function picked() {
  return accounts.filter((a) => selected.has(a.id) && a.enabled)
}
function sync() {
  const types = picked().map((a) => a.type)
  $('count').textContent = '已选 ' + types.length
  $('all').textContent =
    types.length && types.length === accounts.filter((a) => a.enabled).length
      ? '取消全选'
      : '全选'
  $('weibo').hidden = $('weibo').disabled = isAlbum || !types.includes('wb')
  $('aiRow').hidden = !types.includes('xhs')
  $('shortRow').hidden = isAlbum || !types.includes('wx')
  $('short').required = !isAlbum && types.includes('wx')
  if (!manualShort)
    $('short').value = Array.from(
      $('title').value.replace(/[^\p{L}\p{N}]/gu, ''),
    )
      .slice(0, 16)
      .join('')
  const limit = types.includes('xhs')
    ? 20
    : types.some((v) => ['dy', 'wb'].includes(v))
      ? 30
      : types.some((v) => v !== 'custom')
        ? 80
        : 120
  $('nTitle').textContent = $('title').value.length + ' / ' + limit
  $('nDesc').textContent = $('desc').value.length + ' / 800'
  $('whenRow').hidden = mode !== 'timer'
  $('when').required = mode === 'timer'
  previewDates()
  $('hint').textContent = {
    fill: '实际上传到所选平台，填写表单后停止。请在各后台检查封面、声明和可见范围。',
    now: '上传后按平台当前设置提交。未识别必填项或出现验证时，请检查对应后台。',
    timer:
      '本机提前 10 分钟开始上传，到点尝试提交。保持服务和浏览器运行、电脑唤醒并联网。超时 5 分钟停止。',
  }[mode]
  if (!saving)
    $('submit').textContent = {
      fill: '预填到创作后台',
      now: '一键发布',
      timer: '创建定时任务',
    }[mode]
}
$('short').oninput = () => (manualShort = true)
$('post').oninput = sync
for (const b of document.querySelectorAll('[data-mode]'))
  b.onclick = () => {
    document.querySelector('[data-mode].on').classList.remove('on')
    b.classList.add('on')
    mode = b.dataset.mode
    sync()
  }
$('all').onclick = () => {
  selected =
    $('all').textContent === '全选'
      ? new Set(accounts.filter((a) => a.enabled).map((a) => a.id))
      : new Set()
  renderAccounts()
}
async function login(a) {
  if (
    a.type === 'custom' &&
    !(await confirmAction(
      '打开自定义平台',
      '请确认以下网址属于你信任的平台。\n' + a.edit,
      '打开',
    ))
  )
    return
  toast('正在打开 ' + a.name)
  await api('login', { id: a.id })
  await refresh()
}
function renderAccounts() {
  $('targets').replaceChildren()
  $('accounts').replaceChildren()
  selected = new Set(picked().map((a) => a.id))
  for (const a of accounts) {
    const subtitle =
      a.type === 'custom' ? new URL(a.edit).hostname : labels[a.type]
    for (const full of [false, true]) {
      if (!full && !a.enabled) continue
      const item = node(
        $(full ? 'accounts' : 'targets'),
        'div',
        '',
        full ? 'account' : 'target',
      )
      node(
        item,
        'span',
        symbols[a.type] || Array.from(a.name)[0],
        'avatar ' + a.type,
      )
      const col = node(item, 'div', '')
      node(col, 'b', a.name)
      node(
        col,
        'small',
        (full || subtitle !== a.name ? subtitle + ' · ' : '') +
          (!a.enabled
            ? '已停用'
            : a.executing
              ? '任务执行中'
              : a.busy
                ? '已有预约 · ' + a.status
                : a.status),
      )
      if (a.enabled)
        button(item, a.status === '未打开' ? '登录' : '查看', () =>
          login(a),
        ).disabled = a.executing
      if (!full) {
        const box = node(item, 'input', '')
        box.type = 'checkbox'
        box.setAttribute('aria-label', '选择' + a.name)
        box.checked = selected.has(a.id)
        box.onchange = () => {
          if (box.checked) selected.add(a.id)
          else selected.delete(a.id)
          sync()
        }
        item.onclick = (e) => {
          if (e.target !== box) box.click()
        }
      } else {
        if (a.type === 'custom' && a.enabled) {
          button(item, '识别表单', async () => {
            const result = await api('suggest', { id: a.id })
            if (!Object.keys(result).length)
              return toast('没有找到唯一的表单控件，请在编辑页手动填写')
            edit(a)
            for (const [k, v] of Object.entries(result)) $('f-' + k).value = v
            $('configErr').textContent =
              '已识别 ' +
              Object.keys(result)
                .map((k) => fieldNames[k])
                .join('、') +
              '，核对后再保存。'
          }).disabled = a.busy
          button(item, '检测', async () => {
            const report = await api('probe', { id: a.id })
            await confirmAction(
              '选择器检测',
              Object.entries(report)
                .map(([k, n]) => fieldNames[k] + '　' + n + ' 个匹配')
                .join('\n') +
                '\n\n检测仅统计当前页面的控件，不会选择文件或点击发布。',
              '知道了',
            )
          })
        }
        button(item, '编辑', () => edit(a)).disabled = a.busy
        button(
          item,
          '删除',
          async () => {
            if (
              await confirmAction(
                '移除 ' + a.name,
                '将关闭专用窗口，并删除这个账号的本地浏览器配置及登录状态。平台内容保留。',
                '删除',
              )
            ) {
              await api('remove', { id: a.id })
              await refresh()
            }
          },
          'danger',
        ).disabled = a.busy
      }
    }
  }
  if (!$('targets').children.length)
    node($('targets'), 'p', '请先启用或添加账号。')
  sync()
}
function choose(file, isCover) {
  if (!file) return
  if (
    isCover
      ? !/\.(png|jpe?g)$/i.test(file.name) || file.size > 5 * 1024 ** 2
      : !/\.(mp4|mov|m4v)$/i.test(file.name) || file.size > 8 * 1024 ** 3
  )
    return toast('请检查文件格式和大小')
  const el = $(isCover ? 'thumb' : 'preview')
  if (el.src) URL.revokeObjectURL(el.src)
  el.src = URL.createObjectURL(file)
  el.hidden = false
  if (isCover) cover = file
  else {
    video = file
    $('drop').hidden = true
    $('filename').textContent =
      file.name + ' · ' + (file.size / 1048576).toFixed(1) + ' MB'
  }
  $('selected').hidden = false
  $('replace').hidden = !video
  $('clear').hidden = !cover
}
for (const [label, input] of [
  ['drop', 'file'],
  ['coverDrop', 'image'],
]) {
  const e = $(label)
  e.onkeydown = (event) => {
    if (['Enter', ' '].includes(event.key)) {
      event.preventDefault()
      $(input).click()
    }
  }
  e.ondragover = (event) => {
    event.preventDefault()
    e.classList.add('drag')
  }
  e.ondragleave = () => e.classList.remove('drag')
  e.ondrop = (event) => {
    event.preventDefault()
    e.classList.remove('drag')
    choose(event.dataTransfer.files[0], input === 'image')
  }
  $(input).onchange = () => choose($(input).files[0], input === 'image')
}
$('replace').onclick = () => $('file').click()
$('clear').onclick = () => {
  URL.revokeObjectURL($('thumb').src)
  cover = null
  $('image').value = ''
  $('thumb').removeAttribute('src')
  $('thumb').hidden = $('clear').hidden = true
  $('selected').hidden = !video
}
$('post').onsubmit = async (e) => {
  e.preventDefault()
  if (saving) return
  const photos = isAlbum
  if (photos ? !pictures.length : !video)
    return toast(photos ? '请添加图片' : '请先选择视频')
  const upload = photos
    ? new Blob(pictures)
    : cover
      ? new Blob([video, cover])
      : video
  const targets = picked()
  if (!targets.length) return toast('请至少选择一个目标账号')
  const d = {
    mode,
    when: Date.parse($('when').value),
    ids: targets.map((a) => a.id),
    revisions: Object.fromEntries(targets.map((a) => [a.id, a.rev])),
    format: photos ? 'photos' : 'video',
    sizes: photos ? pictures.map((f) => f.size) : undefined,
    filename: photos ? undefined : video.name,
    coverSize: photos ? 0 : cover?.size || 0,
    tags: [
      ...new Set(
        $('tags')
          .value.split(/[\s,#，]+/)
          .filter(Boolean),
      ),
    ],
    ai: $('ai').checked,
  }
  for (const key of [
    'title',
    'short',
    'desc',
    'kind',
    'statement',
    'category',
    'subcategory',
  ])
    d[key] = $(key).value
  if (mode === 'timer' && !(d.when > Date.now()))
    return toast('请选择未来的发布时间')
  let dates = ''
  if (mode === 'timer') {
    d.repeat = ruleValue()
    try {
      const times = occurrences(d.when, d.repeat)
      dates =
        (times.length > 1
          ? '同一内容将重复发布 ' +
            times.length +
            ' 次，至 ' +
            display(times.at(-1)) +
            '\n'
          : '') +
        '首次 ' +
        display(times[0]) +
        '（本地时间）\n'
    } catch (e) {
      return toast(e.message)
    }
  }
  const line = targets
    .map((a) => a.name + ' · ' + new URL(a.edit).hostname)
    .join('\n')
  const summary =
    d.title +
    '\n' +
    (photos
      ? pictures.map((f, i) => i + 1 + '. ' + f.name).join('\n')
      : video.name + '\n封面　' + (cover?.name || '平台默认')) +
    '\n\n' +
    line +
    '\n\n' +
    dates +
    (mode === 'fill'
      ? '将向以上平台上传素材，停在正式提交前。'
      : '请先确认登录账号、可见范围、素材权利及内容声明。确认后允许向以上平台提交。')
  if (
    !(await confirmAction(
      modes[mode],
      summary,
      mode === 'fill' ? '上传并预填' : '确认发布',
    ))
  )
    return
  d.consent = true
  saving = true
  $('submit').disabled = true
  $('submit').textContent = '正在保存素材…'
  try {
    await api('publish', d, upload)
    clearFilters()
    $('preview').pause()
    view('history')
    await refresh()
    toast('任务已加入队列')
  } catch (err) {
    toast(err.message)
  } finally {
    saving = false
    $('submit').disabled = false
    sync()
  }
}
async function action(j, op, id) {
  let when
  if (op === 'move') {
    if (
      !(await confirmAction('修改预约时间', '按本机时区执行', '保存', j.when))
    )
      return
    when = Date.parse($('reschedule').value)
  }
  if (
    op === 'cancel' &&
    !(await confirmAction(
      '停止任务',
      '将停止自动提交。已经上传的内容可能留在平台草稿中。',
      '停止',
    ))
  )
    return
  if (
    op === 'resolve' &&
    !(await confirmAction(
      '核对结果',
      '请先在平台确认是否已发布，避免重复投稿。',
      '已核对',
    ))
  )
    return
  if (
    op === 'delete' &&
    !(await confirmAction(
      '删除本机记录',
      '同时移除本地素材副本及此任务的防重复记录，原文件和平台作品保留。',
      '删除',
    ))
  )
    return
  await api('action', { job: j.id, op, id, when })
  await refresh()
}
function renderJobs() {
  $('jobs').replaceChildren()
  $('total').textContent = jobs.length
  const shown = filtered()
  updateSelection(shown)
  if (!shown.length)
    node(
      $('jobs'),
      'p',
      jobs.length ? '没有匹配的任务。' : '创建任务后可在这里查看各账号进度。',
      'card empty',
    )
  const cancellable = (s) =>
    ['paused', 'queued', 'opening', 'uploading', 'filling', 'waiting'].includes(
      s,
    )
  for (const j of shown) {
    const card = node($('jobs'), 'article', '', 'card'),
      top = node(card, 'div', '', 'row')
    jobHeading(top, j)
    const actions = node(top, 'div', '', 'buttons'),
      states = Object.values(j.parts).map((v) => v.state)
    if (j.series && eligible(j))
      button(actions, '选中同组', () => selectSeries(j))
    if (j.mode === 'timer' && states.every((x) => x === 'queued'))
      button(actions, '改期', () => action(j, 'move'))
    if (states.some(cancellable))
      button(actions, '全部停止', () => action(j, 'cancel'))
    else if (!states.some((s) => ['unknown', 'sending'].includes(s)))
      button(actions, '删除记录', () => action(j, 'delete'))
    node(
      card,
      'p',
      [
        j.format === 'photos' ? '图文' : '视频',
        modes[j.mode],
        display(j.when),
        j.filename,
        j.series && '第 ' + j.index + ' / ' + j.count + ' 次',
        j.source && 'Agent · ' + j.source,
      ]
        .filter(Boolean)
        .join(' · '),
    )
    for (const [id, part] of Object.entries(j.parts)) {
      const row = node(card, 'div', '', 'part')
      row.dataset.state = part.state
      node(row, 'b', part.name)
      node(row, 'span', part.note)
      if (!['paused', 'queued', 'missed', 'cancelled'].includes(part.state))
        button(row, '查看页面', () => action(j, 'open', id))
      if (cancellable(part.state))
        button(row, '停止', () => action(j, 'cancel', id))
      if (part.state === 'unknown')
        button(row, '已核对', () => action(j, 'resolve', id))
    }
  }
}
async function refresh() {
  try {
    const state = await api('state')
    accounts = state.accounts
    jobs = state.jobs
    renderAgents(state.agents)
    if (JSON.stringify(accounts) !== lastAccounts) {
      renderAccounts()
      lastAccounts = JSON.stringify(accounts)
    }
    if (JSON.stringify(jobs) !== lastJobs) {
      renderJobs()
      lastJobs = JSON.stringify(jobs)
    }
    $('online').textContent = '本机服务在线'
    $('online').className = 'ok'
    $('clock').textContent =
      Intl.DateTimeFormat().resolvedOptions().timeZone +
      ' · ' +
      display(Date.now())
  } catch {
    $('online').className = ''
    $('online').textContent = '服务已离线'
  }
}
