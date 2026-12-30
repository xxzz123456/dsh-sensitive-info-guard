import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { apply } from '../index.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FIXTURES = path.join(HERE, 'fixtures')

function makeHarness() {
  const handlers = new Map()
  const routes = new Map()
  const attachments = {
    async readImage() { throw new Error('unused') },
    async *readFileStream() { throw new Error('unused') },
  }
  const ctx = {
    on(name, fn) { handlers.set(name, fn) },
    get(name) { return name === 'attachments' ? attachments : undefined },
    inject(names, callback) {
      assert.deepEqual(Array.from(names), ['connection'])
      callback({
        connection: { fetch: { register(route) { routes.set(route.path, route); return async () => {} } } },
        effect(fn) { return fn() },
      })
    },
  }
  apply(ctx, { maxAttachmentBytes: 30 * 1024 * 1024, scanTimeoutMs: 60_000, extraTerms: [] })
  return { handlers, routes }
}

test('Host 只注册输入阶段的本地扫描路由，不注册发送时钩子', () => {
  const { handlers, routes } = makeHarness()
  assert.equal(handlers.size, 0)
  assert.deepEqual([...routes.keys()].sort(), [
    '/api/sensitive-guard/scan-attachment',
    '/api/sensitive-guard/scan-path',
    '/api/sensitive-guard/scan-text',
    '/api/sensitive-guard/settings',
  ])
  assert.equal(routes.has('/api/sensitive-guard/gate'), false)
})

test('scan-text 返回姓名及其它类别，且只含掩码摘要', async () => {
  const { routes } = makeHarness()
  const route = routes.get('/api/sensitive-guard/scan-text')
  const body = await (await route.fetch(new Request('http://local/api/sensitive-guard/scan-text', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '姓名：张三，电话 13800138000，在协和医院，地址北京市朝阳区幸福路12号。' }),
  }))).json()
  assert.equal(body.ok, true)
  assert.ok(body.findings.some((finding) => finding.category === 'name' && finding.display === '张*'))
  assert.ok(body.findings.some((finding) => finding.category === 'phone' && finding.display === '138****8000'))
  assert.ok(!JSON.stringify(body).includes('13800138000'))
  assert.ok(!JSON.stringify(body).includes('张三'))
})

test('scan-attachment 本地检查图片与文件', async () => {
  const { routes } = makeHarness()
  const image = new Uint8Array(await readFile(path.join(FIXTURES, 'sample_zh_clean.png')))
  const scanAttachment = routes.get('/api/sensitive-guard/scan-attachment')
  const imageBody = await (await scanAttachment.fetch(new Request('http://local/api/sensitive-guard/scan-attachment?name=shot.png&type=image%2Fpng&kind=image', {
    method: 'POST',
    headers: { 'content-type': 'image/png' },
    body: image,
  }))).json()
  assert.equal(imageBody.ok, true)
  assert.ok(imageBody.findings.some((finding) => finding.category === 'hospital'))

  const doc = new Uint8Array(await readFile(path.join(FIXTURES, 'sample.docx')))
  const docBody = await (await scanAttachment.fetch(new Request('http://local/api/sensitive-guard/scan-attachment?name=sample.docx&type=application%2Foctet-stream&kind=file', {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: doc,
  }))).json()
  assert.equal(docBody.ok, true)
  assert.ok(docBody.findings.some((finding) => finding.category === 'id-card'))
})

test('无法检查的文件明确返回失败，不伪装成干净', async () => {
  const { routes } = makeHarness()
  const route = routes.get('/api/sensitive-guard/scan-attachment')
  const body = await (await route.fetch(new Request('http://local/api/sensitive-guard/scan-attachment?name=archive.zip&kind=file', {
    method: 'POST',
    body: new Uint8Array([1, 2, 3, 4]),
  }))).json()
  assert.equal(body.ok, false)
  assert.equal(body.error, 'unsupported')
})
