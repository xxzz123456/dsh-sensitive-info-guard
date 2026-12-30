/**
 * 敏感信息卫士 · Host 半部分
 *
 * 仅在输入阶段提供本机扫描能力：客户端把当前草稿文字与草稿附件（浏览器 File）发给
 * 同源、仅 owner 可达的本地路由，由本机规则引擎 / Windows OCR / DSH 随附 Python
 * 抽取并返回“命中摘要（掩码后）”。本插件不做发送时检查，也不拦截或改写消息。
 *
 * 所有检测都在本机完成；本插件不发起任何网络请求。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RULE_CATALOG } from './lib/rules.js'
import {
  scanFileBuffer,
  scanImageBuffer,
  scanTextForDisplay,
} from './lib/scanner.js'

export const name = 'sensitive-guard'

const DEFAULTS = {
  maxAttachmentBytes: 30 * 1024 * 1024,
  scanTimeoutMs: 90_000,
  extraTerms: [],
  settingsFile: path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'settings.json'),
}

function resolveOptions(config) {
  const raw = config && typeof config === 'object' ? config : {}
  const maxAttachmentBytes = Number.isInteger(raw.maxAttachmentBytes) && raw.maxAttachmentBytes > 0
    ? Math.min(raw.maxAttachmentBytes, 200 * 1024 * 1024)
    : DEFAULTS.maxAttachmentBytes
  const scanTimeoutMs = Number.isInteger(raw.scanTimeoutMs) && raw.scanTimeoutMs > 0
    ? Math.min(raw.scanTimeoutMs, 300_000)
    : DEFAULTS.scanTimeoutMs
  const extraTerms = Array.isArray(raw.extraTerms)
    ? raw.extraTerms.filter((item) => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim()).slice(0, 100)
    : DEFAULTS.extraTerms
  const settingsFile = typeof raw.settingsFile === 'string' && raw.settingsFile.trim()
    ? raw.settingsFile.trim()
    : DEFAULTS.settingsFile
  return { maxAttachmentBytes, scanTimeoutMs, extraTerms, settingsFile }
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

async function readBodyLimited(request, limitBytes) {
  const declared = Number(request.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > limitBytes) {
    const error = new Error('request body too large')
    error.code = 'too_large'
    throw error
  }
  if (request.body === null) return new Uint8Array(0)
  const reader = request.body.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value === undefined) continue
      total += value.byteLength
      if (total > limitBytes) {
        const error = new Error('request body too large')
        error.code = 'too_large'
        throw error
      }
      chunks.push(value)
    }
  } finally {
    try { await reader.cancel() } catch { /* 已读完或已取消都无需处理 */ }
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

function cleanName(value, fallback) {
  const name = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim() : ''
  return (name || fallback).slice(0, 200)
}

const MAX_CUSTOM_RULES = 100
const CATEGORY_IDS = new Set(RULE_CATALOG.map((category) => category.id))

function validateRuleInput(raw, index, seenIds) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: `规则 ${index + 1} 格式无效` }
  }
  const mode = raw.mode === 'regex' ? 'regex' : 'keyword'
  const pattern = typeof raw.pattern === 'string' ? raw.pattern : ''
  if (pattern.trim() === '') return { error: `规则 ${index + 1} 的内容不能为空` }
  const maxLength = mode === 'regex' ? 500 : 200
  if (pattern.length > maxLength) return { error: `规则 ${index + 1} 过长（最多 ${maxLength} 字符）` }
  const label = (typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : `自定义规则 ${index + 1}`).slice(0, 60)
  const caseSensitive = raw.caseSensitive === true
  const enabled = raw.enabled !== false
  let id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : ''
  if (!id || seenIds.has(id)) id = `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  seenIds.add(id)
  if (mode === 'regex') {
    if (/\(\s*[^)]*[+*][^)]*\)\s*[+*{]/.test(pattern)) {
      return { error: `规则 ${index + 1} 的正则包含嵌套量词，可能非常慢，已拒绝` }
    }
    try {
      const re = new RegExp(pattern, caseSensitive ? 'u' : 'iu')
      if (re.test('')) return { error: `规则 ${index + 1} 的正则不能匹配空字符串` }
    } catch (error) {
      return { error: `规则 ${index + 1} 的正则无效：${error?.message || error}` }
    }
  }
  return { rule: { id, label, mode, pattern, enabled, caseSensitive } }
}

function validateSettingsInput(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '设置格式无效' }
  }
  const disabledRaw = input.disabledCategories === undefined ? [] : input.disabledCategories
  if (!Array.isArray(disabledRaw)) return { ok: false, error: 'disabledCategories 必须是数组' }
  const disabledCategories = [...new Set(disabledRaw.filter((item) => typeof item === 'string' && CATEGORY_IDS.has(item)))]
  const rulesRaw = input.customRules === undefined ? [] : input.customRules
  if (!Array.isArray(rulesRaw)) return { ok: false, error: 'customRules 必须是数组' }
  if (rulesRaw.length > MAX_CUSTOM_RULES) return { ok: false, error: `自定义规则最多 ${MAX_CUSTOM_RULES} 条` }
  const seenIds = new Set()
  const customRules = []
  for (let index = 0; index < rulesRaw.length; index += 1) {
    const validated = validateRuleInput(rulesRaw[index], index, seenIds)
    if (validated.error) return { ok: false, error: validated.error }
    customRules.push(validated.rule)
  }
  return { ok: true, settings: { version: 1, disabledCategories, customRules } }
}

function loadSettingsFile(file) {
  try {
    if (!existsSync(file)) return { version: 1, disabledCategories: [], customRules: [] }
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    const disabledCategories = Array.isArray(parsed?.disabledCategories)
      ? [...new Set(parsed.disabledCategories.filter((item) => typeof item === 'string' && CATEGORY_IDS.has(item)))]
      : []
    const seenIds = new Set()
    const customRules = []
    const rawRules = Array.isArray(parsed?.customRules) ? parsed.customRules : []
    for (let index = 0; index < rawRules.length && customRules.length < MAX_CUSTOM_RULES; index += 1) {
      const validated = validateRuleInput(rawRules[index], index, seenIds)
      if (validated.rule) customRules.push(validated.rule)
    }
    return { version: 1, disabledCategories, customRules }
  } catch {
    return { version: 1, disabledCategories: [], customRules: [] }
  }
}

function writeSettingsFile(file, settings) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
}

export function apply(ctx, config) {
  const options = resolveOptions(config)
  let settings = loadSettingsFile(options.settingsFile)
  const currentRules = () => ({
    extraTerms: options.extraTerms,
    disabledCategories: settings.disabledCategories,
    customRules: settings.customRules,
  })
  const settingsPayload = () => ({
    ok: true,
    categories: RULE_CATALOG.map((category) => ({
      id: category.id,
      label: category.label,
      description: category.description,
      examples: category.examples,
      patterns: category.patterns,
      enabled: !settings.disabledCategories.includes(category.id),
    })),
    disabledCategories: settings.disabledCategories,
    customRules: settings.customRules,
    extraTerms: options.extraTerms,
  })

  const routes = [
    {
      path: '/api/sensitive-guard/settings',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      async fetch(request) {
        if (request.method === 'GET') return json(200, settingsPayload())
        let body
        try {
          body = await request.json()
        } catch {
          return json(400, { ok: false, error: 'invalid_json' })
        }
        const validated = validateSettingsInput(body)
        if (!validated.ok) return json(400, { ok: false, error: 'invalid_settings', message: validated.error })
        try {
          writeSettingsFile(options.settingsFile, validated.settings)
          settings = validated.settings
        } catch (error) {
          return json(500, { ok: false, error: 'save_failed', message: error?.message || String(error) })
        }
        return json(200, settingsPayload())
      },
    },
    {
      path: '/api/sensitive-guard/scan-text',
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        let body
        try {
          body = await request.json()
        } catch {
          return json(400, { ok: false, error: 'invalid_json' })
        }
        if (body === null || typeof body !== 'object' || typeof body.text !== 'string') {
          return json(400, { ok: false, error: 'invalid_request' })
        }
        if (body.text.length > 2_000_000) return json(413, { ok: false, error: 'too_large' })
        const findings = scanTextForDisplay(body.text, currentRules())
        return json(200, { ok: true, findings })
      },
    },
    {
      path: '/api/sensitive-guard/scan-attachment',
      methods: ['POST'],
      requestBody: 'streaming',
      async fetch(request) {
        const url = new URL(request.url)
        const name = cleanName(url.searchParams.get('name'), '未命名附件')
        const kind = url.searchParams.get('kind') === 'image' ? 'image' : 'file'
        const mediaType = url.searchParams.get('type') || ''
        let data
        try {
          data = await readBodyLimited(request, options.maxAttachmentBytes)
        } catch (error) {
          if (error?.code === 'too_large') return json(200, { ok: false, kind, name, error: 'too_large', findings: [] })
          return json(400, { ok: false, kind, name, error: 'read_failed', findings: [] })
        }
        const result = kind === 'image'
          ? await scanImageBuffer({ data, name, mediaType, rules: currentRules(), timeoutMs: options.scanTimeoutMs })
          : await scanFileBuffer({ data, name, mime: mediaType, rules: currentRules(), timeoutMs: options.scanTimeoutMs })
        return json(200, {
          ok: result.ok,
          kind,
          name,
          ...(result.ok ? {} : { error: result.error ?? 'scan_failed', ...(result.detail ? { detail: result.detail } : {}) }),
          findings: result.findings ?? [],
          ...(result.meta ? { meta: result.meta } : {}),
        })
      },
    },
    {
      // Desktop 里从文件选择器/拖放加入的许多文件是草稿中的 @路径 引用，而不是上传附件。
      // 客户端把引用解析出的本地绝对路径交到这里，只读取本机磁盘文件。
      path: '/api/sensitive-guard/scan-path',
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        let body
        try {
          body = await request.json()
        } catch {
          return json(400, { ok: false, error: 'invalid_json' })
        }
        if (body === null || typeof body !== 'object' || typeof body.path !== 'string') {
          return json(400, { ok: false, error: 'invalid_request', findings: [] })
        }
        const filePath = body.path
        // 只接受本地盘符绝对路径，拒绝 UNC/设备路径，避免触发网络共享访问。
        if (!/^[A-Za-z]:[\\/]/.test(filePath) || filePath.includes('\u0000') || filePath.length > 4096) {
          return json(200, { ok: false, kind: 'file', name: '', path: filePath, error: 'unsupported', findings: [] })
        }
        const name = path.basename(filePath) || '未命名文件'
        const kind = /\.(?:png|jpe?g|webp|gif|bmp|tiff?)$/i.test(name) ? 'image' : 'file'
        let info
        try {
          info = await stat(filePath)
        } catch {
          return json(200, { ok: false, kind, name, path: filePath, error: 'read_failed', findings: [] })
        }
        if (!info.isFile()) {
          return json(200, { ok: false, kind, name, path: filePath, error: 'read_failed', findings: [] })
        }
        if (info.size > options.maxAttachmentBytes) {
          return json(200, { ok: false, kind, name, path: filePath, error: 'too_large', findings: [] })
        }
        let data
        try {
          data = new Uint8Array(await readFile(filePath))
        } catch {
          return json(200, { ok: false, kind, name, path: filePath, error: 'read_failed', findings: [] })
        }
        if (data.byteLength > options.maxAttachmentBytes) {
          return json(200, { ok: false, kind, name, path: filePath, error: 'too_large', findings: [] })
        }
        const result = await scanFileBuffer({
          data, name, mime: '', rules: currentRules(), timeoutMs: options.scanTimeoutMs,
        })
        return json(200, {
          ok: result.ok,
          kind,
          name,
          path: filePath,
          ...(result.ok ? {} : { error: result.error ?? 'scan_failed', ...(result.detail ? { detail: result.detail } : {}) }),
          findings: result.findings ?? [],
          ...(result.meta ? { meta: result.meta } : {}),
        })
      },
    },
  ]

  ctx.inject(['connection'], (inner) => {
    if (typeof inner.connection?.fetch?.register !== 'function') return
    for (const route of routes) {
      inner.effect(() => {
        try {
          return inner.connection.fetch.register(route)
        } catch {
          return () => {}
        }
      }, `sensitive-guard: ${route.path}`)
    }
  })
}
