'use strict';

/**
 * 万智口播工坊 · DB-01 文案与声音模块
 * 负责人：豆包工作
 *
 * 纯函数、离线、不联网、不写项目数据库、不读用户素材。
 * 统一返回 {ok:true,data:{...}} / {ok:false,code,message,actions,data}
 */

const CHARS_PER_SECOND = 4; // 估时口径：每秒 4 字（去掉标点与空白后）
const DEVIATION_LIMIT = 0.1; // 偏差阈值 10%
const MIN_CHARS = 20; // 少于这个字数不凑数
const VOICE_MIN_MS = 30000;
const VOICE_MAX_MS = 120000;
const DEFAULT_TARGET = { unit: '秒', value: 30 }; // 默认知识讲解 30 秒
const DISCLAIMER = '本模块输出离线草稿，风险词只作提示，是否过审由平台判定，模块不承诺过审。';

const STYLES = ['短句', '知识讲解', '带货种草', '个人观点'];

const ORDINALS = ['第一', '第二', '第三', '第四', '第五', '第六', '第七', '第八'];

const STYLE_TAGS = {
  短句: '短句版',
  知识讲解: '讲清一件事',
  带货种草: '选购参考',
  个人观点: '我的看法',
};

/* ------------------------------- 平台口径 ------------------------------- */

const PLATFORM_PROFILES = {
  抖音: {
    hooks: {
      短句: '这条一句一句说',
      知识讲解: '这条把要点说清',
      带货种草: '先把要点摆出来',
      个人观点: '这段是我的看法，供你参考',
    },
    questions: {
      短句: '这句话到底在说什么？',
      知识讲解: '这件事到底怎么理解？',
      带货种草: '这事的要点有哪些？',
      个人观点: '这个问题该从哪看？',
    },
    closers: {
      A: '以上就是这条的全部内容。',
      B: '就说到这里。',
    },
    connectors: {
      知识讲解: ['再说一点，', '补充一句，', '然后是，'],
      个人观点: ['我更在意的是，', '换个角度看，', '说到底，', '另外，'],
      带货种草: ['要注意的是，', '另外，', '还有一点，'],
    },
    titles: {
      A: (b) => `说清楚：${b}`,
      B: (b) => `${b}·拆开讲`,
    },
    topics: {
      base: ['#知识分享', '#口播', '#干货分享'],
      短句: ['#短句表达', '#口语练习'],
      知识讲解: ['#知识讲解', '#认知'],
      带货种草: ['#选购参考', '#避坑'],
      个人观点: ['#个人观点', '#说真话'],
    },
    intros: {
      A: (c) => `这条讲的是「${c}」，一段口语说明。`,
      B: (c) => `把「${c}」拆成几句，说清楚。`,
    },
  },
  快手: {
    hooks: {
      短句: '咱一句一句说',
      知识讲解: '咱把这事说明白',
      带货种草: '先把话说明白',
      个人观点: '我说说我的想法',
    },
    questions: {
      短句: '这句话啥意思？',
      知识讲解: '这事儿到底咋回事？',
      带货种草: '这事咋说清楚？',
      个人观点: '这事儿该咋看？',
    },
    closers: {
      A: '说完了。',
      B: '就这些。',
    },
    connectors: {
      知识讲解: ['再说一条，', '还有一点，', '接着，'],
      个人观点: ['我自己的感觉是，', '换个说法，', '说白了，', '还有一点，'],
      带货种草: ['得注意，', '另外，', '还有一点，'],
    },
    titles: {
      A: (b) => `实在话：${b}`,
      B: (b) => `${b}·咱捋一遍`,
    },
    topics: {
      base: ['#实在话', '#生活经验', '#老百姓的事'],
      短句: ['#大白话', '#说话'],
      知识讲解: ['#讲明白', '#常识'],
      带货种草: ['#买前必看', '#实用'],
      个人观点: ['#我的看法', '#聊聊'],
    },
    intros: {
      A: (c) => `咱聊聊「${c}」，话说得直白些。`,
      B: (c) => `说说「${c}」这事儿，从头捋一遍。`,
    },
  },
  小红书: {
    hooks: {
      短句: '一句一句说，分开看',
      知识讲解: '先把要点理一理',
      带货种草: '先把该看的列清楚',
      个人观点: '说说我自己的看法',
    },
    questions: {
      短句: '这句话什么意思？',
      知识讲解: '把这件事拆开看是怎样的？',
      带货种草: '有哪些要注意的？',
      个人观点: '这个问题可以怎么看？',
    },
    closers: {
      A: '以上是这条的全部内容。',
      B: '就到这里。',
    },
    connectors: {
      知识讲解: ['再说一点，', '补充一下，', '然后是，'],
      个人观点: ['我自己的体会是，', '换个角度看，', '还有一点，', '最后，'],
      带货种草: ['需要留意的是，', '另外，', '还有一点，'],
    },
    titles: {
      A: (b) => `划重点｜${b}`,
      B: (b) => `搞懂这件事｜${b}`,
    },
    topics: {
      base: ['#内容创作', '#自我提升', '#经验分享'],
      短句: ['#短句练习', '#表达力'],
      知识讲解: ['#知识笔记', '#学习方法'],
      带货种草: ['#选购指南', '#理性消费'],
      个人观点: ['#个人成长', '#思考'],
    },
    intros: {
      A: (c) => `关于「${c}」，这条把相关的要点放在一起讲。`,
      B: (c) => `把「${c}」拆开看，一条一条讲清楚。`,
    },
  },
};

/* ------------------------------- 风险词表 ------------------------------- */

const RISK_WORDS = [
  { term: '包治百病', level: '明确', suggestion: '删掉疗效承诺，改成可核实的事实描述。' },
  { term: '百分百有效', level: '明确', suggestion: '删掉效果承诺，只保留可核实的结果。' },
  { term: '100%有效', level: '明确', suggestion: '删掉效果承诺，只保留可核实的结果。' },
  { term: '立竿见影', level: '明确', suggestion: '改成具体时间与可核实的过程。' },
  { term: '永久有效', level: '明确', suggestion: '改成有期限的具体说法。' },
  { term: '立刻见效', level: '明确', suggestion: '改成具体时间与可核实的过程。' },
  { term: '马上见效', level: '明确', suggestion: '改成具体时间与可核实的过程。' },
  { term: '全网最低', level: '明确', suggestion: '删掉价格对比结论，只写自己核实过的价格。' },
  { term: '史上最低', level: '明确', suggestion: '删掉价格对比结论，只写自己核实过的价格。' },
  { term: '零风险', level: '明确', suggestion: '写清真实存在的限制和条件。' },
  { term: '无风险', level: '明确', suggestion: '写清真实存在的限制和条件。' },
  { term: '绝对有效', level: '明确', suggestion: '删掉效果承诺，改成可核实的事实描述。' },
  { term: '稳赚', level: '明确', suggestion: '删掉收益承诺。' },
  { term: '包过', level: '明确', suggestion: '删掉结果承诺，只写准备方法。' },
  { term: '稳过', level: '明确', suggestion: '删掉结果承诺，只写准备方法。' },
  { term: '神效', level: '明确', suggestion: '删掉效果承诺。' },
  { term: '根治', level: '明确', suggestion: '删掉疗效承诺。' },
  { term: '包治', level: '明确', suggestion: '删掉疗效承诺。' },
  { term: '永久', level: '明确', suggestion: '改成有期限的具体说法。' },
  { term: '万能', level: '明确', suggestion: '写清适用范围和不适用的地方。' },
  { term: '最好', level: '疑似', suggestion: '最好、最佳一类绝对化用语，建议改成具体比较维度。' },
  { term: '最佳', level: '疑似', suggestion: '换成具体比较维度，例如价格、重量、续航。' },
  { term: '最强', level: '疑似', suggestion: '换成具体指标。' },
  { term: '最低价', level: '疑似', suggestion: '写清比价时间与渠道。' },
  { term: '最高级', level: '疑似', suggestion: '换成具体等级名称。' },
  { term: '唯一', level: '疑似', suggestion: '确认是否真只有一个，否则改“少见”。' },
  { term: '独家', level: '疑似', suggestion: '没有授权就不要用，改成“自己整理的”。' },
  { term: '顶级', level: '疑似', suggestion: '换成具体参数。' },
  { term: '国家级', level: '疑似', suggestion: '没有证书不要用。' },
  { term: '首创', level: '疑似', suggestion: '没有可核查记录就不要用。' },
  { term: '秒杀', level: '疑似', suggestion: '促销词，容易触发审核，建议换成活动名称。' },
  { term: '领先', level: '疑似', suggestion: '换成具体数据与来源。' },
];

const RISK_PATTERNS = [
  {
    re: /\d{1,3}\s*%\s*(有效|见效|成功|管用)/g,
    level: '明确',
    label: '百分比效果承诺',
    suggestion: '删掉百分比效果承诺，只保留可核实的结果。',
  },
  {
    re: /(保证|承诺)(一定|肯定|都能|全都能)/g,
    level: '明确',
    label: '结果保证',
    suggestion: '删掉结果保证，改成自己能做到的动作。',
  },
];

/* ------------------------------- 基础工具 ------------------------------- */

function ok(data) {
  return { ok: true, data };
}

function fail(code, message, actions, data) {
  return { ok: false, code, message, actions: actions || [], data: data || {} };
}

function normalizeText(value) {
  return String(value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u3000\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

function stripPunct(value) {
  return String(value)
    .replace(/^[\s。！？!?，,、；;：:…]+/, '')
    .replace(/[\s。！？!?，,、；;：:…]+$/, '');
}

function countChars(value) {
  return Array.from(String(value).replace(/[\s\p{P}\p{S}]/gu, '')).length;
}

/* 标题、简介取值时尽量在逗号处断开，不把半句话切掉 */
function clipClause(value, limit) {
  const chars = Array.from(value);
  if (chars.length <= limit) return value;
  const clauses = String(value).split(/[，,。；;：:]/).map((item) => item.trim()).filter(Boolean);
  let out = '';
  for (const clause of clauses) {
    const next = out ? `${out}，${clause}` : clause;
    if (Array.from(next).length > limit) break;
    out = next;
  }
  if (out) return out;
  return chars.slice(0, limit).join('') + '…';
}

function splitSentences(text) {
  return normalizeText(text)
    .split(/[。！？!?；;\n]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function splitFragments(sentence) {
  /* 逐字符扫描：数字里的 : 和 , 属于数字本身（10:30、16:09、1,200.50），不能当断句符 */
  const splitChars = new Set([',', '，', '、', ';', '；', ':', '：']);
  const chars = Array.from(String(sentence));
  const raw = [];
  let buffer = '';
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (!splitChars.has(ch)) {
      buffer += ch;
      continue;
    }
    const prev = chars[i - 1];
    const next = chars[i + 1];
    const insideNumber =
      (ch === ':' || ch === '：' || ch === ',' || ch === '，') &&
      prev !== undefined &&
      next !== undefined &&
      /[0-9]/.test(prev) &&
      /[0-9]/.test(next);
    if (insideNumber) {
      buffer += ch;
      continue;
    }
    raw.push(buffer);
    buffer = '';
  }
  raw.push(buffer);

  const cleaned = raw.map((item) => item.trim()).filter((item) => item.length > 0);
  /* “晚上光线不够的时候”这种状语不单独成句，和后半句合起来 */
  const merged = [];
  for (const part of cleaned) {
    const prev = merged[merged.length - 1];
    if (prev && /(的时候|之前|之后|以后|的话|来说|当中|期间|时)$/.test(prev)) {
      merged[merged.length - 1] = `${prev}，${part}`;
    } else {
      merged.push(part);
    }
  }
  return merged;
}

function sentenceIndexOf(text, position) {
  let count = 0;
  for (let i = 0; i < position && i < text.length; i += 1) {
    if ('。！？!?；;\n'.includes(text[i])) count += 1;
  }
  return count;
}

/* ------------------------------- 风险扫描 ------------------------------- */

function scanRisks(text) {
  const hits = [];
  const used = [];
  const overlaps = (start, end) => used.some((item) => start < item.end && end > item.start);

  const terms = RISK_WORDS.slice().sort((a, b) => b.term.length - a.term.length);
  for (const word of terms) {
    let from = 0;
    for (;;) {
      const index = text.indexOf(word.term, from);
      if (index < 0) break;
      const start = index;
      const end = index + word.term.length;
      if (!overlaps(start, end)) {
        used.push({ start, end });
        hits.push({
          code: 'RISK_WORD',
          level: word.level,
          term: word.term,
          start,
          end,
          sentence: sentenceIndexOf(text, start) + 1,
          message: `第 ${sentenceIndexOf(text, start) + 1} 句出现“${word.term}”（${word.level}风险词）`,
          suggestion: word.suggestion,
        });
      }
      from = index + word.term.length;
    }
  }

  for (const pattern of RISK_PATTERNS) {
    pattern.re.lastIndex = 0;
    let match = pattern.re.exec(text);
    while (match) {
      const start = match.index;
      const end = start + match[0].length;
      if (!overlaps(start, end)) {
        used.push({ start, end });
        hits.push({
          code: 'RISK_PATTERN',
          level: pattern.level,
          term: match[0],
          start,
          end,
          sentence: sentenceIndexOf(text, start) + 1,
          message: `第 ${sentenceIndexOf(text, start) + 1} 句出现“${match[0]}”（${pattern.label}）`,
          suggestion: pattern.suggestion,
        });
      }
      if (match[0].length === 0) pattern.re.lastIndex += 1;
      match = pattern.re.exec(text);
    }
  }

  hits.sort((a, b) => a.start - b.start);
  return hits;
}

/* ------------------------------- 成稿构造 ------------------------------- */

/* 原文自己已经带了开场白或序号时，不再叠加模块的序号，避免“第二，第一步”这种叠字 */
const LEAD_WORDS = /^(大家好|各位|朋友们|哈喽|你好|嗨|今天|最近|先说|说明一下|顺便说|我们来)/;
const STEP_MARKERS = /^(第[一二三四五六七八九十\d]+[步条点个招]|首先|其次|再次|然后|接着|最后|另外|还有|\d+[.、)]|[一二三四五六七八九十]、)/;

function startsWithLead(unit) {
  return LEAD_WORDS.test(unit) || STEP_MARKERS.test(unit);
}

/* 结论句：数字多、够长、且不是“第三步”这类过程句 */
function pickConclusion(units) {
  let best = 0;
  let score = -Infinity;
  units.forEach((unit, index) => {
    const digits = (unit.match(/\d/g) || []).length;
    const lengthBonus = Math.min(unit.length, 40) / 4;
    const penalty = STEP_MARKERS.test(stripPunct(unit)) ? 25 : 0;
    const current = digits * 10 + lengthBonus - penalty;
    if (current > score) {
      score = current;
      best = index;
    }
  });
  return best;
}

function orderUnits(units, variant) {
  if (variant === 'A' || units.length < 2) return units.slice();
  let best = pickConclusion(units);
  if (best === 0) best = units.length - 1; // 保证两版顺序不同
  return [units[best], ...units.filter((_, index) => index !== best)];
}

function decorate(unit, index, context) {
  const { style, platform, variant, useOrdinals } = context;
  const clean = stripPunct(unit);
  if (style === '短句') return clean;

  const profile = PLATFORM_PROFILES[platform];
  const connectors = profile.connectors[style] || [];
  const list = variant === 'A' ? connectors : connectors.slice().reverse();
  const pick = (offset) => (list.length ? list[offset % list.length] : '');
  const lead = startsWithLead(clean);

  if (style === '知识讲解') {
    /* 原文已有自己的顺序、或只有一两句、或开头是客套话时，不再硬加“第一、第二” */
    if (!useOrdinals) return clean;
    if (ORDINALS[index]) return `${ORDINALS[index]}，${clean}`;
    return lead ? clean : pick(index - 1) + clean;
  }

  if (style === '个人观点') {
    if (index === 0) return clean; // 开头交给钩子，避免“我的看法”说两遍
    return lead ? clean : pick(index - 1) + clean;
  }

  if (style === '带货种草') {
    if (index === 0) return clean; // 同上，钩子已经交代适用场景
    return lead ? clean : pick(index - 1) + clean;
  }

  return clean;
}

function buildTitle({ platform, style, core, variant }) {
  const profile = PLATFORM_PROFILES[platform];
  const base = clipClause(core, platform === '小红书' ? 24 : 22);
  const tag = style === '带货种草' || style === '个人观点' ? `｜${STYLE_TAGS[style]}` : '';
  return `${profile.titles[variant](base)}${tag}`;
}

function buildTopics({ platform, style, variant }) {
  const table = PLATFORM_PROFILES[platform].topics;
  const tags = table[style] || [];
  const base = table.base;
  const list = variant === 'A'
    ? [base[0], tags[0], base[1]]
    : [tags[1], base[2], base[0]];
  return Array.from(new Set(list.filter(Boolean)));
}

function buildIntro({ platform, core, variant }) {
  return PLATFORM_PROFILES[platform].intros[variant](clipClause(core, 22));
}

function deviationWarnings({ chars, estimatedSeconds, target, style }) {
  const warnings = [];
  if (!target) return warnings;

  if (target.unit === '字') {
    const diff = Math.abs(chars - target.value) / target.value;
    if (diff > DEVIATION_LIMIT) {
      warnings.push({
        code: 'LENGTH_DEVIATION',
        level: '提醒',
        message: `当前正文 ${chars} 字，与目标 ${target.value} 字相差 ${Math.round(diff * 100)}%，超过 10%，建议删减或补充后再配音。`,
        target: { unit: target.unit, value: target.value },
        actual: chars,
      });
    }
  } else {
    const diff = Math.abs(estimatedSeconds - target.value) / target.value;
    if (diff > DEVIATION_LIMIT) {
      warnings.push({
        code: 'LENGTH_DEVIATION',
        level: '提醒',
        message: `当前估算 ${estimatedSeconds} 秒，与目标 ${target.value} 秒相差 ${Math.round(diff * 100)}%，超过 10%，建议删减或补充后再配音。`,
        target: { unit: target.unit, value: target.value },
        actual: estimatedSeconds,
      });
    }
  }

  if (style === '带货种草') {
    warnings.push({
      code: 'STYLE_NOTICE',
      level: '提醒',
      message: '带货稿不要添加没有发生过的使用体验、效果对比或他人背书；价格与售后信息请自行核对。',
    });
  }

  return warnings;
}

function buildVariant(context, variant) {
  const { sentences, platform, style, target } = context;
  const profile = PLATFORM_PROFILES[platform];
  const ordered = orderUnits(sentences, variant);
  const hasExplicitOrder = sentences.some((unit) => STEP_MARKERS.test(stripPunct(unit)));
  const useOrdinals = !hasExplicitOrder && sentences.length >= 3 && !startsWithLead(stripPunct(sentences[0]));
  const hook = variant === 'A' ? profile.hooks[style] : profile.questions[style];
  const head = /[？?！!]$/.test(hook) ? hook : `${hook}。`;

  const parts = [];
  ordered.forEach((sentence, index) => {
    if (style === '短句') {
      for (const fragment of splitFragments(sentence)) parts.push(stripPunct(fragment));
      return;
    }
    parts.push(decorate(sentence, index, { style, platform, variant, useOrdinals }));
  });
  const body = parts.join('。') + '。';
  const text = `${head}${body}${profile.closers[variant]}`;

  const chars = countChars(text);
  const estimatedSeconds = Math.round((chars / CHARS_PER_SECOND) * 10) / 10;
  const core = stripPunct(sentences[pickConclusion(sentences)]);

  return {
    id: variant,
    label: variant === 'A' ? '直给版' : '拆解版',
    text,
    title: buildTitle({ platform, style, core, variant }),
    topics: buildTopics({ platform, style, variant }),
    intro: buildIntro({ platform, core, variant }),
    warnings: [...scanRisks(text), ...deviationWarnings({ chars, estimatedSeconds, target, style })],
    chars,
    estimatedSeconds,
  };
}

/* ------------------------------- 入参校验 ------------------------------- */

function readTarget(raw) {
  if (raw === undefined || raw === null) return { target: { ...DEFAULT_TARGET }, error: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { target: null, error: '目标长度格式不对，应为 {"unit":"秒","value":60}。' };
  }
  const unit = raw.unit;
  const value = raw.value;
  if (unit !== '秒' && unit !== '字') {
    return { target: null, error: '目标单位只能是“秒”或“字”。' };
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return { target: null, error: '目标数值必须是大于 0 的数字。' };
  }
  return { target: { unit, value }, error: null };
}

/* ------------------------------- 主流程 ------------------------------- */

function handleRewrite(input) {
  const platform = input.platform;
  if (typeof platform !== 'string' || !PLATFORM_PROFILES[platform]) {
    return fail('UNKNOWN_PLATFORM', '平台只支持抖音、快手、小红书。', ['选择抖音', '选择快手', '选择小红书'], {
      got: typeof platform === 'string' ? platform : typeof platform,
    });
  }

  const style = input.style === undefined ? '知识讲解' : input.style;
  if (typeof style !== 'string' || !STYLES.includes(style)) {
    return fail('UNKNOWN_STYLE', '风格只支持短句、知识讲解、带货种草、个人观点。', ['换成知识讲解', '换成短句'], {
      got: typeof style === 'string' ? style : typeof style,
    });
  }

  if (typeof input.text !== 'string') {
    return fail('BAD_INPUT', '缺少要改写的原文，text 必须是文本。', ['粘贴口播原文后再试'], {
      got: typeof input.text,
    });
  }

  const text = normalizeText(input.text);
  if (text.length === 0) {
    return fail('BAD_INPUT', '原文是空的，没有可改写的内容。', ['粘贴口播原文后再试', '先从视频提取文案'], {});
  }

  const chars = countChars(text);
  const sentences = splitSentences(text);
  if (chars < MIN_CHARS || sentences.length < 2) {
    return fail(
      'TEXT_TOO_SHORT',
      `原文只有 ${chars} 字、${sentences.length} 句，太短，凑不出两版有差别的口播稿。`,
      ['补充一段完整的口播原文', '先粘贴视频文案再改写', '把要点写成两三句话再来'],
      { chars, sentences: sentences.length, minChars: MIN_CHARS }
    );
  }

  const { target, error } = readTarget(input.target);
  if (error) return fail('BAD_INPUT', error, ['目标长度填 30 或 60 秒', '目标长度填 120 字'], {});

  const context = { sentences, platform, style, target };
  const variants = [buildVariant(context, 'A'), buildVariant(context, 'B')];

  return ok({
    mode: '离线草稿',
    platform,
    style,
    target,
    variants,
    disclaimer: DISCLAIMER,
  });
}

function handleVoice(input) {
  if (input.voiceAuthorized !== true) {
    return fail('NO_RIGHTS', '没有确认声音授权，不能进入克隆流程。', ['先确认这段声音归本人所有或有书面授权'], {
      authorized: input.authorized === true,
      voiceAuthorized: input.voiceAuthorized === true,
    });
  }

  const samplePath = input.samplePath;
  if (typeof samplePath !== 'string' || samplePath.trim().length === 0) {
    return fail('NO_SAMPLE', '没有声音样本路径，无法做克隆检查。', ['选择一段已授权的本地音频后再试'], {});
  }

  const durationMs = input.durationMs;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs)) {
    return fail('DURATION_OUT_OF_RANGE', `声音样本时长必须在 ${VOICE_MIN_MS}～${VOICE_MAX_MS} 毫秒之间。`, [
      '重新录 30 秒到 2 分钟',
      '换一段更长的授权音频',
    ], { got: typeof durationMs });
  }
  if (durationMs < VOICE_MIN_MS || durationMs > VOICE_MAX_MS) {
    return fail(
      'DURATION_OUT_OF_RANGE',
      `声音样本 ${durationMs} 毫秒不在 ${VOICE_MIN_MS}～${VOICE_MAX_MS} 毫秒范围内。`,
      ['重新录 30 秒到 2 分钟', '换一段更长的授权音频'],
      { durationMs, minMs: VOICE_MIN_MS, maxMs: VOICE_MAX_MS }
    );
  }

  return fail(
    'NOT_CONNECTED',
    '声音授权、样本路径和时长都通过本机校验，但克隆能力还没接入这台电脑，本轮不能生成克隆试听。',
    [
      '先用原音试听确认声线',
      '等 DB-02 接入克隆后再试',
      '临时用系统朗读，但必须标成“合成语音”，不能标成克隆',
    ],
    { cloned: false, durationMs, check: 'LOCAL_RULES_PASSED' }
  );
}

async function run(input) {
  try {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      return fail('BAD_INPUT', '入参必须是对象，例如 {"action":"rewrite","authorized":true,...}。', ['按接口约定传对象'], {
        got: Array.isArray(input) ? 'array' : typeof input,
      });
    }

    const action = input.action;
    if (action !== 'rewrite' && action !== 'voice') {
      return fail('UNKNOWN_ACTION', 'action 只支持 rewrite（改稿）和 voice（声音检查）。', [
        '改稿请传 "rewrite"',
        '声音检查请传 "voice"',
      ], { got: typeof action === 'string' ? action : typeof action });
    }

    if (input.authorized !== true) {
      return fail('NO_RIGHTS', '没有确认素材使用权，不进入处理。', ['先确认这段口播归本人所有或有书面授权'], {
        authorized: input.authorized === true,
      });
    }

    return action === 'rewrite' ? handleRewrite(input) : handleVoice(input);
  } catch (error) {
    return fail('INTERNAL', `处理时出错：${error && error.message ? error.message : '未知错误'}`, [
      '重试一次',
      '检查输入是否为纯文本',
    ], {});
  }
}

module.exports = {
  run,
  PLATFORMS: Object.keys(PLATFORM_PROFILES),
  STYLES,
  CHARS_PER_SECOND,
  DEVIATION_LIMIT,
  MIN_CHARS,
  VOICE_MIN_MS,
  VOICE_MAX_MS,
  DEFAULT_TARGET,
  DISCLAIMER,
  scanRisks,
  countChars,
  splitSentences,
};

/* 直接运行时打印一份示例，供人工核对与留证据 */
if (require.main === module) {
  if (process.argv.includes('--help')) {
    console.log('用法：node index.cjs [--demo]');
    console.log('  --demo  打印一份离线示例（虚构文本，不联网）');
    process.exit(0);
  }
  (async () => {
    const sample = {
      action: 'rewrite',
      authorized: true,
      platform: '抖音',
      style: '知识讲解',
      text: '大家好，今天讲手机拍口播怎么稳住画面。第一步，把手机固定在桌面上，别用手举着。第二步，镜头高度和眼睛平齐，距离大概 1 米。第三步，光源放在正前方，亮度调到 60% 左右。按 3 步调整，画面抖动会明显减少。',
      target: { unit: '秒', value: 30 },
    };
    const result = await run(sample);
    console.log(JSON.stringify(result, null, 2));
  })();
}
