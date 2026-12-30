# 敏感信息卫士（Sensitive Guard）

面向 DeepSeek Harness（DSH）的本地输入时提醒插件：在你输入、贴入或附加内容时，把草稿里可能敏感的信息列在输入框上方，提醒你自行脱敏。**只提醒，不改写，不阻止发送。**

## 环境依赖（先看这里）

这是一个 **Windows + DSH Desktop 0.4.0-rc.1** 的本地插件，依赖较强：

| 依赖 | 用途 / 不满足时的表现 |
|---|---|
| **DSH `0.4.0-rc.1`**（`engines.dsh: ^0.4.0-rc.1`，Windows Desktop） | 使用 DSH 0.4 的客户端槽位、`plugins.bundle.config` 设置页槽位、`conversation.resolveDraftAttachments` 内部方法、Desktop `@文件引用` 结构与 Host owner 路由。只在这个版本上实测；**其他 DSH 版本（包括未来升级）可能需要适配**。 |
| **Windows**（仅 `win32`） | 使用 Windows PowerShell 5.1、`Windows.Media.Ocr`、`Windows.Data.Pdf`。**macOS / Linux 不支持**。 |
| **Windows PowerShell 5.1**（系统自带） | 图片 OCR 和 PDF 页面 OCR。PowerShell 7（pwsh）不能替代它。 |
| **Windows 中文 OCR 语言包 `zh-Hans-CN`** | 识别中文图片文字。系统若没装该语言包，图片 OCR 失败，面板显示“无法检查”，不会阻止发送。 |
| **DSH 随附的 Python 运行时**（通常位于 `%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`，或 `DSH_HOME` 下同路径；含 `pypdf`、`python-docx`、`openpyxl`、`python-pptx`） | 抽取 Office/PDF 文本及内嵌图片、PDF OCR。找不到运行时或库时，这些文件会显示“无法检查”；**纯文字提醒、文本类文件和图片 OCR 不依赖 Python**。不会使用 PATH 上的系统 Python/pip，也不联网安装。 |
| **插件目录可写** | 设置页把规则开关与自定义规则保存在本插件目录下的 `data/settings.json`；只读安装目录会导致保存设置失败。 |

不依赖（不需要安装）：第三方 npm 包、Tesseract、Microsoft Office/LibreOffice、联网服务或 API Key。文字规则完全由插件自身 JS 实现。

## 使用限制

- **只在输入时提醒**：不检查发送后的消息，不监听 `agent/pre-step`，不拦截、不改写、不恢复草稿，也不会把结果写入会话日志。消息发出去以后如何被使用，由 DSH 自身流程决定。
- **不是完整的防泄漏（DLP）方案**：基于规则与 OCR，可能漏报、误报。不要把它当作发送敏感信息的唯一保障。
- **姓名识别是启发式的**：识别 `姓名：张三`、`患者李四`、`联系人：王小明`、`我叫欧阳娜娜`、`我是 John Smith` 等带称呼/标签/自报写法，以及 Excel 中整格只有 2–4 字中文姓名的单元格；不猜测普通聊天句子中无上下文的孤立姓名。依赖常见单姓/复姓表和非人名过滤，可能漏报或误报。
- **医院名称、详细地址是启发式规则**：只到省/市/区/县/街道等区域级的不提示；具体门牌/楼栋/单元/室等会提示，个人手写或非标准地址可能漏检。
- **OCR 限制**：Windows OCR 受字号、清晰度、旋转、字体影响（18px 小字和模糊图片会明显漏检或认错字）；OCR 没有置信度，提醒只供参考。
- **文件支持**：
  - 图片：PNG/JPG/WebP/GIF/BMP/TIFF。
  - 文本类：txt/md/csv/tsv/json/jsonl/xml/html/日志/yaml/ini/conf/常见代码与配置文件，按 UTF-8 / UTF-16 / GB18030 解码。
  - Office：docx / xlsx / xlsm / pptx（正文、表格、页眉页脚、批注、讲者备注、图表/图示文本、缓存公式值、内嵌图片 OCR）。
  - PDF：文本层抽取；含图片的 PDF 会本地渲染整页后 OCR。
  - 不支持或无法完整检查的类型（旧 `.doc/.xls/.ppt`、压缩包、无法 OCR 的嵌入对象、PDF 内嵌附件、超过 30MB 的附件等）会提示“无法检查/不支持/失败”，**不会阻止发送**。
- **Desktop 的 `@文件路径` 引用**：仅解析本地盘符绝对路径（`@D:\...` 或 `@"D:\...` 含空格写法）；相对路径或 UNC/网络共享路径不读取。
- **设置页自定义正则**：只填表达式本身（不要带 `/ /`），保存时校验非法正则、可匹配空字符串、内容过长和简单嵌套量词；复杂正则仍可能拖慢扫描，请自行控制。
- **已实测与未验证范围**：仅在当前 Windows 机器、DSH Desktop 0.4.0-rc.1 上验证；未测试 macOS/Linux、其他 DSH 版本、远程/浏览器端部署。设置页只保存类别开关和自定义规则；内置规则源码只读，不能从页面直接编辑。
- 插件**不会**检查或处理的：手写/扫描件中的图形、图片里的非文字敏感内容、加密文件内容、人名/机构名/地址的语义推断、发送后的外部系统行为。

## 功能

- **输入时提醒面板**：草稿文字、已添加的图片/文件，以及 Desktop 的 `@文件引用` 命中敏感信息时，在输入框上方按“文字 / 图片 / 文件”分组列出：类别、掩码后的片段和位置（第几行第几字；文件内为段落、单元格、幻灯片、页码或 OCR 行）。
- **全部本机处理**：文字规则在本地运行；图片用 Windows 自带 OCR；文件用 DSH 自带的 Python 抽取。Host 只注册仅 owner 可访问的同源本机路由 `scan-text`、`scan-attachment`、`scan-path`、`settings`，不发起任何外部网络请求、不做遥测。
- **掩码显示**：姓名显示为姓氏 + `*`；身份证、手机号、银行卡、邮箱、密钥做中间掩码；医院名称与详细地址保留原文便于定位。面板不回传原始敏感数字/密钥。
- **设置页**（插件 → 敏感信息卫士）：内置类别开关；展开查看规则说明、示例和正则源码；新增/编辑/删除/启停自定义关键词或正则规则。保存后立即对后续扫描生效。
- **独立本地检查器**（可选，手动运行，与插件共用规则/OCR/抽取代码）：在添加文件前先检查本地文件或一段文字。

## 安装

- 前提：Windows 10/11 和 **DSH Desktop 0.4.0-rc.1**（需要上述 PowerShell OCR、中文 OCR 语言包和 DSH 自带 Python；纯文字提醒最轻量）。
- **npm 安装**：在 DSH 的 **插件（Plugins）→ 添加插件（Add plugin）** 中输入包名 `dsh-sensitive-info-guard` 并启用；或先下载/安装该 npm 包，再把包目录作为本地插件添加。
- **本地目录安装**：下载本仓库，在 **插件（Plugins）→ 添加插件（Add plugin）** 中选择包含 `package.json` 的目录（或使用自己的插件安装方式指向该目录），安装并启用。
- 启用后，在输入框上方会看到“敏感信息卫士”提醒；在 **插件 → 敏感信息卫士** 页面中可开关规则、查看规则内容和维护自定义规则。
- 分享给他人时请连同整个插件目录；若不想继承你的设置，不要包含 `data/settings.json`。`tests/` 不是运行必需。
- GitHub 仓库：<https://github.com/xxzz123456/dsh-sensitive-info-guard>

## 检查范围

| 类别 | 说明 |
|---|---|
| 姓名 | 见上方“姓名识别是启发式的”；另支持表格中纯姓名单元格。 |
| 身份证号 | 18 位（校验位验证）与 15 位旧号。 |
| 手机号/座机 | 大陆手机号（支持空格、连字符、+86）与常见座机。 |
| 银行卡号 | 16–19 位、通过 Luhn 校验的银行卡号。 |
| 邮箱地址 | 标准邮箱格式。 |
| 密钥/口令 | `sk-`、`AKIA`、`ghp_`、`Bearer`、JWT、私钥块、“密码/口令/API key：…”等。 |
| 医院名称 | 以 医院/卫生院/妇幼保健院/诊所/门诊部/医疗中心 等结尾的具体机构名，以及英文 Hospital/Medical Center 等。 |
| 详细地址 | 带街道/门牌/小区/楼栋/单元/室等细节的地址；区域级不提示。 |
| 自定义规则 | 设置页里维护的关键词或正则规则，以及配置 `extraTerms` 中的额外词。 |

## 设置与配置

- 设置页保存内容位于本插件目录 `data/settings.json`（首次保存时创建）。删除该文件可恢复默认：全部类别开启、无自定义规则。
- `cordis.patch.yml` 里还可配置：

```yaml
config:
  maxAttachmentBytes: 31457280   # 单附件字节上限，超过则“无法检查”
  scanTimeoutMs: 90000           # 单次扫描总超时
  extraTerms: []                 # 额外敏感词，如内部项目代号（受“自定义规则”总开关控制）
```

- 内置规则源码位于 `lib/rules.js`；日常增删请用设置页，保存后即时生效。

## 独立本地检查器

```powershell
cd <插件所在目录>
node tools\check-sensitive.mjs <文件或图片> [更多文件...]
node tools\check-sensitive.mjs --text "一段文字"
```

也可以把文件拖到 `check-sensitive.cmd` 上。退出码 0=未发现，1=发现或无法检查。该工具不会发送任何内容。

## 文件结构

- `index.js`：Host 插件——本地 owner 路由（扫描与设置），无发送时钩子。
- `client.js`：Client 插件——输入时提醒面板、草稿附件与 `@文件引用` 扫描、设置页。
- `lib/rules.js`：纯函数敏感规则引擎（含姓名规则与自定义规则执行）。
- `lib/scanner.js`：文本/图片/文件扫描编排与缓存。
- `lib/media.js`：本地 OCR / 文档抽取子进程桥。
- `lib/helpers/winocr.ps1`、`pdfocr.ps1`、`extract_documents.py`：本地 OCR 与文档文本抽取脚本。
- `tools/check-sensitive.mjs`、`check-sensitive.cmd`：独立本地检查器。
- `locale/`、`icon.svg`、`cordis.patch.yml`：bundle 与插件页展示信息。
- `tests/`：开发用测试与合成样例（不随 npm 包发布）。
- `data/settings.json`：设置页保存的用户设置（本地生成，不随包发布）。

## 验证

- 本地单元/集成测试覆盖规则、Host 路由、设置接口；请在有相应依赖的 Windows 环境下运行：

```powershell
node tests\rules.test.mjs
node tests\host.test.mjs
node tests\settings.test.mjs
```

- 实际界面提醒、设置页交互与各文件类型的识别效果请在目标 DSH 安装中按上面的依赖条件验证；OCR 与启发式规则的效果会随内容变化。

## License

MIT
