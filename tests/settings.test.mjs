import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { scanText } from '../lib/rules.js'
import { apply } from '../index.js'

const opts = {
  disabledCategories: ['hospital'],
  customRules: [
    { id: 'r1', label: '项目代号', mode: 'keyword', pattern: '昆仑计划', enabled: true, caseSensitive: false },
    { id: 'r2', label: '工号', mode: 'regex', pattern: 'EMP-\\d{4}', enabled: true, caseSensitive: false },
  ],
}
const hits = scanText('北京协和医院，昆仑计划，EMP-1234', opts)
assert.ok(!hits.some((h) => h.category === 'hospital'))
assert.ok(hits.some((h) => h.category === 'custom' && h.label === '项目代号'))
assert.ok(hits.some((h) => h.category === 'custom' && h.label === '工号'))
const off = scanText('昆仑计划', { disabledCategories: ['custom'], customRules: opts.customRules })
assert.equal(off.filter((h) => h.category === 'custom').length, 0)
console.log('rules settings ok')

const dir = await mkdtemp(path.join(tmpdir(), 'sg-settings-'))
const settingsFile = path.join(dir, 'settings.json')
const handlers = new Map()
const routes = new Map()
const ctx = {
  on(name, fn) { handlers.set(name, fn) },
  get() { return undefined },
  inject(names, callback) {
    callback({
      connection: { fetch: { register(route) { routes.set(route.path, route); return async () => {} } } },
      effect(fn) { return fn() },
    })
  },
}
apply(ctx, { maxAttachmentBytes: 1024 * 1024, scanTimeoutMs: 30_000, extraTerms: [], settingsFile })
const route = routes.get('/api/sensitive-guard/settings')
const body = await (await route.fetch(new Request('http://local/api/sensitive-guard/settings'))).json()
assert.equal(body.ok, true)
assert.equal(body.categories.length, 9)
assert.ok(body.categories.every((category) => category.enabled))
const save = await (await route.fetch(new Request('http://local/api/sensitive-guard/settings', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    disabledCategories: ['hospital'],
    customRules: [{ label: '内部工号', mode: 'regex', pattern: 'EMP-\\d{4}', enabled: true }],
  }),
}))).json()
assert.equal(save.ok, true)
assert.equal(save.disabledCategories[0], 'hospital')
assert.equal(save.customRules[0].label, '内部工号')
const scanRoute = routes.get('/api/sensitive-guard/scan-text')
const found = await (await scanRoute.fetch(new Request('http://local/api/sensitive-guard/scan-text', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ text: '北京协和医院 EMP-1234' }),
}))).json()
assert.ok(!found.findings.some((finding) => finding.category === 'hospital'))
assert.ok(found.findings.some((finding) => finding.category === 'custom' && finding.categoryLabel === '内部工号'))
const bad = await (await route.fetch(new Request('http://local/api/sensitive-guard/settings', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ disabledCategories: [], customRules: [{ label: 'bad', mode: 'regex', pattern: '(' }] }),
}))).json()
assert.equal(bad.ok, false)
await rm(dir, { recursive: true, force: true })
console.log('settings route ok')
