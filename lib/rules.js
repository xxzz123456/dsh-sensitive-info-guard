/**
 * 本地敏感信息规则引擎（纯函数，无网络、无文件访问）。
 *
 * 只负责找到并描述命中项，不修改原文。所有输出都只在本机使用。
 */

export const CATEGORY_LABELS = {
  'id-card': '身份证号',
  'phone': '手机号/座机',
  'bank-card': '银行卡号',
  'email': '邮箱地址',
  'secret': '密钥/口令',
  'name': '姓名',
  'hospital': '医院名称',
  'address': '详细地址',
  'custom': '自定义敏感词',
};

/** 数字和字母组成的隐私值只显示首尾，避免提醒本身成为二次泄露。 */
function maskValue(category, match) {
  const compact = match.replace(/\s+/g, '');
  switch (category) {
    case 'id-card':
      return compact.length >= 8 ? `${compact.slice(0, 3)}${'*'.repeat(8)}${compact.slice(-2)}` : '***';
    case 'phone': {
      if (compact.length >= 7) return `${compact.slice(0, 3)}****${compact.slice(-4)}`;
      return '***';
    }
    case 'bank-card':
      return compact.length >= 8 ? `${compact.slice(0, 4)} **** **** ${compact.slice(-4)}` : '****';
    case 'email': {
      const at = match.lastIndexOf('@');
      if (at > 0) return `${match.slice(0, Math.min(2, at))}***@${match.slice(at + 1)}`;
      return '***';
    }
    case 'secret': {
      if (/BEGIN [A-Z ]*PRIVATE KEY/.test(match)) return '私钥内容（已隐藏）';
      const head = match.slice(0, Math.min(4, match.length));
      return `${head}••••••（已隐藏）`;
    }
    case 'name': {
      const compactName = Array.from(match.replace(/\s+/g, ''));
      if (compactName.length <= 1) return '***';
      return `${compactName[0]}${'*'.repeat(Math.max(1, compactName.length - 1))}`;
    }
    case 'address':
      return match.length > 80 ? `${match.slice(0, 80)}…` : match;
    case 'hospital':
    case 'custom':
    default:
      return match.length > 80 ? `${match.slice(0, 80)}…` : match;
  }
}

function lineColumn(text, index) {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

function isAsciiWordChar(ch) {
  return /[A-Za-z0-9_]/.test(ch);
}

/* ------------------------------------------------------------------ */
/* 身份证 / 手机号 / 银行卡 / 邮箱                                      */
/* ------------------------------------------------------------------ */

const ID18_RE = /(?<![0-9A-Za-z])[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx](?![0-9A-Za-z])/g;
const ID15_RE = /(?<![0-9A-Za-z])[1-9]\d{5}\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}(?![0-9A-Za-z])/g;
const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
const ID_CHECK = '10X98765432';

function validId18(value) {
  const sum = ID_WEIGHTS.reduce((total, weight, index) => total + Number(value[index]) * weight, 0);
  return ID_CHECK[sum % 11] === value[17].toUpperCase();
}

const PHONE_RE = /(?<![0-9A-Za-z])(?:\+?86[-\s]?)?1[3-9]\d(?:[-\s]?\d{4}){2}(?![0-9A-Za-z])/g;
const LANDLINE_RE = /(?<![0-9A-Za-z])0\d{2,3}[-\s]\d{7,8}(?![0-9A-Za-z])/g;
const BANK_RE = /(?<![0-9A-Za-z])(?:\d[ -]?){15,18}\d(?![0-9A-Za-z])/g;
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z]{2,24})+(?![A-Za-z0-9-])/g;

function luhnValid(digits) {
  let sum = 0;
  let doubleIt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (doubleIt) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    doubleIt = !doubleIt;
  }
  return sum % 10 === 0;
}

/* ------------------------------------------------------------------ */
/* 密钥 / 口令                                                         */
/* ------------------------------------------------------------------ */

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]{20,}?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /(?<![A-Za-z0-9_])(?:sk|pk|rk)-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9_])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9])/g,
  /(?<![A-Za-z0-9_])AIza[0-9A-Za-z\-_]{30,}(?![A-Za-z0-9])/g,
  /(?<![A-Za-z0-9_])(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /(?<![A-Za-z0-9_])github_pat_[A-Za-z0-9_]{20,}/g,
  /(?<![A-Za-z0-9_])xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /(?<![A-Za-z0-9_])(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /(?<![A-Za-z0-9_])glpat-[A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9])Bearer\s+[A-Za-z0-9._~+/=-]{16,}/g,
];

const SECRET_LABEL_RE = /(?:密码|口令|密钥|秘钥|私钥|api[\s_-]?key|access[\s_-]?key|secret[\s_-]?key|client[\s_-]?secret|password|passwd|pwd|token)\s*(?:是|为|[:：=])?\s*["']?([!-~]{6,})/gi;

function looksLikeSecretValue(value) {
  if (value.length < 6) return false;
  // 纯中文/常见英文单词不算口令，避免把“密码是我的生日”之类整句当密钥。
  if (/^[a-z]+$/i.test(value) && value.length < 10) return false;
  return /[A-Za-z0-9]/.test(value) && /[A-Za-z0-9!@#$%^&*()_+\-=[\]{};:'"\\|,.<>/?`~]/.test(value);
}

/* ------------------------------------------------------------------ */
/* 姓名（仅识别带称呼/标签的写法，避免把普通词语当姓名）                  */
/* ------------------------------------------------------------------ */

const SINGLE_SURNAMES = new Set(
  '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊於惠甄麴家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰从鄂索咸籍赖卓蔺屠蒙池乔阴胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍却璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷訾辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公肖付闫覃涂'.split(''),
)
const COMPOUND_SURNAMES = [
  '欧阳', '太史', '端木', '上官', '司马', '东方', '独孤', '南宫', '万俟', '闻人', '夏侯', '诸葛',
  '尉迟', '公羊', '赫连', '澹台', '皇甫', '宗政', '濮阳', '公冶', '太叔', '申屠', '公孙', '慕容',
  '仲孙', '钟离', '长孙', '宇文', '司徒', '鲜于', '司空', '闾丘', '子车', '亓官', '司寇', '巫马',
  '公西', '颛孙', '壤驷', '公良', '漆雕', '乐正', '宰父', '谷梁', '拓跋', '夹谷', '轩辕', '令狐',
  '段干', '百里', '呼延', '东郭', '南门', '羊舌', '微生', '公户', '公玉', '公仪', '梁丘', '公仲',
  '公上', '公门', '公山', '公坚', '左丘', '公伯', '西门', '公祖', '第五', '公乘', '贯丘', '公皙',
  '南荣', '东里', '东宫', '仲长', '子书', '子桑', '即墨', '达奚', '褚师',
]
const NAME_NON_NAMES = new Set([
  '姓名', '名字', '本人', '患者', '病人', '患儿', '家属', '医生', '医师', '护士', '药师', '作者', '编辑', '翻译',
  '联系人', '收件人', '收货人', '申请人', '负责人', '经办人', '审核人', '记录人', '陪诊人', '监护人', '代理人',
  '委托人', '当事人', '用户', '会员', '客户', '员工', '职工', '学生', '家长', '签字', '签名', '签收人', '付款人',
  '收款人', '持卡人', '开户人', '户名', '账户名', '主治医师', '简介', '说明', '声明', '名称', '内容', '信息',
  '编号', '时间', '日期', '性别', '年龄', '电话', '地址', '科室', '床号', '诊断', '主诉', '病史', '过敏史',
  '建议', '意见', '结果', '报告', '结论', '备注', '情况', '问题', '方案', '计划', '工作', '学习', '生活',
  '健康', '医院', '诊所', '人员', '单位', '部门', '公司', '学校', '社区', '家庭', '成员', '关系', '联系',
  '方式', '号码', '证件', '类型', '状态', '描述', '原因', '目的', '方法', '过程', '总结', '分析', '数据',
  '记录', '文档', '文件', '图片', '附件', '标题', '正文', '全科', '内科', '外科', '儿科', '妇科', '产科',
  '骨科', '眼科', '口腔科', '皮肤科', '中医科', '急诊科', '门诊部', '住院部', '高血压', '糖尿病', '冠心病',
  '发热', '咳嗽', '头痛', '头晕', '胸闷', '腹痛', '恶心', '呕吐', '乏力', '过敏', '贫血', '感染', '炎症',
  '骨折', '肿瘤', '癌症', '复查', '随访', '住院', '出院', '门诊', '急诊', '手术', '化疗', '放疗', '检查',
  '治疗', '观察', '正常', '异常', '高热', '低热', '男性', '女性', '不详', '未知', '保密', '匿名', '介绍',
  '详情', '资料', '示例', '例子', '测试',
  '程序员', '技术员', '管理员', '操作员', '护理员', '研究员', '记录员', '收费员', '挂号员',
])
const NAME_BAD_SUFFIX = /(?:病|症|炎|痛|热|咳|癌|瘤|药|术|查|验|压|糖|脂|率|量|度|性|期|型|染|肿|感|员)$/
const NAME_LABELS = '(?:患者姓名|病人姓名|患儿姓名|联系人姓名|收件人姓名|收货人姓名|申请人姓名|就诊人|患者|病人|患儿|联系人|收件人|收货人|寄件人|发件人|申请人|提交人|报告人|负责人|经办人|审核人|记录人|陪诊人|家属|监护人|代理人|委托人|当事人|会员|客户|员工|职工|学生|家长|医生|主治医师|医师|护士|药师|编辑|翻译|作者|签字|签名|签收人|付款人|收款人|持卡人|开户人|户名|账户名|姓名|名字|本人|用户|我叫|名叫|名字叫|叫做|我是)'
const NAME_CN_RE = new RegExp(`${NAME_LABELS}\\s*(?:是|为|叫|名为|叫做|[:：])?\\s*([\\u4e00-\\u9fa5·]{2,12})(?![\\u4e00-\\u9fa5A-Za-z·])`, 'g')
const NAME_EN_RE = /(?:患者姓名|联系人姓名|申请人姓名|联系人|患者|病人|收件人|收货人|申请人|负责人|报告人|作者|姓名|名字|我叫|我是)\s*(?:是|为|[:：])?\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})(?![A-Za-z])/g

function chineseNameLike(value) {
  if (value.includes('·')) {
    const parts = value.split('·')
    return parts.length >= 2 && parts.length <= 4 && parts.every((part) => /^[\u4e00-\u9fa5]{1,6}$/.test(part))
  }
  if (value.length < 2 || value.length > 4) return false
  if (NAME_NON_NAMES.has(value)) return false
  if (NAME_BAD_SUFFIX.test(value)) return false
  const compound = COMPOUND_SURNAMES.find((surname) => value.startsWith(surname))
  if (compound) return value.length >= compound.length + 1 && value.length <= compound.length + 2
  return SINGLE_SURNAMES.has(value[0])
}

function pushNameCandidates(text, out) {
  NAME_CN_RE.lastIndex = 0
  let match
  while ((match = NAME_CN_RE.exec(text)) !== null) {
    const value = match[1]
    if (!chineseNameLike(value)) continue
    const offset = match[0].lastIndexOf(value)
    const start = match.index + offset
    out.push({ category: 'name', start, end: start + value.length, match: value, priority: 70 })
  }
  NAME_EN_RE.lastIndex = 0
  while ((match = NAME_EN_RE.exec(text)) !== null) {
    const value = match[1]
    const offset = match[0].lastIndexOf(value)
    const start = match.index + offset
    out.push({ category: 'name', start, end: start + value.length, match: value, priority: 69 })
  }
}

/* ------------------------------------------------------------------ */
/* 医院名称                                                            */
/* ------------------------------------------------------------------ */

const HOSPITAL_SUFFIX_RE = /(?:中西医结合医院|妇幼保健院|卫生服务中心|医疗中心|医学中心|康复中心|专科医院|中医医院|人民医院|中心医院|卫生院|保健院|门诊部|疗养院|诊所|医院)/g;
const HOSPITAL_EN_RE = /(?<![A-Za-z])(?:[A-Z][A-Za-z.'-]*\s+){1,4}(?:Hospital|Medical Center|Medical Centre|Clinic|Health Center)(?![A-Za-z])/g;

// 这些字一般不是机构名的一部分；从后缀往前找名称时遇到它们就停。
const NAME_STOP = new Set('的了着过是在有与及或把被给对向往从于去来到这那哪些个每该各又也很就都还而但则并之其我你他她它们您请帮将让使叫称作如比跟'.split(''));
const NAME_STOP_EXTRA = new Set('查看见闻问找回答送寄收发取拿买吃住坐开骑乘打玩看听说想谈讲写读选填传入下载上传删除复制粘贴修改保存'.split(''));

function isNameStop(ch) {
  return NAME_STOP.has(ch) || NAME_STOP_EXTRA.has(ch) || /[\s，。、；：！？,.;:!?（）()【】[\]《》<>“”"'`~@#$%^&*+=|\\/]/.test(ch);
}

function isNameChar(ch) {
  return /[\u4e00-\u9fa5A-Za-z0-9·]/.test(ch);
}

function walkBackName(text, end, maxLen) {
  let start = end;
  let count = 0;
  while (start > 0 && count < maxLen) {
    const ch = text[start - 1];
    if (!isNameChar(ch) || isNameStop(ch)) break;
    start -= 1;
    count += 1;
  }
  return start;
}

const HOSPITAL_GENERIC_PREFIX = /^(?:三甲|三乙|二甲|二乙|三级|二级|一级|甲等|乙等|公立|私立|民营|国有|综合|专科|大型|中型|小型|正规|权威|当地|附近|周边|本地|外地|这家|那家|一家|每家|各个|各大|一些|很多|所有|任何|其他|别的|普通|等级|好的|这个|那个|哪家|哪所|一所|两所|这所|那所|我们|你们|他们|她们|大家|自己|别人|朋友|亲戚|家人|老人|孩子|小孩|病人|患者|医生|护士|医院|卫生院|诊所)$/;

function pushHospitalCandidates(text, out) {
  HOSPITAL_SUFFIX_RE.lastIndex = 0;
  let match;
  while ((match = HOSPITAL_SUFFIX_RE.exec(text)) !== null) {
    const suffixStart = match.index;
    const end = suffixStart + match[0].length;
    let start = walkBackName(text, suffixStart, 24);
    let prefix = text.slice(start, suffixStart);
    // 去掉“这家/那家/一所”等指代词，剩下的才是机构名本身。
    const trimmed = prefix.replace(/^(?:这|那|哪|每|某|该|本|各|一|两|几|家|个|座|所)+/, '');
    start += prefix.length - trimmed.length;
    prefix = trimmed;
    if (prefix.length < 2) {
      HOSPITAL_SUFFIX_RE.lastIndex = suffixStart + 1;
      continue;
    }
    if (HOSPITAL_GENERIC_PREFIX.test(prefix)) {
      HOSPITAL_SUFFIX_RE.lastIndex = suffixStart + 1;
      continue;
    }
    // 排除把“医院地址/医院电话/医院名称”之类当成机构名。
    const value = text.slice(start, end);
    out.push({ category: 'hospital', start, end, match: value, priority: 65 });
  }
  HOSPITAL_EN_RE.lastIndex = 0;
  while ((match = HOSPITAL_EN_RE.exec(text)) !== null) {
    const start = match.index;
    out.push({ category: 'hospital', start, end: start + match[0].length, match: match[0], priority: 65 });
  }
}

/* ------------------------------------------------------------------ */
/* 详细地址                                                            */
/* ------------------------------------------------------------------ */

// 地址“引导词”，用于判断某个地名片段确实是在说住址，而不是普通名词。
const ADDRESS_LEAD_RE = /(?:详细地址|家庭住址|住址|地址|家住|住在|居住于?|位于|坐落于?|收货地址|联系地址|通讯地址|寄到|送到|搬到|迁到|所在(?:地|地址)?|定位)\s*[:：]?\s*$/;
const ADDRESS_HINT_TOKEN = /(?:路|大街|大道|街(?!道)|巷|弄|胡同|小区|花园|公寓|大厦|广场|写字楼|新村|家园|产业园|科技园|SOHO|号楼|号院|栋|幢|单元|室|房|层|楼|\d+\s*号|园区|院区|校区)/i;
const REGION_ONLY_RE = /^(?:[\u4e00-\u9fa5]{2,10}(?:省|自治区|特别行政区))?(?:[\u4e00-\u9fa5]{2,10}(?:市|自治州|地区|盟))?(?:[\u4e00-\u9fa5]{2,10}(?:区|县|旗|市))?$/;

// 带门牌/楼栋的街道或小区名；“号”单独出现必须有街道/小区等前缀兜底。
const ADDRESS_DETAIL_RE_LIST = [
  // 路/街/巷 + 门牌/楼栋
  /[\u4e00-\u9fa5A-Za-z0-9]{2,12}(?:路|大街|大道|街(?!道)|巷|弄|胡同)[\u4e00-\u9fa5A-Za-z0-9\s\-—]{0,8}(?:[0-9０-９]+|[一二三四五六七八九十百零两]+)\s*(?:号院|号楼|号|栋|幢|座|单元|室)/g,
  // 小区/花园/公寓/大厦等 + 可选楼栋/门牌
  /[\u4e00-\u9fa5A-Za-z0-9]{2,12}(?:小区|花园|公寓|大厦|广场|写字楼|新村|家园|产业园|科技园|SOHO)[A-Za-z\s]{0,6}(?:(?:[0-9０-９]+|[一二三四五六七八九十百零两]+)\s*(?:号楼|号院|号|栋|幢|座|单元|室|层|楼))?/gi,
  // 带“单元/室/号楼”的门牌（要求有前导的门牌语境，避免把“3室2厅”当地址）
  /(?:[0-9０-９]+|[\u4e00-\u9fa5]{1,2})\s*(?:号楼|号院|栋|幢|座)\s*(?:[0-9０-９]+|[一二三四五六七八九十]+)?\s*(?:单元|室|房|层)?(?:\s*[0-9０-９]+\s*(?:室|房))?/g,
];

function trimAddressCandidate(value) {
  return value.replace(/^[\s:：,，、；;]+/, '').replace(/[\s,，、；;]+$/, '');
}

function pushAddressCandidates(text, out) {
  // 1) 地址引导词后面的整段（例如“地址：北京市朝阳区幸福路 12 号 3 单元 502 室”）
  const leadRe = /(?:详细地址|家庭住址|住址|地址|家住|住在|居住于?|位于|坐落于?|收货地址|联系地址|通讯地址|寄到|送到|搬到|迁到|所在(?:地|地址)?|定位)\s*[:：]?\s*([^\n，。；;！？]{2,80})/g;
  let lead;
  while ((lead = leadRe.exec(text)) !== null) {
    const raw = lead[1];
    const value = trimAddressCandidate(raw);
    if (value.length < 3) continue;
    // 只到“区域”一级的不算详细地址。去掉引导词后的纯区域（可带空格）直接放过。
    const compact = value.replace(/\s+/g, '');
    if (REGION_ONLY_RE.test(compact)) continue;
    if (!ADDRESS_HINT_TOKEN.test(value)) continue;
    const start = lead.index + lead[0].indexOf(raw);
    // 避免把纯粹的短区域+无关词当详细地址：要求含至少一个门牌/楼栋/道路名特征。
    const hasDetail = /(?:路|大街|大道|街(?!道)|巷|弄|胡同|小区|花园|公寓|大厦|广场|写字楼|SOHO|号楼|号院|栋|幢|单元|室|\d+\s*号|院区|校区|园区)/i.test(value);
    if (!hasDetail) continue;
    out.push({ category: 'address', start, end: start + raw.length, match: raw.trim(), priority: 55 });
  }

  // 2) 明确的门牌/楼栋细节（无引导词也能命中）
  for (const re of ADDRESS_DETAIL_RE_LIST) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      let value = match[0];
      let start = match.index;
      // 去掉开头误带的动词/介词等
      let cleaned = 0;
      while (cleaned < value.length && (isNameStop(value[cleaned]) || /\s/.test(value[cleaned]))) {
        cleaned += 1;
        start += 1;
      }
      value = value.slice(cleaned).replace(/^[，,、；;：:\s]+/, '').trim();
      // 匹配可能从“地址/位于”等引导词开始，显示时去掉这些前缀。
      const leadPrefix = /^(?:详细地址|家庭住址|住址|地址|家住|住在|居住于?|位于|坐落于?|收货地址|联系地址|通讯地址|寄到|送到|搬到|迁到|所在(?:地|地址)?|定位)\s*[:：]?\s*/.exec(value);
      if (leadPrefix) {
        value = value.slice(leadPrefix[0].length);
        start += leadPrefix[0].length;
      }
      if (value.length < 4) continue;
      // 排除“3室2厅”“2室1厅”之类户型描述
      if (/\d\s*室\s*\d\s*厅/.test(match[0])) continue;
      // 纯数字/“第X号”不是地址：至少要有街道、小区或楼栋字眼之一
      if (!/(?:路|街|大道|大街|巷|弄|胡同|小区|花园|公寓|大厦|广场|写字楼|新村|家园|园|SOHO|号院|号楼|栋|幢|座|单元|室|房|层|楼)/i.test(value)) continue;
      // 单独的“X号楼/X单元”只有在长度≥4时才算（例如“3号楼”），但没有小区/街道前缀时容易误伤文章编号；保留，由优先级规则和用户自行判断。
      out.push({ category: 'address', start, end: start + value.length, match: value, priority: 55 });
    }
  }

  // 3) 仅名称的街道/小区（如“家住幸福小区”），必须紧跟在地址引导词后面
  const nameOnlyRe = /[\u4e00-\u9fa5A-Za-z0-9·]{2,12}(?:路|大街|大道|街(?!道)|巷|弄|胡同|小区|花园|公寓|大厦|广场|写字楼|新村|家园|产业园|科技园|SOHO)/g;
  let named;
  while ((named = nameOnlyRe.exec(text)) !== null) {
    const start = named.index;
    const before = text.slice(Math.max(0, start - 16), start);
    if (!ADDRESS_LEAD_RE.test(before)) continue;
    const value = named[0];
    // 纯形容词/泛指不算名称
    if (/^(?:这|那|一|每|某|该|本|大|小|老|新|很多|附近|周边)(?:个|座|所|条)?(?:路|街|大道|巷|小区|花园|公寓|大厦|广场)$/.test(value)) continue;
    if (value.length < 4) continue;
    out.push({ category: 'address', start, end: start + value.length, match: value, priority: 55 });
  }
}

/* ------------------------------------------------------------------ */
/* 汇总                                                                */
/* ------------------------------------------------------------------ */

function* findAllMatches(re, text) {
  re.lastIndex = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    yield match;
  }
}

function dedupeAndOrder(candidates) {
  // 同类别重叠：保留更长/更靠前的；不同类别可以同时提醒（例如地址里包含医院名）。
  const byCategory = new Map();
  for (const candidate of candidates) {
    const list = byCategory.get(candidate.category) ?? [];
    list.push(candidate);
    byCategory.set(candidate.category, list);
  }
  const accepted = [];
  for (const list of byCategory.values()) {
    list.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    const chosen = [];
    for (const candidate of list) {
      const overlaps = chosen.some((other) => candidate.start < other.end && other.start < candidate.end);
      if (!overlaps) chosen.push(candidate);
    }
    accepted.push(...chosen);
  }
  // 跨类别完全相同的片段只报一次（优先更具体的类别）。
  accepted.sort((a, b) => a.start - b.start || b.priority - a.priority || (b.end - b.start) - (a.end - a.start));
  const result = [];
  for (const candidate of accepted) {
    const duplicate = result.find((other) => other.start === candidate.start && other.end === candidate.end);
    if (duplicate) continue;
    result.push(candidate);
  }
  return result;
}

/**
 * 扫描一段纯文本。
 * @param {string} text
 * @param {{extraTerms?: string[]}} [options]
 * @returns {Array<{category:string,label:string,match:string,display:string,start:number,end:number,line:number,column:number}>}
 */
export function scanText(text, options = {}) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const candidates = [];
  const add = (category, start, end, match, priority, customLabel) => {
    candidates.push({ category, start, end, match, priority, customLabel });
  };
  const disabled = new Set(Array.isArray(options.disabledCategories) ? options.disabledCategories : []);

  for (const match of findAllMatches(ID18_RE, text)) {
    if (!validId18(match[0])) continue;
    add('id-card', match.index, match.index + match[0].length, match[0], 95);
  }
  for (const match of findAllMatches(ID15_RE, text)) {
    // 15 位旧号与 18 位号部分重叠时，交给去重处理。
    add('id-card', match.index, match.index + match[0].length, match[0], 90);
  }
  for (const match of findAllMatches(PHONE_RE, text)) {
    const digits = match[0].replace(/[^0-9]/g, '');
    if (digits.length < 11) continue;
    add('phone', match.index, match.index + match[0].length, match[0], 80);
  }
  for (const match of findAllMatches(LANDLINE_RE, text)) {
    add('phone', match.index, match.index + match[0].length, match[0], 70);
  }
  for (const match of findAllMatches(BANK_RE, text)) {
    const digits = match[0].replace(/[ -]/g, '');
    if (digits.length < 16 || digits.length > 19) continue;
    if (!luhnValid(digits)) continue;
    add('bank-card', match.index, match.index + match[0].length, match[0], 85);
  }
  for (const match of findAllMatches(EMAIL_RE, text)) {
    add('email', match.index, match.index + match[0].length, match[0], 75);
  }
  for (const re of SECRET_PATTERNS) {
    for (const match of findAllMatches(re, text)) {
      add('secret', match.index, match.index + match[0].length, match[0].trim(), 100);
    }
  }
  for (const match of findAllMatches(SECRET_LABEL_RE, text)) {
    const value = match[1];
    if (!looksLikeSecretValue(value)) continue;
    const valueStart = match.index + match[0].lastIndexOf(value);
    add('secret', valueStart, valueStart + value.length, value, 98);
  }
  pushNameCandidates(text, candidates);
  pushHospitalCandidates(text, candidates);
  pushAddressCandidates(text, candidates);

  const customEnabled = !disabled.has('custom');
  for (const rawTerm of options.extraTerms ?? []) {
    if (!customEnabled) break;
    const term = typeof rawTerm === 'string' ? rawTerm.trim() : '';
    if (!term) continue;
    const lowerText = text.toLowerCase();
    const lowerTerm = term.toLowerCase();
    let from = 0;
    while (from <= lowerText.length - lowerTerm.length) {
      const index = lowerText.indexOf(lowerTerm, from);
      if (index < 0) break;
      // 纯字母数字的词要求词边界，避免把短词命中到长单词中间。
      if (/^[A-Za-z0-9]+$/.test(term)) {
        const before = index === 0 ? '' : text[index - 1];
        const after = text[index + term.length] ?? '';
        if ((before && isAsciiWordChar(before)) || (after && isAsciiWordChar(after))) {
          from = index + 1;
          continue;
        }
      }
      add('custom', index, index + term.length, text.slice(index, index + term.length), 50);
      from = index + Math.max(1, term.length);
    }
  }
  if (customEnabled) {
    for (const rule of Array.isArray(options.customRules) ? options.customRules : []) {
      if (!rule || rule.enabled === false) continue;
      const pattern = typeof rule.pattern === 'string' ? rule.pattern : '';
      if (!pattern) continue;
      const label = typeof rule.label === 'string' && rule.label.trim() ? rule.label.trim() : '自定义规则';
      if (rule.mode === 'regex') {
        let re;
        try {
          re = new RegExp(pattern, rule.caseSensitive === true ? 'gu' : 'giu');
        } catch {
          continue;
        }
        let count = 0;
        for (const match of text.matchAll(re)) {
          if (!match[0]) continue;
          const start = match.index ?? 0;
          add('custom', start, start + match[0].length, match[0], 60, label);
          count += 1;
          if (count >= 200) break;
        }
      } else {
        if (pattern.length > 200) continue;
        const haystack = rule.caseSensitive === true ? text : text.toLowerCase();
        const needle = rule.caseSensitive === true ? pattern : pattern.toLowerCase();
        let from = 0;
        let count = 0;
        while (from <= haystack.length - needle.length) {
          const index = haystack.indexOf(needle, from);
          if (index < 0) break;
          add('custom', index, index + needle.length, text.slice(index, index + needle.length), 60, label);
          from = index + Math.max(1, needle.length);
          count += 1;
          if (count >= 200) break;
        }
      }
    }
  }
  // 结构化单元格（如 Excel 的单个格子）里只有纯姓名时，也按姓名提醒。
  if (options.bareNames === true) {
    const trimmed = text.trim();
    if (/^[\u4e00-\u9fa5·]{2,4}$/.test(trimmed) && chineseNameLike(trimmed)) {
      const start = text.indexOf(trimmed);
      add('name', start, start + trimmed.length, trimmed, 68);
    }
  }

  const allowed = disabled.size === 0 ? candidates : candidates.filter((candidate) => !disabled.has(candidate.category));
  return dedupeAndOrder(allowed).map((candidate) => {
    const { line, column } = lineColumn(text, candidate.start);
    return {
      category: candidate.category,
      label: candidate.customLabel ?? CATEGORY_LABELS[candidate.category] ?? candidate.category,
      match: candidate.match,
      display: maskValue(candidate.category, candidate.match),
      start: candidate.start,
      end: candidate.end,
      line,
      column,
    };
  });
}

/**
 * 把多个来源（文字块 / 图片 OCR / 文件抽取）的命中项转为界面用的摘要。
 * 保留原始位置信息，但只返回掩码后的显示文本。
 */
export function summarizeFindings(findings, source) {
  return findings.map((finding) => ({
    source: source.kind,
    label: source.label,
    name: source.name,
    category: finding.category,
    categoryLabel: finding.label,
    display: finding.display,
    line: finding.line,
    column: finding.column,
    where: finding.where ?? null,
  }));
}

/**
 * 设置页展示用的内置规则目录。patterns 是对应当前实现的正则源码（或说明），
 * 仅用于查看；内置规则本身不能被页面改写。
 */
export const RULE_CATALOG = [
  {
    id: 'name',
    label: '姓名',
    description: '识别带称呼/标签或自报的姓名（如“姓名：张三”“患者李四”“我叫王小明”）；Excel 等表格中整格只有 2–4 字中文姓名时也会识别。使用常见单姓/复姓表并进行非人名过滤，不会猜测普通句子中没有上下文的孤立姓名。',
    examples: ['姓名：张三', '患者李四，男', '联系人：王小明', '我叫欧阳娜娜', '我是 John Smith', 'Excel 单元格：张三'],
    patterns: [NAME_CN_RE.source, NAME_EN_RE.source, '结构化单元格：整格为 2–4 字中文姓名，且通过姓氏表/复姓/停用词校验'],
  },
  {
    id: 'id-card',
    label: '身份证号',
    description: '中国大陆 18 位居民身份证号（校验位必须正确）和 15 位旧号。',
    examples: ['身份证 11010519491231002X'],
    patterns: [ID18_RE.source, ID15_RE.source],
  },
  {
    id: 'phone',
    label: '手机号/座机',
    description: '大陆手机号（可带 +86、空格或连字符）与常见座机号码。',
    examples: ['13800138000', '+86 138-0013-8000', '010-12345678'],
    patterns: [PHONE_RE.source, LANDLINE_RE.source],
  },
  {
    id: 'bank-card',
    label: '银行卡号',
    description: '13–19 位数字（可带空格/连字符分组）且通过 Luhn 校验的银行卡号。',
    examples: ['4111 1111 1111 1111'],
    patterns: [BANK_RE.source],
  },
  {
    id: 'email',
    label: '邮箱地址',
    description: '标准邮箱地址格式。',
    examples: ['zhang.san@example.com'],
    patterns: [EMAIL_RE.source],
  },
  {
    id: 'secret',
    label: '密钥/口令',
    description: '常见 API 密钥、JWT、Bearer、私钥块，以及“密码/口令/API key：…”这类带值标签的口令写法。',
    examples: ['sk-1234567890abcdef1234567890abcdef', 'AKIAIOSFODNN7EXAMPLE', '密码是 Abcd1234!'],
    patterns: [...SECRET_PATTERNS.map((pattern) => pattern.source), SECRET_LABEL_RE.source],
  },
  {
    id: 'hospital',
    label: '医院名称',
    description: '以 医院/卫生院/妇幼保健院/诊所/门诊部/医疗中心 等结尾的具体机构名，以及英文 Hospital/Medical Center 等；会过滤“去医院”“三甲医院”等泛指说法。',
    examples: ['北京协和医院', '东城区妇幼保健院', '在人民医院附近'],
    patterns: [HOSPITAL_SUFFIX_RE.source, HOSPITAL_EN_RE.source],
  },
  {
    id: 'address',
    label: '详细地址',
    description: '带街道/门牌/小区/楼栋/单元/室等细节的地址；只到省/市/区/县/街道等区域级的内容不提示。',
    examples: ['北京市朝阳区幸福路12号院3号楼2单元502室', '我住在和平路', '阳光花园3号楼'],
    patterns: ADDRESS_DETAIL_RE_LIST.map((pattern) => pattern.source),
  },
  {
    id: 'custom',
    label: '自定义规则',
    description: '关闭这个总开关会停用下面所有自定义规则，以及插件配置里 extraTerms 的额外敏感词。',
    examples: ['自定义关键词：内部代号', '自定义正则：\\bPRJ-\\d{4}\\b'],
    patterns: [],
  },
];
