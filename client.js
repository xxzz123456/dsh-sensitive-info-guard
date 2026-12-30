window.__ModuleLoader__.load({
  id: 'dsh-sensitive-info-guard',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    const NS = 'sensitive-guard'
    const API = 'api/sensitive-guard'
    const TEXT_DEBOUNCE_MS = 260

    const zh = {
      checking: '正在本地检查…',
      clean: '已本地检查：未发现敏感信息',
      foundTitle: '发现 {count} 处敏感信息',
      localOnly: '仅本机输入时提醒，不会自动改写，也不会阻止发送。',
      groupText: '文字',
      groupImage: '图片',
      groupFile: '文件',
      lineCol: '第 {line} 行 · 第 {column} 字',
      whereLine: '{where} · 第 {line} 行',
      lineOnly: '第 {line} 行',
      noLocation: '已命中',
      attachUnavailable: '无法读取草稿附件/文件引用内容，暂时无法在输入时检查该项。',
      textScanFailed: '文字实时检查暂时不可用，请稍后重试。',
      footnote: '检查范围：姓名（带称呼/标签或自报的写法；表格中纯姓名单元格也会识别）、身份证号、手机号/座机、银行卡号、邮箱、密钥/口令、医院名称、详细地址（仅到市/区等区域不提示）。',
      scanningCount: '正在检查 {done}/{total} 个附件…',
      failedTitle: '这些附件无法完成检查',
      attachmentPending: '等待检查',
      attachmentScanning: '检查中…',
      attachmentClean: '未发现敏感信息',
      err_too_large: '文件过大，超过本机检查上限',
      err_unsupported: '暂不支持检查此文件类型',
      err_ocr_unavailable: '本机 OCR 不可用，无法检查图片',
      err_ocr_failed: '图片 OCR 失败，无法检查',
      err_extract_failed: '无法抽取文件文本，无法检查',
      err_timeout: '检查超时，无法完成',
      err_read_failed: '读取附件失败，无法检查',
      err_attachments_unavailable: '本地附件服务不可用，无法检查',
      err_scan_failed: '本地检查失败，无法检查',
      err_incomplete: '文件内含无法检查的嵌入内容',
      settingsSummary: '规则开关、规则查看与自定义规则',
      settingsLead: '在这里开关内置规则、展开查看规则内容，并维护自定义关键词或正则。保存后立即对后续输入扫描生效。',
      settingsLoading: '正在读取设置…',
      settingsLoadFailed: '读不到设置。',
      settingsRetry: '重试',
      builtinRules: '内置规则',
      builtinHint: '用开关启用或停用类别；点“查看规则”可看说明、示例和正则源码。内置规则只读，不能在此编辑。',
      viewRule: '查看规则',
      ruleExamples: '示例',
      rulePatterns: '规则内容（正则源码）',
      ruleNone: '无额外正则',
      customRules: '自定义规则',
      customHint: '关键词按子串匹配（纯英文数字默认忽略大小写，要求词边界时请用正则）；正则只填表达式本身，不用写两端斜杠。',
      addRule: '新增规则',
      noCustomRules: '还没有自定义规则。',
      ruleLabel: '名称',
      ruleLabelPlaceholder: '例如：内部项目代号',
      ruleMode: '类型',
      modeKeyword: '关键词',
      modeRegex: '正则表达式',
      rulePattern: '匹配内容',
      keywordPlaceholder: '例如：昆仑计划',
      regexPlaceholder: '例如：PRJ-\\d{4}',
      caseSensitive: '区分大小写',
      enableRule: '启用规则',
      deleteRule: '删除',
      toggleCategory: '切换 {name}',
      saveSettings: '保存设置',
      savingSettings: '保存中…',
      savedSettings: '已保存，后续扫描立即使用新规则。',
      saveFailed: '保存失败：',
      discardChanges: '放弃修改',
      reloadSettings: '重新读取',
      invalidRuleEmpty: '匹配内容不能为空。',
      invalidRuleRegex: '正则无效：',
      invalidRuleNested: '检测到嵌套量词，可能非常慢，已拒绝。',
      invalidRuleEmptyMatch: '正则不能匹配空字符串。',
      patternTooLong: '内容过长。',
      settingsFootnote: '保存后写入本机 data/settings.json；不会上传到网络。内置规则只能开关/查看。',
      customDisabledHint: '“自定义规则”总开关当前已关闭，下面的自定义规则不会生效。',
    }
    const en = {
      checking: 'Checking locally…',
      clean: 'Local check passed: no sensitive information found',
      foundTitle: 'Found {count} sensitive item(s)',
      localOnly: 'Local-only reminder while typing; your text is never rewritten and sending is not blocked.',
      groupText: 'Text',
      groupImage: 'Image',
      groupFile: 'File',
      lineCol: 'line {line}, column {column}',
      whereLine: '{where} · line {line}',
      lineOnly: 'line {line}',
      noLocation: 'matched',
      attachUnavailable: 'Draft attachment or @file reference contents are unavailable here, so this item cannot be checked while typing.',
      textScanFailed: 'Live text check is temporarily unavailable, please try again.',
      footnote: 'Checks: names (with a label or self-introduction, plus standalone name cells in spreadsheets), ID numbers, phone numbers, bank cards, email, keys/passwords, hospital names and detailed addresses (region-level only is not flagged).',
      scanningCount: 'Checking attachments {done}/{total}…',
      failedTitle: 'These attachments could not be checked',
      attachmentPending: 'queued',
      attachmentScanning: 'checking…',
      attachmentClean: 'no sensitive information found',
      err_too_large: 'file is too large for the local scan limit',
      err_unsupported: 'this file type cannot be checked yet',
      err_ocr_unavailable: 'local OCR is unavailable, so the image cannot be checked',
      err_ocr_failed: 'image OCR failed, so it cannot be checked',
      err_extract_failed: 'could not extract text from the file, so it cannot be checked',
      err_timeout: 'the check timed out',
      err_read_failed: 'could not read the attachment',
      err_attachments_unavailable: 'the local attachment service is unavailable',
      err_scan_failed: 'the local check failed',
      err_incomplete: 'the file contains embedded content that cannot be checked',
      settingsSummary: 'Rule switches, rule details, and custom rules',
      settingsLead: 'Turn built-in categories on or off, expand to inspect their rules, and maintain custom keyword or regex rules. Saved settings apply to subsequent input scans immediately.',
      settingsLoading: 'Loading settings…',
      settingsLoadFailed: 'Could not load settings.',
      settingsRetry: 'Retry',
      builtinRules: 'Built-in rules',
      builtinHint: 'Use the switches to enable or disable categories; expand “View rule” for descriptions, examples, and regex sources. Built-in rules are read-only here.',
      viewRule: 'View rule',
      ruleExamples: 'Examples',
      rulePatterns: 'Rule content (regex source)',
      ruleNone: 'No extra regex',
      customRules: 'Custom rules',
      customHint: 'Keywords match as substrings (ASCII letters are case-insensitive by default; use a regex when you need word boundaries). For regex, enter only the expression without surrounding slashes.',
      addRule: 'Add rule',
      noCustomRules: 'No custom rules yet.',
      ruleLabel: 'Name',
      ruleLabelPlaceholder: 'e.g. Internal project code',
      ruleMode: 'Type',
      modeKeyword: 'Keyword',
      modeRegex: 'Regular expression',
      rulePattern: 'Pattern',
      keywordPlaceholder: 'e.g. Project K',
      regexPlaceholder: 'e.g. PRJ-\\d{4}',
      caseSensitive: 'Case sensitive',
      enableRule: 'Enable rule',
      deleteRule: 'Delete',
      toggleCategory: 'Toggle {name}',
      saveSettings: 'Save settings',
      savingSettings: 'Saving…',
      savedSettings: 'Saved. Later scans use the new rules immediately.',
      saveFailed: 'Save failed: ',
      discardChanges: 'Discard changes',
      reloadSettings: 'Reload',
      invalidRuleEmpty: 'Pattern cannot be empty.',
      invalidRuleRegex: 'Invalid regex: ',
      invalidRuleNested: 'Nested quantifiers found; this could be very slow and was rejected.',
      invalidRuleEmptyMatch: 'Regex cannot match the empty string.',
      patternTooLong: 'Pattern is too long.',
      settingsFootnote: 'Saved locally to data/settings.json; nothing is uploaded. Built-in rules are view/switch only.',
      customDisabledHint: 'The “Custom rules” master switch is off; the custom rules below are currently inactive.',
    }

    /** Desktop 的 @文件 引用（DraftReference：source=reference、appearance=file）解析成本地绝对路径。 */
    function parseFileReferencePath(mention) {
      if (typeof mention !== 'string') return null
      let raw = mention.trim()
      if (raw.startsWith('@"')) {
        if (!raw.endsWith('"') || raw.length <= 3) return null
        raw = raw.slice(2, -1)
      } else if (raw.startsWith('@')) {
        raw = raw.slice(1)
      } else {
        return null
      }
      raw = raw.trim()
      if (!/^[A-Za-z]:[\\/]/.test(raw)) return null
      return raw
    }

    function collectFileReferences(occurrences) {
      const out = []
      const seen = new Set()
      for (const occurrence of Array.isArray(occurrences) ? occurrences : []) {
        if (!occurrence || occurrence.source !== 'reference' || occurrence.appearance !== 'file' || occurrence.invalid === true) continue
        const filePath = parseFileReferencePath(occurrence.ref)
        if (!filePath) continue
        const key = filePath.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        const parts = filePath.split(/[\\/]/)
        out.push({ key, path: filePath, name: parts[parts.length - 1] || filePath })
      }
      return out
    }

    function fill(template, vars) {
      let out = template
      for (const key of Object.keys(vars)) out = out.split('{' + key + '}').join(String(vars[key]))
      return out
    }

    function errorText(t, code) {
      const key = 'err_' + (code || 'scan_failed')
      const value = t(key)
      return value && value !== key ? value : t('err_scan_failed')
    }

    function locationText(t, finding) {
      if (finding.where) {
        return finding.line ? fill(t('whereLine'), { where: finding.where, line: finding.line }) : finding.where
      }
      if (finding.line && finding.column) return fill(t('lineCol'), { line: finding.line, column: finding.column })
      if (finding.line) return fill(t('lineOnly'), { line: finding.line })
      return t('noLocation')
    }

    const styles = {
      root: { display: 'flex', flexDirection: 'column', gap: '6px', width: '100%', boxSizing: 'border-box', padding: '0 0 6px', fontSize: '12px', lineHeight: '1.5', color: 'var(--dsw-alias-label-secondary)' },
      card: { display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box', width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l1)', borderLeft: '3px solid var(--dsw-alias-state-warn-primary)', background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)' },
      header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' },
      title: { fontWeight: 600, fontSize: '12px', color: 'var(--dsw-alias-label-primary)' },
      note: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary)' },
      subtle: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--dsw-alias-label-secondary)' },
      clean: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--dsw-alias-state-success-primary)' },
      warning: { color: 'var(--dsw-alias-state-warn-primary)' },
      error: { color: 'var(--dsw-alias-state-error-primary)' },
      group: { display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' },
      groupTitle: { fontWeight: 600, fontSize: '11px', color: 'var(--dsw-alias-label-secondary)' },
      row: { display: 'flex', gap: '5px', alignItems: 'baseline', fontSize: '12px', color: 'var(--dsw-alias-label-primary)', wordBreak: 'break-word' },
      bullet: { flex: 'none', color: 'var(--dsw-alias-state-warn-primary)', fontSize: '11px', lineHeight: '18px' },
      errorBullet: { flex: 'none', color: 'var(--dsw-alias-state-error-primary)', fontSize: '11px', lineHeight: '18px' },
    }

    function FindingRow({ t, finding }) {
      const loc = locationText(t, finding)
      return h('div', { style: styles.row },
        h('span', { style: styles.bullet, 'aria-hidden': true }, '•'),
        h('span', null, finding.categoryLabel + '：' + finding.display),
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)', flex: 'none' } }, loc))
    }

    function SourceBlock({ t, source }) {
      const kindLabel = source.kind === 'text' ? t('groupText') : source.kind === 'image' ? t('groupImage') : t('groupFile')
      const title = source.name ? kindLabel + ' · ' + source.name : kindLabel
      const findings = Array.isArray(source.findings) ? source.findings : []
      const failed = source.ok === false
      return h('div', { style: styles.group },
        h('div', { style: styles.groupTitle }, title + (findings.length ? '（' + findings.length + '）' : '')),
        findings.map((finding, index) => h(FindingRow, { key: 'f' + index, t, finding })),
        failed ? h('div', { style: styles.row },
          h('span', { style: styles.errorBullet, 'aria-hidden': true }, '•'),
          h('span', { style: styles.error }, errorText(t, source.error))) : null)
    }

    const SETTINGS_CSS = `
.sg-settings { display:flex; flex-direction:column; gap:14px; width:100%; max-width:860px; color:var(--dsw-alias-label-primary); font-size:13px; line-height:1.55; }
.sg-settings *, .sg-settings *::before, .sg-settings *::after { box-sizing:border-box; }
.sg-hint { margin:0; font-size:12px; color:var(--dsw-alias-label-secondary); }
.sg-section { border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); padding:12px 14px; display:flex; flex-direction:column; gap:10px; }
.sg-section-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
.sg-section-title { margin:0; font-size:13px; font-weight:600; color:var(--dsw-alias-label-primary); }
.sg-row { border-top:1px solid var(--dsw-alias-border-l1); padding-top:10px; display:flex; flex-direction:column; gap:4px; }
.sg-row:first-of-type { border-top:none; padding-top:0; }
.sg-row-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.sg-label { font-weight:600; }
.sg-switch { flex:none; position:relative; width:32px; height:18px; padding:0; border:none; border-radius:999px; background:var(--dsw-alias-border-l2); cursor:pointer; transition:background .15s; }
.sg-switch::after { content:''; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:var(--dsw-alias-bg-base); transition:transform .15s; }
.sg-switch[aria-checked="true"] { background:var(--dsw-alias-brand-primary); }
.sg-switch[aria-checked="true"]::after { transform:translateX(14px); }
.sg-switch:hover:not(:disabled) { filter:brightness(1.06); }
.sg-switch:focus-visible, .sg-btn:focus-visible, .sg-input:focus-visible, .sg-select:focus-visible, .sg-textarea:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.sg-switch:disabled, .sg-btn:disabled, .sg-input:disabled, .sg-select:disabled, .sg-textarea:disabled { opacity:.5; cursor:default; }
.sg-details { font-size:12px; }
.sg-details summary { cursor:pointer; color:var(--dsw-alias-brand-primary); width:fit-content; }
.sg-details[open] summary { margin-bottom:4px; }
.sg-patterns { display:flex; flex-direction:column; gap:4px; margin-top:6px; }
.sg-patterns code { display:block; font-family:ui-monospace, SFMono-Regular, Consolas, monospace; font-size:11px; line-height:1.5; background:var(--dsw-alias-bg-layer-2); border-radius:4px; padding:4px 6px; white-space:pre-wrap; word-break:break-all; color:var(--dsw-alias-label-primary); }
.sg-examples { margin:4px 0 0; padding-left:18px; color:var(--dsw-alias-label-secondary); }
.sg-examples li { margin:1px 0; }
.sg-input, .sg-select, .sg-textarea { font:inherit; font-size:12px; color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-base); border:1px solid var(--dsw-alias-border-l2); border-radius:6px; padding:5px 8px; min-height:28px; }
.sg-input { flex:1 1 160px; min-width:100px; }
.sg-select { flex:none; }
.sg-textarea { width:100%; min-height:54px; resize:vertical; font-family:ui-monospace, SFMono-Regular, Consolas, monospace; line-height:1.45; }
.sg-field-row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.sg-check { display:inline-flex; gap:5px; align-items:center; font-size:12px; color:var(--dsw-alias-label-secondary); cursor:pointer; white-space:nowrap; }
.sg-rule-card { border-top:1px solid var(--dsw-alias-border-l1); padding-top:10px; display:flex; flex-direction:column; gap:7px; }
.sg-rule-card:first-of-type { border-top:none; padding-top:0; }
.sg-rule-error { font-size:12px; color:var(--dsw-alias-state-error-primary); }
.sg-btn { font:inherit; font-size:12px; padding:5px 10px; border-radius:6px; border:1px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); cursor:pointer; }
.sg-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.sg-btn-primary { background:var(--dsw-alias-brand-primary); border-color:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); }
.sg-btn-primary:hover:not(:disabled) { background:var(--dsw-alias-brand-primary); filter:brightness(1.06); }
.sg-btn-danger { color:var(--dsw-alias-state-error-primary); }
.sg-actions { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.sg-banner { border-radius:8px; padding:8px 10px; font-size:12px; border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-1); }
.sg-banner[data-tone="error"] { border-color:var(--dsw-alias-state-error-primary); color:var(--dsw-alias-state-error-primary); }
.sg-banner[data-tone="ok"] { border-color:var(--dsw-alias-state-success-primary); color:var(--dsw-alias-state-success-primary); }
.sg-empty { margin:0; font-size:12px; color:var(--dsw-alias-label-secondary); }
`

    function newRuleId() {
      try {
        if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return 'r-' + globalThis.crypto.randomUUID()
      } catch { /* ignore */ }
      return 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
    }

    async function requestJson(url, init = {}) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15_000)
      try {
        const response = await fetch(url, {
          cache: 'no-store',
          ...init,
          signal: controller.signal,
          headers: { accept: 'application/json', ...(init.headers || {}) },
        })
        const body = await response.json().catch(() => undefined)
        return { ok: response.ok, status: response.status, body }
      } finally {
        clearTimeout(timer)
      }
    }

    function Switch({ checked, disabled, label, onChange }) {
      return h('button', {
        type: 'button', role: 'switch', className: 'sg-switch',
        'aria-checked': checked === true, 'aria-label': label,
        disabled: disabled === true, onClick: () => onChange(!checked),
      })
    }

    function validateRuleDraft(rule) {
      if (!rule || typeof rule.pattern !== 'string' || rule.pattern.trim() === '') return 'invalidRuleEmpty'
      if (rule.mode === 'regex') {
        if (rule.pattern.length > 500) return 'patternTooLong'
        if (/\(\s*[^)]*[+*][^)]*\)\s*[+*{]/.test(rule.pattern)) return 'invalidRuleNested'
        try {
          const re = new RegExp(rule.pattern, rule.caseSensitive === true ? 'u' : 'iu')
          if (re.test('')) return 'invalidRuleEmptyMatch'
        } catch (error) {
          return 'invalidRuleRegex:' + (error && error.message ? error.message : String(error))
        }
      } else if (rule.pattern.length > 200) {
        return 'patternTooLong'
      }
      return null
    }

    function ruleErrorText(t, code) {
      if (!code) return ''
      if (code.startsWith('invalidRuleRegex:')) return t('invalidRuleRegex') + code.slice('invalidRuleRegex:'.length)
      const text = t(code)
      return text && text !== code ? text : code
    }

    function draftFingerprint(flags) {
      return JSON.stringify({
        disabled: [...flags.disabled].sort(),
        rules: flags.rules.map((rule) => [rule.id, (rule.label || '').trim(), rule.mode, rule.pattern, rule.enabled !== false, rule.caseSensitive === true]),
      })
    }

    function adoptDraft(data) {
      return {
        disabled: Array.isArray(data.disabledCategories) ? [...data.disabledCategories] : [],
        rules: (Array.isArray(data.customRules) ? data.customRules : []).map((rule) => ({
          id: rule.id,
          label: rule.label || '',
          mode: rule.mode === 'regex' ? 'regex' : 'keyword',
          pattern: rule.pattern || '',
          enabled: rule.enabled !== false,
          caseSensitive: rule.caseSensitive === true,
        })),
      }
    }

    function SettingsForm({ t }) {
      const [phase, setPhase] = useState('loading')
      const [data, setData] = useState(null)
      const [draft, setDraft] = useState(null)
      const [busy, setBusy] = useState(false)
      const [banner, setBanner] = useState(null)
      const alive = useRef(true)
      useEffect(() => () => { alive.current = false }, [])

      const adopt = (payload) => {
        setData(payload)
        setDraft(adoptDraft(payload))
      }

      const load = async () => {
        setPhase('loading')
        setBanner(null)
        try {
          const response = await requestJson(API + '/settings')
          if (!response.ok || !response.body || response.body.ok !== true) throw new Error('HTTP ' + response.status)
          if (alive.current) {
            adopt(response.body)
            setPhase('ready')
          }
        } catch {
          if (alive.current) setPhase('error')
        }
      }
      useEffect(() => { load() }, [])

      if (phase === 'loading') return h('p', { className: 'sg-hint' }, t('settingsLoading'))
      if (phase === 'error' || data === null || draft === null) {
        return h('div', { className: 'sg-settings' },
          h('div', { className: 'sg-banner', 'data-tone': 'error', role: 'status' }, t('settingsLoadFailed')),
          h('div', { className: 'sg-actions' },
            h('button', { type: 'button', className: 'sg-btn', onClick: load }, t('settingsRetry'))))
      }

      const categories = Array.isArray(data.categories) ? data.categories : []
      const errors = draft.rules.map(validateRuleDraft)
      const hasErrors = errors.some(Boolean)
      const dirty = draftFingerprint(draft) !== draftFingerprint(adoptDraft(data))
      const customDisabled = draft.disabled.includes('custom')

      const toggleCategory = (id, on) => {
        setBanner(null)
        setDraft((prev) => ({
          ...prev,
          disabled: on ? prev.disabled.filter((item) => item !== id) : (prev.disabled.includes(id) ? prev.disabled : [...prev.disabled, id]),
        }))
      }
      const updateRule = (id, patch) => {
        setBanner(null)
        setDraft((prev) => ({ ...prev, rules: prev.rules.map((rule) => rule.id === id ? { ...rule, ...patch } : rule) }))
      }
      const addRule = () => {
        setBanner(null)
        setDraft((prev) => ({
          ...prev,
          rules: [...prev.rules, { id: newRuleId(), label: '', mode: 'keyword', pattern: '', enabled: true, caseSensitive: false }],
        }))
      }
      const deleteRule = (id) => {
        setBanner(null)
        setDraft((prev) => ({ ...prev, rules: prev.rules.filter((rule) => rule.id !== id) }))
      }
      const discard = () => {
        setDraft(adoptDraft(data))
        setBanner(null)
      }
      const save = async () => {
        if (busy || !dirty || hasErrors) return
        setBusy(true)
        setBanner(null)
        try {
          const response = await requestJson(API + '/settings', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              disabledCategories: draft.disabled,
              customRules: draft.rules.map((rule) => ({
                id: rule.id,
                label: (rule.label || '').trim(),
                mode: rule.mode,
                pattern: rule.pattern,
                enabled: rule.enabled !== false,
                caseSensitive: rule.caseSensitive === true,
              })),
            }),
          })
          if (response.ok && response.body && response.body.ok === true) {
            if (alive.current) {
              adopt(response.body)
              setBanner({ tone: 'ok', text: t('savedSettings') })
            }
          } else {
            const message = (response.body && (response.body.message || response.body.error)) || ('HTTP ' + response.status)
            if (alive.current) setBanner({ tone: 'error', text: t('saveFailed') + message })
          }
        } catch (error) {
          if (alive.current) setBanner({ tone: 'error', text: t('saveFailed') + (error && error.message ? error.message : String(error)) })
        } finally {
          if (alive.current) setBusy(false)
        }
      }

      const children = []
      children.push(h('p', { key: 'lead', className: 'sg-hint' }, t('settingsLead')))

      const builtin = h('section', { key: 'builtin', className: 'sg-section' },
        h('div', { className: 'sg-section-head' },
          h('h3', { className: 'sg-section-title' }, t('builtinRules'))),
        h('p', { className: 'sg-hint' }, t('builtinHint')),
        categories.map((category) => {
          const enabled = !draft.disabled.includes(category.id)
          return h('div', { key: category.id, className: 'sg-row' },
            h('div', { className: 'sg-row-head' },
              h(Switch, {
                checked: enabled, disabled: busy, label: fill(t('toggleCategory'), { name: category.label }),
                onChange: (on) => toggleCategory(category.id, on),
              }),
              h('span', { className: 'sg-label' }, category.label),
              h('span', { className: 'sg-hint' }, enabled ? '' : '（已关闭）')),
            h('details', { className: 'sg-details' },
              h('summary', null, t('viewRule')),
              h('p', { className: 'sg-hint' }, category.description),
              Array.isArray(category.examples) && category.examples.length > 0
                ? h('div', null,
                  h('span', { className: 'sg-hint' }, t('ruleExamples') + '：'),
                  h('ul', { className: 'sg-examples' }, category.examples.map((example, index) => h('li', { key: 'ex' + index }, h('code', null, example)))))
                : null,
              Array.isArray(category.patterns) && category.patterns.length > 0
                ? h('div', { className: 'sg-patterns' },
                  h('span', { className: 'sg-hint' }, t('rulePatterns')),
                  category.patterns.map((pattern, index) => h('code', { key: 'p' + index }, pattern)))
                : h('p', { className: 'sg-hint' }, t('ruleNone'))))
        }))
      children.push(builtin)

      const custom = h('section', { key: 'custom', className: 'sg-section' },
        h('div', { className: 'sg-section-head' },
          h('h3', { className: 'sg-section-title' }, t('customRules')),
          h('button', { type: 'button', className: 'sg-btn', disabled: busy, onClick: addRule }, t('addRule'))),
        h('p', { className: 'sg-hint' }, t('customHint')),
        customDisabled ? h('p', { className: 'sg-rule-error' }, t('customDisabledHint')) : null,
        draft.rules.length === 0 ? h('p', { className: 'sg-empty' }, t('noCustomRules')) : null,
        draft.rules.map((rule, index) => {
          const error = errors[index]
          const ruleName = rule.label || ('#' + (index + 1))
          return h('div', { key: rule.id, className: 'sg-rule-card' },
            h('div', { className: 'sg-field-row' },
              h(Switch, {
                checked: rule.enabled !== false, disabled: busy, label: fill(t('toggleCategory'), { name: ruleName }),
                onChange: (on) => updateRule(rule.id, { enabled: on }),
              }),
              h('input', {
                className: 'sg-input', value: rule.label, placeholder: t('ruleLabelPlaceholder'),
                'aria-label': t('ruleLabel'), maxLength: 60, disabled: busy,
                onChange: (event) => updateRule(rule.id, { label: event.target.value }),
              }),
              h('select', {
                className: 'sg-select', 'aria-label': t('ruleMode'), value: rule.mode, disabled: busy,
                onChange: (event) => updateRule(rule.id, { mode: event.target.value === 'regex' ? 'regex' : 'keyword' }),
              },
                h('option', { value: 'keyword' }, t('modeKeyword')),
                h('option', { value: 'regex' }, t('modeRegex'))),
              h('label', { className: 'sg-check' },
                h('input', {
                  type: 'checkbox', checked: rule.caseSensitive === true, disabled: busy,
                  onChange: (event) => updateRule(rule.id, { caseSensitive: event.target.checked }),
                }),
                t('caseSensitive')),
              h('button', {
                type: 'button', className: 'sg-btn sg-btn-danger', disabled: busy,
                onClick: () => deleteRule(rule.id),
              }, t('deleteRule'))),
            h('textarea', {
              className: 'sg-textarea', rows: 2, value: rule.pattern, spellCheck: false, disabled: busy,
              placeholder: rule.mode === 'regex' ? t('regexPlaceholder') : t('keywordPlaceholder'),
              'aria-label': t('rulePattern'),
              onChange: (event) => updateRule(rule.id, { pattern: event.target.value }),
            }),
            error ? h('div', { className: 'sg-rule-error', role: 'alert' }, ruleErrorText(t, error)) : null)
        }))
      children.push(custom)

      if (banner) children.push(h('div', { key: 'banner', className: 'sg-banner', 'data-tone': banner.tone, role: 'status' }, banner.text))
      children.push(h('div', { key: 'actions', className: 'sg-actions' },
        h('button', {
          type: 'button', className: 'sg-btn sg-btn-primary',
          disabled: busy || !dirty || hasErrors, onClick: save,
        }, busy ? t('savingSettings') : t('saveSettings')),
        h('button', { type: 'button', className: 'sg-btn', disabled: busy || !dirty, onClick: discard }, t('discardChanges')),
        h('button', { type: 'button', className: 'sg-btn', disabled: busy, onClick: load }, t('reloadSettings'))))
      children.push(h('p', { key: 'foot', className: 'sg-hint' }, t('settingsFootnote')))
      return h('div', { className: 'sg-settings' }, children)
    }

    function SensitiveGuardSettings(props) {
      if (props.view === 'summary') return props.t('settingsSummary')
      return h(SettingsForm, { t: props.t })
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'sensitive-guard: dictionaries')
      ctx.effect(() => {
        const tag = document.createElement('style')
        tag.dataset.plugin = 'sensitive-guard'
        tag.textContent = SETTINGS_CSS
        document.head.appendChild(tag)
        return () => tag.remove()
      }, 'sensitive-guard: settings styles')

      const getConversation = () => {
        try { return ctx.get('conversation') } catch { return undefined }
      }

      const resolveAttachments = (ids) => {
        if (!Array.isArray(ids) || ids.length === 0) return []
        const controller = getConversation()
        if (controller === undefined || controller === null || typeof controller.resolveDraftAttachments !== 'function') return null
        try {
          const list = controller.resolveDraftAttachments(ids)
          return Array.isArray(list) ? list : null
        } catch { return null }
      }

      const fileDisplayName = (attachment) => {
        const file = attachment && attachment.file
        const name = file && typeof file.name === 'string' && file.name.trim() ? file.name : ''
        return name || (attachment && attachment.kind === 'image' ? '图片' : '文件')
      }

      function SensitiveGuardDock(props) {
        const { t, useInput, sessionId } = props
        const input = useInput(s => s)

        const inputRef = useRef(input)
        inputRef.current = input
        const scanningRef = useRef(new Set())
        const scanControllersRef = useRef(new Map())
        const refScanningRef = useRef(new Set())
        const refControllersRef = useRef(new Map())
        const abortTextRef = useRef(null)
        const textSeqRef = useRef(0)

        const [textState, setTextState] = useState({ status: 'idle', findings: [] })
        const [attResults, setAttResults] = useState({})
        const [refResults, setRefResults] = useState({})

        const attachmentKey = input.attachmentIds.join(',')
        const fileRefs = collectFileReferences(input.occurrences)
        const referenceKey = fileRefs.map((ref) => ref.key).join('\n')

        // ---------- 文字草稿实时检查（只读、只提醒） ----------
        useEffect(() => {
          const text = input.draft
          if (text.trim() === '') {
            if (abortTextRef.current) { try { abortTextRef.current.abort() } catch { /* ignore */ } abortTextRef.current = null }
            textSeqRef.current += 1
            setTextState({ status: 'idle', findings: [] })
            return undefined
          }
          const seq = ++textSeqRef.current
          setTextState((prev) => ({ status: 'scanning', findings: prev && prev.findings ? prev.findings : [] }))
          const timer = setTimeout(async () => {
            if (abortTextRef.current) { try { abortTextRef.current.abort() } catch { /* ignore */ } }
            const controller = new AbortController()
            abortTextRef.current = controller
            try {
              const response = await fetch(API + '/scan-text', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ text }),
                signal: controller.signal,
                cache: 'no-store',
              })
              if (!response.ok) throw new Error('scan-text status ' + response.status)
              const data = await response.json()
              if (seq !== textSeqRef.current) return
              if (!data || data.ok !== true || !Array.isArray(data.findings)) throw new Error('scan-text bad response')
              setTextState({ status: 'done', findings: data.findings })
            } catch (error) {
              if (controller.signal.aborted || seq !== textSeqRef.current) return
              setTextState({ status: 'error', findings: [] })
            } finally {
              if (abortTextRef.current === controller) abortTextRef.current = null
            }
          }, TEXT_DEBOUNCE_MS)
          return () => clearTimeout(timer)
        }, [input.draft])

        useEffect(() => () => {
          if (abortTextRef.current) { try { abortTextRef.current.abort() } catch { /* ignore */ } }
        }, [])

        // ---------- 草稿附件检查：拿到浏览器 File 后发给本机 Host 路由 ----------
        useEffect(() => {
          const ids = inputRef.current.attachmentIds
          const list = resolveAttachments(ids)
          setAttResults((prev) => {
            const next = {}
            for (const id of ids) {
              if (prev[id]) { next[id] = prev[id]; continue }
              const descriptor = list ? list.find((item) => item.id === id) : undefined
              next[id] = descriptor
                ? { status: 'pending', name: fileDisplayName(descriptor), kind: descriptor.kind }
                : { status: 'unavailable', name: '', kind: 'file' }
            }
            return next
          })
        }, [attachmentKey])

        useEffect(() => {
          let targetId
          let entry
          for (const id of inputRef.current.attachmentIds) {
            const candidate = attResults[id]
            if (candidate && candidate.status === 'pending' && !scanningRef.current.has(id)) {
              targetId = id
              entry = candidate
              break
            }
          }
          if (targetId === undefined) return undefined
          const list = resolveAttachments(inputRef.current.attachmentIds)
          const descriptor = list ? list.find((item) => item.id === targetId) : undefined
          if (!descriptor) {
            setAttResults((prev) => prev[targetId] ? { ...prev, [targetId]: { ...prev[targetId], status: 'unavailable' } } : prev)
            return undefined
          }
          scanningRef.current.add(targetId)
          setAttResults((prev) => prev[targetId] ? { ...prev, [targetId]: { ...prev[targetId], status: 'scanning' } } : prev)
          const controller = new AbortController()
          scanControllersRef.current.set(targetId, controller)
          ;(async () => {
            let result
            try {
              const kind = descriptor.kind === 'image' ? 'image' : 'file'
              const name = fileDisplayName(descriptor)
              const file = descriptor.file
              const query = '?name=' + encodeURIComponent(name) + '&type=' + encodeURIComponent(file.type || '') + '&kind=' + kind
              const response = await fetch(API + '/scan-attachment' + query, {
                method: 'POST',
                headers: file.type ? { 'content-type': file.type } : undefined,
                body: file,
                signal: controller.signal,
                cache: 'no-store',
              })
              if (!response.ok) throw new Error('scan-attachment status ' + response.status)
              const data = await response.json()
              if (data && data.ok === true) {
                result = { status: 'done', findings: Array.isArray(data.findings) ? data.findings : [], error: null, meta: data.meta }
              } else {
                result = { status: 'failed', findings: [], error: (data && data.error) || 'scan_failed', detail: data && data.detail }
              }
            } catch (error) {
              if (controller.signal.aborted) result = null
              else result = { status: 'failed', findings: [], error: 'scan_failed' }
            } finally {
              scanningRef.current.delete(targetId)
              scanControllersRef.current.delete(targetId)
            }
            if (!result) return
            if (!inputRef.current.attachmentIds.includes(targetId)) return
            setAttResults((prev) => {
              if (!prev[targetId]) return prev
              return { ...prev, [targetId]: { ...prev[targetId], ...result } }
            })
          })()
        }, [attResults, attachmentKey])

        // ---------- @文件引用（Desktop 选择/拖放本地文件时进入草稿的引用）检查 ----------
        useEffect(() => {
          const refs = collectFileReferences(inputRef.current.occurrences)
          setRefResults((prev) => {
            const next = {}
            for (const ref of refs) {
              next[ref.key] = prev[ref.key] || { status: 'pending', name: ref.name, kind: 'file', path: ref.path }
            }
            return next
          })
        }, [referenceKey])

        useEffect(() => {
          let target
          for (const ref of collectFileReferences(inputRef.current.occurrences)) {
            const current = refResults[ref.key]
            if (current && current.status === 'pending' && !refScanningRef.current.has(ref.key)) {
              target = ref
              break
            }
          }
          if (!target) return undefined
          refScanningRef.current.add(target.key)
          setRefResults((prev) => prev[target.key] ? { ...prev, [target.key]: { ...prev[target.key], status: 'scanning' } } : prev)
          const controller = new AbortController()
          refControllersRef.current.set(target.key, controller)
          ;(async () => {
            let result
            try {
              const response = await fetch(API + '/scan-path', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ path: target.path }),
                signal: controller.signal,
                cache: 'no-store',
              })
              if (!response.ok) throw new Error('scan-path status ' + response.status)
              const data = await response.json()
              if (data && data.ok === true) {
                result = {
                  status: 'done',
                  findings: Array.isArray(data.findings) ? data.findings : [],
                  error: null,
                  meta: data.meta,
                  kind: data.kind === 'image' ? 'image' : 'file',
                  name: data.name || target.name,
                }
              } else {
                result = {
                  status: 'failed',
                  findings: [],
                  error: (data && data.error) || 'scan_failed',
                  detail: data && data.detail,
                  kind: data && data.kind === 'image' ? 'image' : 'file',
                  name: (data && data.name) || target.name,
                }
              }
            } catch (error) {
              if (controller.signal.aborted) result = null
              else result = { status: 'failed', findings: [], error: 'scan_failed', name: target.name }
            } finally {
              refScanningRef.current.delete(target.key)
              refControllersRef.current.delete(target.key)
            }
            if (!result) return
            if (!collectFileReferences(inputRef.current.occurrences).some((ref) => ref.key === target.key)) return
            setRefResults((prev) => prev[target.key] ? { ...prev, [target.key]: { ...prev[target.key], ...result } } : prev)
          })()
          return undefined
        }, [refResults, referenceKey])

        useEffect(() => () => {
          for (const controller of scanControllersRef.current.values()) {
            try { controller.abort() } catch { /* ignore */ }
          }
          for (const controller of refControllersRef.current.values()) {
            try { controller.abort() } catch { /* ignore */ }
          }
          scanControllersRef.current.clear()
          refControllersRef.current.clear()
          scanningRef.current.clear()
          refScanningRef.current.clear()
        }, [])

        useEffect(() => {
          for (const controller of scanControllersRef.current.values()) {
            try { controller.abort() } catch { /* ignore */ }
          }
          for (const controller of refControllersRef.current.values()) {
            try { controller.abort() } catch { /* ignore */ }
          }
          scanControllersRef.current.clear()
          refControllersRef.current.clear()
          scanningRef.current.clear()
          refScanningRef.current.clear()
          setTextState({ status: 'idle', findings: [] })
          setAttResults({})
          setRefResults({})
        }, [sessionId])

        const attachmentSources = input.attachmentIds.map((id) => ({
          key: 'att:' + id,
          id,
          ...(attResults[id] || { status: 'pending', kind: 'file', name: '' }),
        }))
        const referenceSources = fileRefs.map((ref) => ({
          key: 'ref:' + ref.key,
          path: ref.path,
          ...(refResults[ref.key] || { status: 'pending', kind: 'file', name: ref.name }),
        }))
        const sources = [...attachmentSources, ...referenceSources]
        const pendingAttachments = sources.filter((item) => item.status === 'pending' || item.status === 'scanning')
        const textFindings = textState.findings || []
        const attachmentFindings = sources.reduce((total, item) => total + (Array.isArray(item.findings) ? item.findings.length : 0), 0)
        const totalFindings = textFindings.length + attachmentFindings
        const failedAttachments = sources.filter((item) => item.status === 'failed')
        const unavailableAttachments = sources.filter((item) => item.status === 'unavailable')
        const hasContent = input.draft.trim() !== '' || input.attachmentIds.length > 0
        const scanning = textState.status === 'scanning' || pendingAttachments.length > 0

        if (!hasContent) return null

        const children = []

        if (hasContent) {
          const cardChildren = []
          if (totalFindings > 0) {
            cardChildren.push(h('div', { key: 'header', style: styles.header },
              h('div', { style: styles.title, role: 'status', 'aria-live': 'polite' }, fill(t('foundTitle'), { count: totalFindings }))))
            if (textFindings.length > 0) {
              cardChildren.push(h(SourceBlock, {
                key: 'text', t,
                source: { kind: 'text', name: null, ok: true, findings: textFindings },
              }))
            }
            sources.forEach((item, index) => {
              if ((Array.isArray(item.findings) && item.findings.length > 0) || item.status === 'failed') {
                cardChildren.push(h(SourceBlock, {
                  key: item.key + index, t,
                  source: {
                    kind: item.kind === 'image' ? 'image' : 'file',
                    name: item.name,
                    ok: item.status !== 'failed',
                    findings: Array.isArray(item.findings) ? item.findings : [],
                    error: item.error,
                  },
                }))
              }
            })
            cardChildren.push(h('div', { key: 'note', style: styles.note }, t('localOnly')))
            cardChildren.push(h('div', { key: 'foot', style: styles.note }, t('footnote')))
            children.push(h('div', { key: 'live', style: styles.card }, cardChildren))
          }

          if (failedAttachments.length > 0) {
            const rows = failedAttachments.map((item, index) => h('div', { key: 'e' + item.key + index, style: styles.row },
              h('span', { style: styles.errorBullet, 'aria-hidden': true }, '•'),
              h('span', { style: styles.error }, (item.name ? item.name + '：' : '') + errorText(t, item.error))))
            children.push(h('div', { key: 'failed', style: styles.card, role: 'status' },
              h('div', { style: styles.error }, t('failedTitle')),
              rows))
          }

          if (unavailableAttachments.length > 0) {
            children.push(h('div', { key: 'unavail', style: styles.subtle }, t('attachUnavailable')))
          }

          if (scanning) {
            const doneCount = sources.filter((item) => item.status === 'done' || item.status === 'failed').length
            const scanningText = sources.length > 0
              ? t('checking') + (pendingAttachments.length > 0 ? ' ' + fill(t('scanningCount'), { done: doneCount, total: sources.length }) : '')
              : t('checking')
            children.push(h('div', { key: 'scanning', style: styles.subtle, role: 'status' }, scanningText))
          } else if (totalFindings === 0 && failedAttachments.length === 0 && unavailableAttachments.length === 0 && textState.status !== 'error') {
            const cleanText = sources.length > 0
              ? t('clean') + ' · ' + sources.map((item) => item.name || '').filter(Boolean).join('、')
              : t('clean')
            children.push(h('div', { key: 'clean', style: styles.clean, role: 'status' }, '✓ ' + cleanText))
          }

          if (textState.status === 'error') {
            children.push(h('div', { key: 'texterr', style: styles.warning, role: 'status' }, t('textScanFailed')))
          }
        }

        return h('div', { style: styles.root }, children)
      }

      ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'sensitive-guard',
        order: 25,
        locale: NS,
      }, SensitiveGuardDock))
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: 'dsh-sensitive-info-guard',
        locale: NS,
      }, SensitiveGuardSettings))
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
