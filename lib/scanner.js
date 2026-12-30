/**
 * 本地扫描编排：文字规则、图片 OCR、文件文本抽取。
 *
 * 设计原则：
 * - 只读本机字节；不联网。
 * - 任何无法读取 / OCR / 抽取的情况都返回 ok:false，由闸门按“无法检查”拦截。
 * - 命中结果只保留掩码后的显示文本与位置，不回传原文。
 */
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { scanText } from './rules.js'
import {
  extractDocumentFile,
  makeTempDir,
  ocrImageFile,
  ocrPdfFile,
  removeTempDir,
} from './media.js'

const CACHE_LIMIT = 128
const cache = new Map()

function cacheGet(key) {
  if (!cache.has(key)) return undefined
  const value = cache.get(key)
  cache.delete(key)
  cache.set(key, value)
  return value
}

function cacheSet(key, value) {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, value)
}

function hashBytes(data) {
  return createHash('sha256').update(data).digest('hex')
}

function normalizeRuleOptions(input) {
  const raw = input && typeof input === 'object' ? input : {}
  return {
    extraTerms: Array.isArray(raw.extraTerms) ? raw.extraTerms.filter((item) => typeof item === 'string') : [],
    disabledCategories: Array.isArray(raw.disabledCategories)
      ? raw.disabledCategories.filter((item) => typeof item === 'string')
      : [],
    customRules: Array.isArray(raw.customRules) ? raw.customRules : [],
  }
}

function ruleCacheKey(ruleOptions) {
  return createHash('sha256').update(JSON.stringify(ruleOptions)).digest('hex').slice(0, 16)
}

function abortError() {
  const error = new Error('aborted')
  error.name = 'AbortError'
  return error
}

function isAbort(error, signal) {
  return Boolean(signal?.aborted) || error?.name === 'AbortError' || error?.code === 'ABORT_ERR'
}

function remainingMs(deadline) {
  return deadline - Date.now()
}

function toDisplayFinding(hit, where) {
  const finding = {
    category: hit.category,
    categoryLabel: hit.label,
    display: hit.display,
    line: hit.line,
    column: hit.column,
  }
  if (where) finding.where = where
  return finding
}

/** 纯文字扫描，返回界面展示用的命中摘要（不含原文）。 */
export function scanTextForDisplay(text, options = {}) {
  return scanText(text, normalizeRuleOptions(options)).map((hit) => toDisplayFinding(hit))
}

function findingsFromUnits(units, ruleOptions) {
  const out = []
  const seen = new Set()
  for (const unit of units) {
    const text = typeof unit === 'string' ? unit : unit?.text
    if (typeof text !== 'string' || text.length === 0) continue
    const where = typeof unit === 'object' && unit !== null && unit.where ? unit.where : undefined
    const bareNames = typeof unit === 'object' && unit !== null && unit.structured === true
    for (const hit of scanText(text, { ...ruleOptions, bareNames })) {
      const finding = toDisplayFinding(hit, where)
      const key = [finding.category, finding.display, finding.where ?? '', finding.line].join('|')
      if (seen.has(key)) continue
      seen.add(key)
      out.push(finding)
    }
  }
  return out
}

/**
 * Windows.Media.Ocr 在中文之间与数字之间插入空格；在保留换行的前提下收紧，
 * 让身份证号 / 手机号 / 医院名 / 地址能按正常规则命中。
 */
export function normalizeOcrText(text) {
  if (typeof text !== 'string' || text.length === 0) return ''
  return text.split(/\r?\n/).map((line) => line
    .replace(/\u00a0/g, ' ')
    .replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '')
    .replace(/(?<=\d)\s+(?=\d)/g, '')
    .replace(/(?<=\d)\s+(?=[Xx](?![A-Za-z]))/g, '')
    .trim()).join('\n')
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff'])
const IMAGE_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/tiff': '.tiff',
}

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.xml', '.html', '.htm',
  '.log', '.yaml', '.yml', '.ini', '.conf', '.cfg', '.properties', '.sql',
  '.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.css', '.scss',
  '.java', '.kt', '.c', '.h', '.cpp', '.hpp', '.cs', '.go', '.rs', '.rb', '.php',
  '.sh', '.bat', '.cmd', '.ps1', '.vue', '.srt', '.vtt',
])
const TEXT_NAMES = new Set([
  'dockerfile', 'makefile', 'readme', 'license', 'changelog', '.gitignore', '.npmrc', '.yarnrc', '.editorconfig',
])
const OFFICE_EXTS = new Set(['.docx', '.xlsx', '.xlsm', '.pptx', '.pdf'])

function isTextLike(name, ext) {
  if (TEXT_EXTS.has(ext) || TEXT_NAMES.has(name.toLowerCase())) return true
  const lower = name.toLowerCase()
  if (lower.startsWith('.env')) return true
  return false
}

function imageExtension(name, mediaType) {
  const ext = path.extname(String(name || '').toLowerCase())
  if (IMAGE_EXTS.has(ext)) return ext
  const fromMime = IMAGE_MIME[String(mediaType || '').toLowerCase()]
  if (fromMime) return fromMime
  return '.png'
}

function decodeTextBytes(data, name) {
  const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (buffer.length === 0) return { ok: true, text: '' }
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { ok: true, text: new TextDecoder('utf-8').decode(buffer.subarray(3)) }
  }
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { ok: true, text: new TextDecoder('utf-16le').decode(buffer.subarray(2)) }
  }
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { ok: true, text: new TextDecoder('utf-16be').decode(buffer.subarray(2)) }
  }
  // 无 BOM 但大量 NUL：可能是 UTF-16LE 的 ASCII/中文文本，或二进制。
  let nul = 0
  const sample = Math.min(buffer.length, 4096)
  for (let i = 0; i < sample; i += 1) if (buffer[i] === 0) nul += 1
  if (nul > sample * 0.25) {
    try {
      const text = new TextDecoder('utf-16le', { fatal: true }).decode(buffer)
      if (text.replaceAll('\u0000', '').trim().length > 0) return { ok: true, text }
    } catch { /* fall through */ }
  }
  for (const encoding of ['utf-8', 'gb18030']) {
    try {
      return { ok: true, text: new TextDecoder(encoding, { fatal: true }).decode(buffer) }
    } catch { /* try next */ }
  }
  return { ok: false, error: `无法解码文本文件 ${name || ''}（既不是 UTF-8/UTF-16 也不是 GB18030）` }
}

/**
 * 扫描一张图片的字节（本地 OCR）。
 * @returns {Promise<{ok:boolean, findings?:any[], error?:string, detail?:string, meta?:any}>}
 */
export async function scanImageBuffer({ data, name, mediaType, extraTerms = [], rules, timeoutMs = 90_000, signal }) {
  if (signal?.aborted) throw abortError()
  if (!(data instanceof Uint8Array)) return { ok: false, error: 'scan_failed', detail: 'no image bytes' }
  const ruleOptions = normalizeRuleOptions(rules ?? { extraTerms })
  const key = `img:${hashBytes(data)}:${ruleCacheKey(ruleOptions)}`
  const cached = cacheGet(key)
  if (cached !== undefined) return cached
  const deadline = Date.now() + timeoutMs
  let tempDir
  try {
    tempDir = await makeTempDir('dsh-sg-img-')
    const imagePath = path.join(tempDir, 'input' + imageExtension(name, mediaType))
    await writeFile(imagePath, data)
    const timeout = remainingMs(deadline)
    if (timeout <= 0) return { ok: false, error: 'timeout' }
    const result = await ocrImageFile(imagePath, { tempDir, timeoutMs: timeout, signal, tag: 'img' })
    if (!result.ok) {
      if (result.error === 'aborted') throw abortError()
      const error = result.error === 'timeout' ? 'timeout' : result.error === 'ocr_unavailable' ? 'ocr_unavailable' : 'ocr_failed'
      return { ok: false, error, detail: result.detail }
    }
    const normalized = normalizeOcrText(result.text || '')
    const findings = scanTextForDisplay(normalized, ruleOptions)
    const out = { ok: true, findings, meta: { extractedChars: normalized.length, ocr: true } }
    cacheSet(key, out)
    return out
  } catch (error) {
    if (isAbort(error, signal)) throw abortError()
    return { ok: false, error: 'ocr_failed', detail: error?.message ?? String(error) }
  } finally {
    if (tempDir) await removeTempDir(tempDir)
  }
}

/**
 * 扫描一个文件（文字 / 图片 / Office / PDF）。无法完整检查时 ok:false。
 * @returns {Promise<{ok:boolean, findings?:any[], error?:string, detail?:string, meta?:any}>}
 */
export async function scanFileBuffer({ data, name, mime = '', extraTerms = [], rules, timeoutMs = 90_000, signal }) {
  if (signal?.aborted) throw abortError()
  if (!(data instanceof Uint8Array)) return { ok: false, error: 'scan_failed', detail: 'no file bytes' }
  const ruleOptions = normalizeRuleOptions(rules ?? { extraTerms })
  const fileName = typeof name === 'string' && name.trim() ? name.trim() : '未命名文件'
  const ext = path.extname(fileName.toLowerCase())
  if (IMAGE_EXTS.has(ext) || /^image\//i.test(mime || '')) {
    return scanImageBuffer({ data, name: fileName, mediaType: mime, rules: ruleOptions, extraTerms: ruleOptions.extraTerms, timeoutMs, signal })
  }
  if (isTextLike(fileName, ext)) {
    const decoded = decodeTextBytes(data, fileName)
    if (!decoded.ok) return { ok: false, error: 'extract_failed', detail: decoded.error }
    const findings = findingsFromUnits([{ where: null, text: decoded.text }], ruleOptions)
    return { ok: true, findings, meta: { extractedChars: decoded.text.length, kind: 'text' } }
  }
  if (!OFFICE_EXTS.has(ext)) {
    return { ok: false, error: 'unsupported', detail: `不支持的文件类型 ${ext || '(无扩展名)'}` }
  }
  const key = `file:${hashBytes(data)}:${fileName}:${ruleCacheKey(ruleOptions)}`
  const cached = cacheGet(key)
  if (cached !== undefined) return cached
  const deadline = Date.now() + timeoutMs
  let tempDir
  try {
    tempDir = await makeTempDir('dsh-sg-file-')
    const inputPath = path.join(tempDir, 'input' + ext)
    const mediaDir = path.join(tempDir, 'media')
    await mkdir(mediaDir, { recursive: true })
    await writeFile(inputPath, data)
    const extracted = await extractDocumentFile(inputPath, {
      tempDir, mediaDir, timeoutMs: Math.max(1, remainingMs(deadline)), signal,
    })
    if (!extracted.ok) {
      if (extracted.error === 'aborted') throw abortError()
      return { ok: false, error: extracted.error === 'timeout' ? 'timeout' : extracted.error === 'extract_unavailable' ? 'extract_failed' : 'extract_failed', detail: extracted.detail }
    }
    const result = extracted.result
    if (result.ok !== true) {
      const message = String(result.error || '提取失败').slice(0, 400)
      // 不支持的类型与解析失败分开提示
      const unsupported = /unsupported document type/i.test(message)
      return { ok: false, error: unsupported ? 'unsupported' : 'extract_failed', detail: message }
    }
    const unresolved = [
      ...(Array.isArray(result.unresolved) ? result.unresolved : []),
      ...(Array.isArray(result.unresolvedMedia) ? result.unresolvedMedia : []).map((item) => `无法 OCR 的内嵌媒体 ${item.name || ''}`),
    ]
    if (unresolved.length > 0) {
      return { ok: false, error: 'incomplete', detail: unresolved.join('; ').slice(0, 400) }
    }
    const units = Array.isArray(result.units) && result.units.length > 0
      ? result.units.map((unit) => ({
        where: unit.where ?? null,
        text: typeof unit.text === 'string' ? unit.text : '',
        structured: unit.structured === true,
      }))
      : [{ where: null, text: typeof result.text === 'string' ? result.text : '' }]
    let hadOcr = false
    if (result.needsMediaOcr === true) {
      for (const [index, media] of (Array.isArray(result.media) ? result.media : []).entries()) {
        if (!media || typeof media.path !== 'string') {
          return { ok: false, error: 'incomplete', detail: `内嵌媒体无法定位: ${media?.name ?? ''}` }
        }
        if (remainingMs(deadline) <= 0) return { ok: false, error: 'timeout' }
        const ocr = await ocrImageFile(media.path, {
          tempDir, timeoutMs: Math.max(1, remainingMs(deadline)), signal, tag: `media-${index}`,
        })
        if (!ocr.ok) {
          if (ocr.error === 'aborted') throw abortError()
          const error = ocr.error === 'timeout' ? 'timeout' : ocr.error === 'ocr_unavailable' ? 'ocr_unavailable' : 'ocr_failed'
          return { ok: false, error, detail: `内嵌图片 ${media.name || ''} OCR 失败` }
        }
        const normalized = normalizeOcrText(ocr.text || '')
        if (normalized.trim()) units.push({ where: `内嵌图片 ${media.name || path.basename(media.path)}`, text: normalized })
        hadOcr = true
      }
    }
    if (result.needsPdfOcr === true) {
      if (remainingMs(deadline) <= 0) return { ok: false, error: 'timeout' }
      const ocr = await ocrPdfFile(inputPath, {
        tempDir, timeoutMs: Math.max(1, remainingMs(deadline)), signal,
      })
      if (!ocr.ok) {
        if (ocr.error === 'aborted') throw abortError()
        const error = ocr.error === 'timeout' ? 'timeout' : ocr.error === 'ocr_unavailable' ? 'ocr_unavailable' : 'ocr_failed'
        return { ok: false, error, detail: `PDF 页面 OCR 失败${ocr.detail ? `: ${ocr.detail}` : ''}` }
      }
      for (const page of Array.isArray(ocr.pages) ? ocr.pages : []) {
        const normalized = normalizeOcrText(page?.text || '')
        if (normalized.trim()) units.push({ where: `第${page.page}页（OCR）`, text: normalized })
      }
      hadOcr = true
    }
    // 抽取器认为不完整、但我们没有可用的补齐途径时，仍然拦截。
    if (result.scanComplete === false && !hadOcr && result.needsPdfOcr !== true && result.needsMediaOcr !== true) {
      return { ok: false, error: 'incomplete', detail: '文档存在未能检查的嵌入内容' }
    }
    const findings = findingsFromUnits(units, ruleOptions)
    const out = {
      ok: true,
      findings,
      meta: {
        extractedChars: typeof result.charCount === 'number' ? result.charCount : null,
        units: units.length,
        ocr: hadOcr,
      },
    }
    cacheSet(key, out)
    return out
  } catch (error) {
    if (isAbort(error, signal)) throw abortError()
    return { ok: false, error: 'extract_failed', detail: error?.message ?? String(error) }
  } finally {
    if (tempDir) await removeTempDir(tempDir)
  }
}
