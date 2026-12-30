#!/usr/bin/env node
/**
 * 发送前本地检查器（方案三）。
 *
 * 用法：
 *   node tools/check-sensitive.mjs <文件或图片> [更多文件...]
 *   node tools/check-sensitive.mjs --text "一段文字"
 *
 * 全部在本机完成，不联网。退出码：0=未发现，1=发现敏感信息或无法检查，2=用法错误。
 */
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { scanFileBuffer, scanTextForDisplay } from '../lib/scanner.js'

const MAX_BYTES = 30 * 1024 * 1024
const ERRORS = {
  too_large: '文件过大，超过本机检查上限',
  unsupported: '暂不支持检查此文件类型',
  incomplete: '文件内含无法检查的嵌入内容',
  ocr_unavailable: '本机 OCR 不可用，无法检查图片',
  ocr_failed: '图片 OCR 失败，无法检查',
  extract_failed: '无法抽取文件文本，无法检查',
  timeout: '检查超时，无法完成',
  read_failed: '读取文件失败',
  scan_failed: '本地检查失败',
}

function formatFinding(finding) {
  const loc = finding.where
    ? `${finding.where}${finding.line ? ` 第${finding.line}行` : ''}`
    : finding.line
      ? `第${finding.line}行${finding.column ? `第${finding.column}字` : ''}`
      : ''
  return `${finding.categoryLabel}：${finding.display}${loc ? `  [${loc}]` : ''}`
}

function printFindings(findings) {
  for (const finding of findings) console.log('  - ' + formatFinding(finding))
}

const args = process.argv.slice(2)
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log('用法：node tools/check-sensitive.mjs <文件或图片> [更多文件...]')
  console.log('      node tools/check-sensitive.mjs --text "一段文字"')
  process.exitCode = args.length === 0 ? 2 : 0
} else if (args[0] === '--text') {
  const text = args.slice(1).join(' ')
  if (!text.trim()) {
    console.error('缺少 --text 后的文字内容')
    process.exitCode = 2
  } else {
    const findings = scanTextForDisplay(text)
    if (findings.length === 0) {
      console.log('未发现敏感信息。')
    } else {
      console.log(`发现 ${findings.length} 处敏感信息：`)
      printFindings(findings)
      process.exitCode = 1
    }
  }
} else {
  let failed = false
  for (const input of args) {
    const filePath = path.resolve(input)
    console.log(`\n== ${filePath}`)
    let info
    try {
      info = await stat(filePath)
    } catch {
      console.log('无法检查：文件不存在或不可读')
      failed = true
      continue
    }
    if (!info.isFile()) {
      console.log('无法检查：不是文件（请逐个传入文件）')
      failed = true
      continue
    }
    if (info.size > MAX_BYTES) {
      console.log(`无法检查：文件太大（${(info.size / 1024 / 1024).toFixed(1)} MB，上限 ${MAX_BYTES / 1024 / 1024} MB）`)
      failed = true
      continue
    }
    try {
      const data = new Uint8Array(await readFile(filePath))
      const started = Date.now()
      const result = await scanFileBuffer({ data, name: path.basename(filePath), timeoutMs: 90_000 })
      const elapsed = ((Date.now() - started) / 1000).toFixed(1)
      if (!result.ok) {
        console.log(`无法检查：${ERRORS[result.error] ?? result.error}${result.detail ? `（${result.detail}）` : ''}`)
        failed = true
      } else if (result.findings.length === 0) {
        console.log(`未发现敏感信息。（${elapsed}s）`)
      } else {
        console.log(`发现 ${result.findings.length} 处敏感信息：（${elapsed}s）`)
        printFindings(result.findings)
        failed = true
      }
    } catch (error) {
      console.log(`无法检查：${error?.message ?? String(error)}`)
      failed = true
    }
  }
  process.exitCode = failed ? 1 : 0
}
