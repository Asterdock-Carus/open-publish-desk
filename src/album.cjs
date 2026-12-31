const path = require('node:path'),
  fs = require('node:fs'),
  crypto = require('node:crypto')
const { fail } = require('./platforms.cjs')
function validateSizes(arr) {
  if (
    !Array.isArray(arr) ||
    arr.length < 1 ||
    arr.length > 9 ||
    arr.some((n) => !Number.isSafeInteger(n) || n < 16 || n > 10 * 1024 * 1024)
  )
    fail('请选择 1–9 张 JPG、PNG 或 WebP，每张不超过 10 MB')
  return arr.reduce((a, b) => a + b, 0)
}
function format(data) {
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return '.png'
  if (data.subarray(0, 3).toString('hex') === 'ffd8ff') return '.jpg'
  if (
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  )
    return '.webp'
  fail('图片格式不支持，请使用 JPG、PNG 或 WebP')
}
async function saveAlbum(stream, desk, meta, guard) {
  const sizes = meta.sizes,
    total = validateSizes(sizes)
  if (Number(stream.headers['content-length']) !== total)
    fail('图片数量或长度不匹配')
  const prefix = crypto.randomUUID(),
    hash = crypto.createHash('sha256')
  const images = []
  let buf = Buffer.allocUnsafe(sizes[0]),
    pos = 0
  try {
    for await (const chunk of stream) {
      let offset = 0
      while (offset < chunk.length) {
        if (!buf) fail('图片超过申报长度')
        const copied = chunk.copy(buf, pos, offset)
        offset += copied
        pos += copied
        if (pos === buf.length) {
          const filename = prefix + '-' + images.length + format(buf)
          hash.update(String(buf.length) + ':').update(buf)
          images.push(filename)
          await fs.promises.writeFile(path.join(desk.root, filename), buf, {
            flag: 'wx',
            mode: 0o600,
          })
          buf =
            images.length < sizes.length
              ? Buffer.allocUnsafe(sizes[images.length])
              : null
          pos = 0
        }
      }
    }
    if (buf || images.length !== sizes.length) fail('图片上传不完整')
    const extra = guard?.() || {}
    const job = desk.add(meta, {
      images,
      sizes,
      filename: images.length + ' 张图片',
      bytes: total,
      hash: hash.digest('hex'),
      ...extra,
    })
    return { id: job.id, count: job.count, series: job.series }
  } catch (e) {
    for (const file of images)
      fs.rmSync(path.join(desk.root, file), { force: true })
    throw e
  }
}
module.exports = { saveAlbum, validateSizes }
