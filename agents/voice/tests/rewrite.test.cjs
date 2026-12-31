'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const voice = require('../index.cjs');

/* 全部为虚构文本，不含真实人物、真实账号或真实素材 */

const SAMPLE =
  '大家好，今天讲手机拍口播怎么稳住画面。第一步，把手机固定在桌面上，别用手举着。第二步，镜头高度和眼睛平齐，距离大概 1 米。第三步，光源放在正前方，亮度调到 60% 左右。按 3 步调整，画面抖动会明显减少。';

function input(overrides) {
  return Object.assign(
    {
      action: 'rewrite',
      authorized: true,
      platform: '抖音',
      style: '知识讲解',
      text: SAMPLE,
      target: { unit: '秒', value: 30 },
    },
    overrides || {}
  );
}

function bigrams(text) {
  const chars = Array.from(text.replace(/[\s\p{P}\p{S}]/gu, ''));
  const set = new Set();
  for (let i = 0; i < chars.length - 1; i += 1) set.add(chars[i] + chars[i + 1]);
  return set;
}

function jaccard(a, b) {
  let common = 0;
  for (const item of a) if (b.has(item)) common += 1;
  const union = a.size + b.size - common;
  return union === 0 ? 1 : common / union;
}

test('三平台都能出两版草稿，字段齐全', async () => {
  for (const platform of ['抖音', '快手', '小红书']) {
    const result = await voice.run(input({ platform }));
    assert.equal(result.ok, true, platform + ' 应成功');
    assert.equal(result.data.mode, '离线草稿');
    assert.equal(result.data.platform, platform);
    assert.ok(Array.isArray(result.data.variants));
    assert.ok(result.data.variants.length >= 2, platform + ' 至少两版');
    for (const variant of result.data.variants) {
      assert.equal(typeof variant.text, 'string');
      assert.ok(variant.text.length > 0);
      assert.equal(typeof variant.title, 'string');
      assert.ok(variant.title.length > 0);
      assert.ok(Array.isArray(variant.topics) && variant.topics.length >= 2);
      for (const topic of variant.topics) assert.equal(typeof topic, 'string');
      assert.equal(typeof variant.intro, 'string');
      assert.ok(variant.intro.length > 0);
      assert.ok(Array.isArray(variant.warnings));
      assert.equal(typeof variant.chars, 'number');
      assert.ok(variant.chars > 0);
      assert.equal(typeof variant.estimatedSeconds, 'number');
      assert.ok(variant.estimatedSeconds > 0);
    }
    assert.ok(result.data.disclaimer.includes('不承诺过审'));
  }
});

test('不同平台的开头、话题、简介确实不同', async () => {
  const results = {};
  for (const platform of ['抖音', '快手', '小红书']) {
    results[platform] = await voice.run(input({ platform }));
  }
  const titles = new Set(['抖音', '快手', '小红书'].map((p) => results[p].data.variants[0].title));
  const intros = new Set(['抖音', '快手', '小红书'].map((p) => results[p].data.variants[0].intro));
  const topics = new Set(['抖音', '快手', '小红书'].map((p) => results[p].data.variants[0].topics.join('|')));
  const hooks = new Set(['抖音', '快手', '小红书'].map((p) => results[p].data.variants[0].text.slice(0, 6)));
  assert.equal(titles.size, 3);
  assert.equal(intros.size, 3);
  assert.equal(topics.size, 3);
  assert.equal(hooks.size, 3);
});

test('四种风格都能出稿，正文互不相同', async () => {
  const texts = new Set();
  for (const style of voice.STYLES) {
    const result = await voice.run(input({ style }));
    assert.equal(result.ok, true, style + ' 应成功');
    assert.equal(result.data.style, style);
    assert.equal(result.data.variants.length, 2);
    texts.add(result.data.variants[0].text);
  }
  assert.equal(texts.size, 4);
});

test('短句风格按碎句输出，句子条数多于知识讲解', async () => {
  const short = await voice.run(input({ style: '短句' }));
  const lesson = await voice.run(input({ style: '知识讲解' }));
  const count = (text) => text.split('。').filter((item) => item.trim().length > 0).length;
  assert.ok(count(short.data.variants[0].text) > count(lesson.data.variants[0].text));
});

test('两版有明显差别：正文、标题、话题、结尾都不同', async () => {
  const result = await voice.run(input());
  const [a, b] = result.data.variants;
  assert.notEqual(a.text, b.text);
  assert.notEqual(a.title, b.title);
  assert.notEqual(a.topics.join('|'), b.topics.join('|'));
  assert.notEqual(a.text.slice(-12), b.text.slice(-12));
  const sim = jaccard(bigrams(a.text), bigrams(b.text));
  assert.ok(sim < 0.9, '两版相似度应低于 0.9，实际 ' + sim.toFixed(3));
});

test('数字与原句都保留，不改事实', async () => {
  const result = await voice.run(input());
  const sentences = voice.splitSentences(SAMPLE).map((s) => s.replace(/[。！？!?，,、；;：:\s]+$/, ''));
  const digits = SAMPLE.match(/\d+(?:\.\d+)?/g) || [];
  assert.ok(digits.length >= 3);
  for (const variant of result.data.variants) {
    for (const digit of digits) {
      assert.ok(variant.text.includes(digit), '缺少数字 ' + digit);
    }
    for (const sentence of sentences) {
      assert.ok(variant.text.includes(sentence), '缺少原句：' + sentence);
    }
  }
});

test('估时按每秒 4 字，字数去标点空白', async () => {
  const result = await voice.run(input());
  for (const variant of result.data.variants) {
    assert.ok(Math.abs(variant.estimatedSeconds - variant.chars / 4) <= 0.06);
    assert.equal(variant.chars, voice.countChars(variant.text));
    const raw = Array.from(variant.text).length;
    assert.ok(variant.chars < raw, '字数应小于含标点的原始长度');
  }
});

test('敏感词与百分比承诺都要标出位置', async () => {
  const risky =
    '这个方法绝对有效，100%见效，用一次就根治。今天聊聊在家拍视频的三个小办法，第一个把手机放稳，第二个调好灯光，第三个多练两遍。';
  const result = await voice.run(input({ text: risky, style: '短句' }));
  assert.equal(result.ok, true);
  for (const variant of result.data.variants) {
    const terms = variant.warnings.filter((w) => w.code === 'RISK_WORD' || w.code === 'RISK_PATTERN');
    const found = terms.map((w) => w.term);
    assert.ok(found.includes('绝对有效'), '应标出绝对有效');
    assert.ok(found.includes('100%见效'), '应标出百分比承诺');
    assert.ok(found.includes('根治'), '应标出根治');
    for (const warning of terms) {
      assert.equal(variant.text.slice(warning.start, warning.end), warning.term, '位置必须对准');
      assert.ok(warning.sentence >= 1);
      assert.equal(typeof warning.suggestion, 'string');
    }
  }
});

test('带货种草风格附带体验提醒', async () => {
  const result = await voice.run(input({ style: '带货种草' }));
  for (const variant of result.data.variants) {
    const notice = variant.warnings.filter((w) => w.code === 'STYLE_NOTICE');
    assert.equal(notice.length, 1);
    assert.ok(notice[0].message.includes('使用体验'));
  }
});

test('两种目标长度都接受，秒与字各测一次', async () => {
  const bySecond = await voice.run(input({ target: { unit: '秒', value: 60 } }));
  const byChar = await voice.run(input({ target: { unit: '字', value: 120 } }));
  assert.equal(bySecond.ok, true);
  assert.equal(byChar.ok, true);
  assert.equal(bySecond.data.target.unit, '秒');
  assert.equal(byChar.data.target.unit, '字');
});

test('偏差超过 10% 给提醒，正好命中时不给', async () => {
  const base = await voice.run(input());
  const exact = base.data.variants[0].chars;

  const matched = await voice.run(input({ target: { unit: '字', value: exact } }));
  const matchedWarnings = matched.data.variants[0].warnings.filter((w) => w.code === 'LENGTH_DEVIATION');
  assert.equal(matchedWarnings.length, 0, '字数刚好命中不应提醒');

  const far = await voice.run(input({ target: { unit: '字', value: exact * 3 } }));
  const farWarnings = far.data.variants[0].warnings.filter((w) => w.code === 'LENGTH_DEVIATION');
  assert.equal(farWarnings.length, 1, '偏离 200% 必须提醒');
  assert.ok(farWarnings[0].message.includes('超过 10%'));

  const seconds = await voice.run(input({ target: { unit: '秒', value: 120 } }));
  const secondWarnings = seconds.data.variants[0].warnings.filter((w) => w.code === 'LENGTH_DEVIATION');
  assert.equal(secondWarnings.length, 1);
});

test('未授权直接拒绝，不产出草稿', async () => {
  for (const value of [false, undefined, 'true']) {
    const result = await voice.run(input({ authorized: value }));
    assert.equal(result.ok, false);
    assert.equal(result.code, 'NO_RIGHTS');
    assert.equal(result.data.variants, undefined);
    assert.ok(result.actions.length > 0);
  }
});

test('正文过短不凑数', async () => {
  const short = await voice.run(input({ text: '你好呀' }));
  assert.equal(short.ok, false);
  assert.equal(short.code, 'TEXT_TOO_SHORT');
  assert.equal(short.data.variants, undefined);

  const singleSentence = await voice.run(input({ text: '今天想跟你聊聊在家用手机拍口播时把画面稳住并且不抖的几个实际办法' }));
  assert.equal(singleSentence.ok, false);
  assert.equal(singleSentence.code, 'TEXT_TOO_SHORT');

  const blank = await voice.run(input({ text: '  　\n  ' }));
  assert.equal(blank.ok, false);
  assert.equal(blank.code, 'BAD_INPUT');
});

test('参数错误分别给出代号，不让坏输入进流程', async () => {
  assert.equal((await voice.run(input({ action: 'publish' }))).code, 'UNKNOWN_ACTION');
  assert.equal((await voice.run({ authorized: true, platform: '抖音' })).code, 'UNKNOWN_ACTION');
  assert.equal((await voice.run(input({ platform: '视频号' }))).code, 'UNKNOWN_PLATFORM');
  assert.equal((await voice.run(input({ style: '带货' }))).code, 'UNKNOWN_STYLE');
  assert.equal((await voice.run(input({ text: 123 }))).code, 'BAD_INPUT');
  assert.equal((await voice.run(input({ target: { unit: '分钟', value: 1 } }))).code, 'BAD_INPUT');
  assert.equal((await voice.run(input({ target: { unit: '秒', value: -1 } }))).code, 'BAD_INPUT');
  assert.equal((await voice.run(input({ target: '60秒' }))).code, 'BAD_INPUT');
  assert.equal((await voice.run('改写这段')).code, 'BAD_INPUT');
  assert.equal((await voice.run(null)).code, 'BAD_INPUT');
});

test('同一输入结果稳定，可 JSON 往返', async () => {
  const first = await voice.run(input());
  const second = await voice.run(input());
  assert.deepEqual(first, second);
  const roundTrip = JSON.parse(JSON.stringify(first));
  assert.deepEqual(roundTrip, first);
  assert.ok(first.data.variants[0].text.includes('\u3000') === false);
});

test('默认目标是知识讲解 30 秒', async () => {
  const result = await voice.run({ action: 'rewrite', authorized: true, platform: '抖音', text: SAMPLE });
  assert.equal(result.ok, true);
  assert.equal(result.data.style, '知识讲解');
  assert.deepEqual(result.data.target, { unit: '秒', value: 30 });
});
