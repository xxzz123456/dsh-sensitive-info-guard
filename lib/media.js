/**
 * 本机离线 OCR / 文档文本抽取的进程桥。
 *
 * 只调用本机 Windows PowerShell 5.1 自带的 Windows.Media.Ocr 与 DSH 随附的 Python；
 * 结果写入私有临时文件再读取，避免代码页与管道编码问题。任何失败都返回结构化结果，
 * 由调用方 fail closed，绝不把未检查的附件放行。
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const HELPER_DIR = path.join(HERE, 'helpers')
const WINOCR_SCRIPT = path.join(HELPER_DIR, 'winocr.ps1')
const PDFOCR_SCRIPT = path.join(HELPER_DIR, 'pdfocr.ps1')
const EXTRACTOR_SCRIPT = path.join(HELPER_DIR, 'extract_documents.py')

export const OCR_LANGUAGE = 'zh-Hans-CN'

export function defaultPowerShellPath() {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  return path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

export function defaultPythonPath(env = process.env) {
  const dshHome = env.DSH_HOME || path.join(env.USERPROFILE || homedir(), '.dsh')
  const candidates = [
    path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe'),
    path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python3.exe'),
  ]
  for (const candidate of candidates) if (existsSync(candidate)) return candidate
  return candidates[0]
}

export async function makeTempDir(prefix = 'dsh-sensitive-guard-') {
  await mkdir(tmpdir(), { recursive: true })
  return mkdtemp(path.join(tmpdir(), prefix))
}

export async function removeTempDir(dir) {
  try { await rm(dir, { recursive: true, force: true }) } catch { /* best effort */ }
}

/**
 * 运行一个本机 helper，stdout/stderr 不经过管道；结果由 helper 写到文件。
 */
async function runHelper(exe, args, { tempDir, timeoutMs, signal, stderrName }) {
  const stderrPath = path.join(tempDir, stderrName)
  let stderrHandle
  let child
  try {
    stderrHandle = await open(stderrPath, 'w')
    child = spawn(exe, args, {
      cwd: HELPER_DIR,
      env: process.env,
      stdio: ['ignore', 'ignore', stderrHandle.fd],
      windowsHide: true,
    })
  } catch (error) {
    if (stderrHandle) await stderrHandle.close().catch(() => {})
    return { ok: false, stage: 'spawn', error: error?.message || String(error) }
  }
  let timedOut = false
  let aborted = false
  let timer
  let onAbort
  const outcome = await new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (signal && onAbort) signal.removeEventListener('abort', onAbort)
      resolve(value)
    }
    child.once('error', (error) => finish({ error }))
    child.once('exit', (code, sig) => finish({ code, sig }))
    timer = setTimeout(() => {
      timedOut = true
      try { child.kill() } catch { /* ignore */ }
      // 不等进程真正退出，避免被不响应的子进程拖住；正常 exit 仍会覆盖结果。
      finish({ code: null, sig: null })
    }, Math.max(1, timeoutMs))
    onAbort = () => {
      aborted = true
      try { child.kill() } catch { /* ignore */ }
      finish({ code: null, sig: null })
    }
    if (signal) {
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
  })
  try { await stderrHandle.close() } catch { /* ignore */ }
  let stderr = ''
  try { stderr = (await readFile(stderrPath, 'utf8')).replaceAll('\u0000', '').slice(0, 4000) } catch { /* ignore */ }
  if (aborted) return { ok: false, stage: 'aborted', aborted: true }
  if (timedOut) return { ok: false, stage: 'timeout', error: `helper exceeded ${timeoutMs} ms`, stderr }
  if (outcome.error) return { ok: false, stage: 'spawn', error: outcome.error.message }
  return { ok: true, code: outcome.code, signal: outcome.sig, stderr }
}

async function readJson(filePath) {
  try { return JSON.parse(await readFile(filePath, 'utf8')) } catch { return undefined }
}

export async function ocrImageFile(imagePath, { tempDir, timeoutMs, signal, tag }) {
  if (!existsSync(defaultPowerShellPath())) return { ok: false, error: 'ocr_unavailable', detail: 'Windows PowerShell 5.1 not found' }
  const outputPath = path.join(tempDir, `ocr-${tag || 'image'}.json`)
  const args = [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', WINOCR_SCRIPT,
    '-ImagePath', imagePath,
    '-Language', OCR_LANGUAGE,
    '-OutputPath', outputPath,
  ]
  const run = await runHelper(defaultPowerShellPath(), args, { tempDir, timeoutMs, signal, stderrName: `ocr-${tag || 'image'}.stderr.log` })
  if (!run.ok) return { ok: false, error: run.aborted ? 'aborted' : run.stage === 'timeout' ? 'timeout' : 'ocr_failed', detail: run.error || run.stderr }
  const result = await readJson(outputPath)
  if (result === undefined) return { ok: false, error: 'ocr_failed', detail: `OCR helper produced no JSON (exit ${run.code})` }
  if (result.ok !== true) return { ok: false, error: 'ocr_failed', detail: String(result.error || 'OCR failed').slice(0, 400) }
  return { ok: true, text: typeof result.text === 'string' ? result.text : '', lines: Array.isArray(result.lines) ? result.lines : [] }
}

export async function ocrPdfFile(pdfPath, { tempDir, timeoutMs, signal }) {
  if (!existsSync(defaultPowerShellPath())) return { ok: false, error: 'ocr_unavailable', detail: 'Windows PowerShell 5.1 not found' }
  const outputPath = path.join(tempDir, 'pdfocr.json')
  const args = [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', PDFOCR_SCRIPT,
    '-PdfPath', pdfPath,
    '-Language', OCR_LANGUAGE,
    '-OutputPath', outputPath,
  ]
  const run = await runHelper(defaultPowerShellPath(), args, { tempDir, timeoutMs, signal, stderrName: 'pdfocr.stderr.log' })
  if (!run.ok) return { ok: false, error: run.aborted ? 'aborted' : run.stage === 'timeout' ? 'timeout' : 'ocr_failed', detail: run.error || run.stderr }
  const result = await readJson(outputPath)
  if (result === undefined) return { ok: false, error: 'ocr_failed', detail: `PDF OCR helper produced no JSON (exit ${run.code})` }
  if (result.ok !== true) return { ok: false, error: 'ocr_failed', detail: String(result.error || 'PDF OCR failed').slice(0, 400) }
  return { ok: true, pages: Array.isArray(result.pages) ? result.pages : [], pageCount: result.pageCount }
}

export async function extractDocumentFile(filePath, { tempDir, mediaDir, timeoutMs, signal }) {
  if (!existsSync(defaultPythonPath())) return { ok: false, error: 'extract_unavailable', detail: `Bundled Python not found: ${defaultPythonPath()}` }
  const outputPath = path.join(tempDir, 'documents.json')
  const args = [
    '-I', '-X', 'utf8', EXTRACTOR_SCRIPT,
    '--out', outputPath,
    '--media-dir', mediaDir,
    '--', filePath,
  ]
  const run = await runHelper(defaultPythonPath(), args, { tempDir, timeoutMs, signal, stderrName: 'extract.stderr.log' })
  if (!run.ok) return { ok: false, error: run.aborted ? 'aborted' : run.stage === 'timeout' ? 'timeout' : 'extract_failed', detail: run.error || run.stderr }
  const report = await readJson(outputPath)
  if (report === undefined) return { ok: false, error: 'extract_failed', detail: `Extractor produced no JSON (exit ${run.code})` }
  const result = Array.isArray(report.results) ? report.results[0] : undefined
  if (result === undefined) return { ok: false, error: 'extract_failed', detail: 'Extractor returned no result' }
  return { ok: true, result }
}
