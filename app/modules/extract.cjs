'use strict';

// WB-01 离线提取预处理：只做分享文字链接识别与已给出字幕的清理分段。
// 本模块绝不联网，绝不把网页标题、分享文案或口令冒充为口播字幕。

const ALLOWED_DOMAINS = new Map([
  ['douyin.com', '抖音'],
  ['iesdouyin.com', '抖音'],
  ['kuaishou.com', '快手'],
  ['gifshow.com', '快手'],
  ['xiaohongshu.com', '小红书'],
  ['xhslink.com', '小红书'],
]);

const PLATFORM_HINTS = /douyin|iesdouyin|kuaishou|gifshow|xiaohongshu|xhslink/i;
const URL_RE = /https?:\/\/[^\s<>"'）)】，。；：！？、]+/gi;
const MIN_CONTENT_CHARS = 6;

function fail(code, message, actions, data = {}) {
  return { ok: false, code, message, actions, data };
}

function isIpv4Literal(host) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(host);
}

function isPrivateAddress(host) {
  const lower = host.toLowerCase().replace(/\.$/, '');
  if (lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal') || lower.endsWith('.lan')) {
    return true;
  }
  if (lower.startsWith('[') && lower.endsWith(']')) {
    const v6 = lower.slice(1, -1);
    if (v6 === '::1' || v6 === '::' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6)) return true;
    const v4 = v6.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (v4) return isPrivateIpv4(v4[1]);
    return false;
  }
  if (isIpv4Literal(lower)) return isPrivateIpv4(lower);
  return false;
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.some((n) => n > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

function trimUrlTail(raw) {
  const trimmed = raw.replace(/[.,;:!?]+$/g, '');
  return trimmed.endsWith(']') && !trimmed.includes('[') ? trimmed.slice(0, -1) : trimmed;
}

function classifyUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { status: 'INVALID_URL', raw };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { status: 'INVALID_URL', raw };
  }
  if (parsed.username || parsed.password) {
    // 防 https://v.douyin.com@evil.com 这类伪装
    return { status: 'FAKE_DOMAIN', raw };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (isPrivateAddress(host)) {
    return { status: 'PRIVATE_ADDRESS', raw };
  }
  if (isIpv4Literal(host)) {
    return { status: 'FAKE_DOMAIN', raw };
  }
  for (const [domain, platform] of ALLOWED_DOMAINS) {
    if (host === domain || host.endsWith('.' + domain)) {
      const defaultPort = parsed.protocol === 'https:' ? '443' : '80';
      if (parsed.port && parsed.port !== defaultPort) {
        return { status: 'NON_DEFAULT_PORT', raw };
      }
      return { status: 'OK', platform, url: raw, host };
    }
  }
  if (PLATFORM_HINTS.test(host)) {
    return { status: 'FAKE_DOMAIN', raw };
  }
  return { status: 'UNSUPPORTED_PLATFORM', raw };
}

function findLinkResult(share) {
  const text = String(share ?? '');
  const matches = text.match(URL_RE) || [];
  if (matches.length === 0) {
    return { ok: false, error: 'NO_LINK' };
  }
  const results = matches.map((raw) => classifyUrl(trimUrlTail(raw)));
  const good = results.find((r) => r.status === 'OK');
  if (good) return { ok: true, link: good };
  return { ok: false, error: results[0].status, link: results[0] };
}

function linkError(error) {
  switch (error) {
    case 'FAKE_DOMAIN':
      return fail('FAKE_DOMAIN', '分享链接命中仿冒平台域名，已拒绝处理。',
        ['核对分享原文是否为官方平台链接', '手动粘贴授权口播文案']);
    case 'PRIVATE_ADDRESS':
      return fail('PRIVATE_ADDRESS', '分享链接指向内网或本机地址，已拒绝处理。',
        ['改用平台官方分享链接', '手动粘贴授权口播文案']);
    case 'NON_DEFAULT_PORT':
      return fail('NON_DEFAULT_PORT', '分享链接使用了非默认端口，已拒绝处理。',
        ['改用平台官方分享链接（不带端口号）', '手动粘贴授权口播文案']);
    case 'UNSUPPORTED_PLATFORM':
      return fail('UNSUPPORTED_PLATFORM', '仅支持抖音、快手、小红书三个平台的分享链接。',
        ['改用抖音、快手或小红书的分享链接', '手动粘贴授权口播文案']);
    default:
      return fail('NO_LINK', '分享文字中没有可用链接。',
        ['粘贴包含官方分享链接的整段分享文字', '手动粘贴授权口播文案']);
  }
}

const CJK = /[\u3400-\u9fff]/;
const CONTENT_RE = /[\u3400-\u9fffA-Za-z0-9]/;
const URL_TEST = /https?:\/\//i;
// 仅剔除行首、明确是字幕时间标记的片段；正文中的 10:30、16:09 等数字一律不动
const TIME_PREFIX_RE = /^[ \t]*(?:[\[【(（]\s*\d{1,2}:[0-5]\d(?::[0-5]\d)?(?:[.,]\d{1,3})?\s*[\]】)）][ \t]*|\d{1,2}:[0-5]\d:[0-5]\d(?:[.,]\d{1,3})?[ \t]+|\d{1,2}:[0-5]\d(?:[.,]\d{1,3})?[ \t]+)/;
const SHARE_TAIL_RE = /(?:复制?打开(?:抖音|快手|小红书)(?:App|APP)?(?:看看|查看)?|长按复制(?:此条|这段)?(?:内容|口令|文字)?|点击链接查看|分享口令|来自(?:抖音|快手|小红书)|(?:抖音|快手|小红书)号[:：]?)/g;
const SHARE_WITH_URL_RE = /(?:复制?打开(?:抖音|快手|小红书)(?:App|APP)?(?:看看|查看)?|长按复制(?:此条|这段)?(?:内容|口令|文字)?|点击链接查看|分享口令|来自(?:抖音|快手|小红书))[^。！？\n]*?https?:\/\/[^\s<>"'）)】，。；：！？、]+/g;

function hasContent(s) {
  return Array.from(s).some((c) => CONTENT_RE.test(c));
}

function cleanLine(line) {
  let out = line;
  const hasUrl = URL_TEST.test(out);
  if (hasUrl) {
    // 仅在有把握时删除“分享口令 + 链接”整段，不跨越句末标点，正文原字不动
    out = out.replace(SHARE_WITH_URL_RE, ' ');
    out = out.replace(URL_RE, (m) => ' ' + m.slice(trimUrlTail(m).length));
    out = out.replace(SHARE_TAIL_RE, ' ');
  } else {
    // 无链接时，只有整行本身就是纯分享口令才剔除；正文中的“打开抖音”等指令必须保留
    if (/长按复制|复制打开|分享口令|口令[:：]?|点击链接查看/.test(out) && !/[。！？]/.test(out)) {
      const stripped = out
        .replace(SHARE_TAIL_RE, ' ')
        .replace(/打开(?:抖音|快手|小红书)(?:App|APP)?/g, ' ')
        .replace(/口令[^\s，,。]*[:/]?\s*[A-Za-z0-9._~:/?#@!$&()*+,;=%-]*/g, ' ');
      if (!CJK.test(stripped)) out = ' ';
    }
  }
  out = out.replace(/@[\w\u3400-\u9fff.-]+/g, ' ');
  out = out.replace(/#[\w\u3400-\u9fff-]+#?/g, ' ');
  return out;
}

function cleanTranscript(raw) {
  let s = String(raw ?? '').replace(/\r\n?/g, '\n');

  // 1. 逐行剔除行首时间标记与分享尾巴，保留正文原字
  s = s.split('\n').map((line) => cleanLine(line.replace(TIME_PREFIX_RE, ''))).join('\n');
  // 2. 去行首说话人前缀
  s = s.replace(/(\n|^)[ \t]*(?:主播|口播|旁白|说话人|字幕)\s*[:：][ \t]*/g, '$1');
  // 3. 去控制字符（保留换行）、零宽字符与表情符号
  s = s.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\ufeff]/g, ' ');
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ');
  s = s.replace(/[\u3000\u00a0]/g, ' ');

  // 5. 标点半角转全角（仅中文语境）
  const chars = Array.from(s);
  const out = [];
  for (let i = 0; i < chars.length; i += 1) {
    let ch = chars[i];
    if (',;:!?'.includes(ch)) {
      const prev = out.slice().reverse().find((c) => c.trim() !== '');
      const next = chars.slice(i + 1).find((c) => c.trim() !== '');
      if ((prev && CJK.test(prev)) || (next && CJK.test(next))) {
        ch = ({ ',': '，', ';': '；', ':': '：', '!': '！', '?': '？' })[ch];
      }
    }
    out.push(ch);
  }
  s = out.join('');

  // 6. 中文之间的空格视作口播停顿，整理为逗号；压缩其余空白
  s = s.replace(/\s*\n\s*/g, ' ');
  s = s.replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, '$1，$2');
  s = s.replace(/[ \t]+/g, ' ');
  s = s.replace(/[，,]{2,}/g, '，');
  s = s.replace(/[。]{2,}/g, '。');
  s = s.replace(/[！!]{2,}/g, '！');
  s = s.replace(/[？?]{2,}/g, '？');
  s = s.replace(/[，,；;]+([。！？])/g, '$1');
  s = s.replace(/^[，,。；;：:\s]+/, '');
  s = s.replace(/[，,；;：:\s]+$/g, '');

  // 7. 按句末标点拆句，句尾补全句号，按句分段
  const sentences = s
    .split(/(?<=[。！？])/)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => /[\u3400-\u9fffA-Za-z0-9]/.test(part))
    .map((part) => (/[。！？]$/.test(part) ? part : part + '。'));

  const paragraphs = [];
  let buf = '';
  let bufLen = 0;
  let sentenceCount = 0;
  for (const sentence of sentences) {
    const len = Array.from(sentence).length;
    if (buf && (bufLen + len > 60 || sentenceCount >= 2)) {
      paragraphs.push(buf);
      buf = '';
      bufLen = 0;
      sentenceCount = 0;
    }
    buf += sentence;
    bufLen += len;
    sentenceCount += 1;
  }
  if (buf) paragraphs.push(buf);

  const text = paragraphs.join('\n');
  const contentChars = Array.from(text).filter((c) => /[\u3400-\u9fffA-Za-z0-9]/.test(c)).length;
  return { text, contentChars, hasChinese: CJK.test(text) };
}

function noTranscript(data = {}) {
  return fail('NO_TRANSCRIPT', '没有可用的口播字幕。分享文案、标题和链接不能冒充口播内容。',
    ['上传视频提取', '手动粘贴文案'], data);
}

async function run(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return fail('INVALID_INPUT', '输入必须是对象。', ['按接口约定重新提交']);
  }
  if (input.action !== 'extract') {
    return fail('UNSUPPORTED_ACTION', '当前模块只支持 action 为 extract。', ['使用 action 为 extract 重新提交']);
  }
  if (input.authorized !== true) {
    return fail('NO_RIGHTS', '未确认获得素材使用授权，拒绝提取与处理。',
      ['确认本人有权使用该素材后再提交']);
  }

  const share = typeof input.share === 'string' ? input.share : '';
  const link = findLinkResult(share);
  if (!link.ok) return linkError(link.error);

  const data = { platform: link.link.platform, url: link.link.url, text: '' };
  const cleaned = cleanTranscript(input.transcript);
  if (!cleaned.hasChinese || cleaned.contentChars < MIN_CONTENT_CHARS) {
    return noTranscript(data);
  }
  data.text = cleaned.text;
  return { ok: true, data };
}

// WB-02A：本机手贴稿 / 本地转写文本的保守整理。
// 这类文本不是字幕文件：只剔除确切括号时间码，普通行首时间与正文数字、金额、比例、操作词一律原样保留。
const BRACKET_TIME_BODY = '\\s*\\d{1,2}:[0-5]\\d(?::[0-5]\\d)?(?:[.,]\\d{1,3})?\\s*';
const EXACT_BRACKET_TIME_RE = new RegExp(
  `(?:\\[${BRACKET_TIME_BODY}\\]|【${BRACKET_TIME_BODY}】|\\(${BRACKET_TIME_BODY}\\)|（${BRACKET_TIME_BODY}）)[ \\t]?`,
  'g'
);

function normalizePlainPunctuation(line) {
  const chars = Array.from(line);
  const out = [];
  for (let i = 0; i < chars.length; i += 1) {
    let ch = chars[i];
    if (',;:!?'.includes(ch)) {
      const prev = out.slice().reverse().find((c) => c.trim() !== '');
      const next = chars.slice(i + 1).find((c) => c.trim() !== '');
      if ((prev && CJK.test(prev)) || (next && CJK.test(next))) {
        ch = ({ ',': '，', ';': '；', ':': '：', '!': '！', '?': '？' })[ch];
      }
    }
    out.push(ch);
  }
  return out.join('');
}

function cleanPlainText(text) {
  let s = String(text ?? '').replace(/\r\n?/g, '\n');
  s = s.replace(EXACT_BRACKET_TIME_RE, '');
  s = s.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\ufeff]/g, ' ');
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ');
  s = s.replace(/[\u3000\u00a0]/g, ' ');
  const lines = s.split('\n').map((line) => {
    let out = normalizePlainPunctuation(line);
    out = out.replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, '$1，$2');
    out = out.replace(/[ \t]+/g, ' ');
    out = out.replace(/[，,]{2,}/g, '，');
    out = out.replace(/[。]{2,}/g, '。');
    out = out.replace(/[！!]{2,}/g, '！');
    out = out.replace(/[？?]{2,}/g, '？');
    out = out.replace(/[，,；;]+([。！？])/g, '$1');
    return out.trim();
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// WB-02B：本机已选 SRT/VTT 字幕文件字符串解析。独立导出，不改原接口。
const MAX_CAPTION_BYTES = 256 * 1024;
const MAX_CAPTION_MS = 5 * 60 * 1000;
const TIME_STAMP_SRC = '(?:\\d{1,2}:)?\\d{1,2}:\\d{2}[.,]\\d{1,3}';
const CAPTION_TIME_LINE_RE = new RegExp(
  `^\\s*(${TIME_STAMP_SRC})\\s*-->\\s*(${TIME_STAMP_SRC})(?:\\s+.*)?$`
);

function captionFail(code, message) {
  return { ok: false, code, message };
}

function parseCaptionTimestamp(raw) {
  const m = raw.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return null;
  const hours = m[1] ? Number(m[1]) : 0;
  const minutes = Number(m[2]);
  const seconds = Number(m[3]);
  const millis = Number(m[4].padEnd(3, '0'));
  if (minutes >= 60 || seconds >= 60) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

function stripCaptionStyle(line) {
  return line
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"');
}

function parseCaptions(content) {
  if (typeof content !== 'string' || content.trim() === '') {
    return captionFail('EMPTY_INPUT', '字幕内容为空，请选择包含文字的 SRT 或 VTT 字幕文件。');
  }
  if (Buffer.byteLength(content, 'utf8') > MAX_CAPTION_BYTES) {
    return captionFail('TOO_LARGE', '字幕文件过大，超过 256 KB 上限，请先裁剪后再读取。');
  }

  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  // 去掉 WEBVTT 头行，NOTE/STYLE/REGION 等元数据块不含时间轴，扫描时自然忽略
  if (lines.length && /^WEBVTT(?:\s|$)/.test(lines[0])) lines.shift();

  const segments = [];
  let current = null;
  let prevStartMs = -1;
  let hasTimeLine = false;

  const flush = () => {
    if (!current) return null;
    const { startMs, endMs, lines: textLines } = current;
    current = null;
    if (endMs <= startMs) {
      return captionFail('NEGATIVE_DURATION', '字幕时间轴存在负时长或结束时间不晚于开始时间。');
    }
    if (endMs > MAX_CAPTION_MS) {
      return captionFail('TOO_LONG', '字幕时长超过 5 分钟上限，请先裁剪后再读取。');
    }
    if (startMs < prevStartMs) {
      return captionFail('OUT_OF_ORDER', '字幕时间轴顺序错乱，请检查文件后重试。');
    }
    prevStartMs = startMs;
    const text = textLines
      .map((line) => stripCaptionStyle(line).trim())
      .filter(Boolean)
      .join('\n');
    if (!text) return captionFail('EMPTY_CAPTIONS', '有一段字幕没有文字，请检查后再导入。');
    segments.push({ startMs, endMs, text });
    return null;
  };

  for (const line of lines) {
    const matched = line.match(CAPTION_TIME_LINE_RE);
    if (matched) {
      const err = flush();
      if (err) return err;
      hasTimeLine = true;
      const startMs = parseCaptionTimestamp(matched[1]);
      const endMs = parseCaptionTimestamp(matched[2]);
      if (startMs === null || endMs === null) {
        return captionFail('INVALID_TIME', '字幕时间格式不正确，无法解析时:分:秒.毫秒。');
      }
      current = { startMs, endMs, lines: [] };
      continue;
    }
    if (/^\s*[-\d][\d:.,-]*\s*-->/.test(line)) {
      return captionFail('INVALID_TIME', '字幕时间行有误，请修正后再导入，以免遗漏原文。');
    }
    if (!line.trim()) {
      const err = flush();
      if (err) return err;
      continue;
    }
    if (current) current.lines.push(line);
  }
  const finalErr = flush();
  if (finalErr) return finalErr;

  if (segments.length === 0) {
    return hasTimeLine
      ? captionFail('EMPTY_CAPTIONS', '字幕文件没有可读取的文字内容。')
      : captionFail('NOT_CAPTIONS', '未识别到 SRT/VTT 时间轴，这不是字幕文件；手贴稿请使用本机字幕整理。');
  }
  return { ok: true, text: segments.map((s) => s.text).join('\n'), segments };
}

module.exports = { run, classifyUrl, cleanTranscript, cleanPlainText, parseCaptions };
