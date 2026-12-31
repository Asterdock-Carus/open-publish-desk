const { isIP } = require('node:net')
const { randomUUID } = require('node:crypto')
const sites = {
  xhs: {
    name: '小红书',
    edit: 'https://creator.xiaohongshu.com/publish/publish?from=menu',
    limit: 20,
  },
  wx: {
    name: '微信视频号',
    edit: 'https://channels.weixin.qq.com/platform/post/create',
    limit: 80,
  },
  bili: {
    name: '哔哩哔哩',
    edit: 'https://member.bilibili.com/platform/upload/video/frame',
    limit: 80,
  },
  dy: {
    name: '抖音',
    edit: 'https://creator.douyin.com/creator-micro/content/upload',
    limit: 30,
  },
  wb: { name: '微博', edit: 'https://weibo.com/upload/channel', limit: 30 },
}
const fields = [
  'file',
  'photos',
  'title',
  'body',
  'cover',
  'ready',
  'submit',
  'success',
]
function fail(message) {
  throw Object.assign(new Error(message), { public: message })
}
function str(t, max = 200, required = false) {
  if (
    typeof t !== 'string' ||
    t.length > max ||
    (required && !t.trim()) ||
    t.includes('\0')
  )
    fail('请检查必填项和文字长度')
  return t.trim()
}
function account(input, prior) {
  const type = input.type,
    name = str(input.name, 32, true)
  if (prior && type !== prior.type) fail('平台类型不可更换，请新增账号')
  const a = {
    id: prior?.id || randomUUID(),
    name,
    type,
    enabled: input.enabled !== false,
  }
  if (Object.hasOwn(sites, type)) return { ...a, edit: sites[type].edit }
  if (type !== 'custom') fail('未知平台')
  let url
  try {
    url = new URL(input.edit)
  } catch {
    fail('请填写完整的 https:// 发布网址')
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.includes('.') ||
    isIP(url.hostname) ||
    !/\.[a-z][a-z0-9-]*$/i.test(url.hostname) ||
    /\.(local|internal|localhost)$/i.test(url.hostname) ||
    url.href.length > 650
  )
    fail('仅接受不含账号密码的 HTTPS 域名，请使用正式创作后台')
  if (prior && new URL(prior.edit).origin !== url.origin)
    fail('更换域名请新建账号，避免复用其他站点的登录信息')
  a.edit = url.href
  a.fields = Object.fromEntries(
    fields.map((k) => [k, str(input.fields?.[k] ?? '', 240, k === 'file')]),
  )
  if (a.fields.submit && !a.fields.ready) fail('自动提交需配置上传完成标志')
  if (a.fields.submit && !a.fields.success) fail('自动提交需配置成功回执')
  return a
}
function defaults() {
  return Object.entries(sites).map(([type, v]) =>
    account({ type, name: v.name }),
  )
}
module.exports = { sites, account, defaults, fail, str }
