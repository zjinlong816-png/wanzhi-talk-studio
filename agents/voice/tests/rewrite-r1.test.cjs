'use strict';

/* DB-01R1 返修用例：数字与比例不被拆断、正文与简介不带编辑指导语、旧接口兼容 */

const test = require('node:test');
const assert = require('node:assert/strict');
const voice = require('../index.cjs');

const R1_TEXT = '早上10:30开会。先读第3页，再看第二页，费用是12.50元，不要重复缴费。';
const R2_TEXT = '画面按 16:9 拍，报价是 1,200.50 元，别自己先付款。今天先讲清楚，再给结论。';

function input(overrides) {
  return Object.assign(
    {
      action: 'rewrite',
      authorized: true,
      platform: '抖音',
      style: '知识讲解',
      text: R1_TEXT,
      target: { unit: '秒', value: 30 },
    },
    overrides || {}
  );
}

const FORBIDDEN_GUIDANCE = [
  '可以直接删',
  '不顺口',
  '按你的语气',
  '你就改',
  '可以照着改',
  '慢慢读',
  '留着',
  '适合你的部分',
  '按自己的习惯',
  '自己拿主意',
];

test('四风格两版都不把 10:30 拆成 10。30，12.50 与否定词、步骤顺序保留', async () => {
  for (const style of voice.STYLES) {
    const result = await voice.run(input({ style }));
    assert.equal(result.ok, true, style + ' 应成功');
    assert.equal(result.data.variants.length, 2);
    for (const variant of result.data.variants) {
      const label = style + '/' + variant.id;
      assert.ok(variant.text.includes('10:30'), label + ' 丢了 10:30');
      assert.ok(!/10[。\s]*30/.test(variant.text), label + ' 把 10:30 拆开了：' + variant.text);
      assert.ok(variant.text.includes('12.50'), label + ' 丢了 12.50');
      assert.ok(variant.text.includes('第3页'), label + ' 丢了 第3页');
      assert.ok(variant.text.includes('第二页'), label + ' 丢了 第二页');
      assert.ok(variant.text.includes('不要重复缴费'), label + ' 丢了否定词');
      assert.ok(
        variant.text.indexOf('第3页') < variant.text.indexOf('第二页'),
        label + ' 步骤顺序被调换'
      );
    }
  }
});

test('比例 16:9 与千分位 1,200.50 原样保留', async () => {
  for (const style of voice.STYLES) {
    for (const platform of ['抖音', '快手', '小红书']) {
      const result = await voice.run(input({ style, platform, text: R2_TEXT }));
      assert.equal(result.ok, true, platform + '/' + style);
      for (const variant of result.data.variants) {
        const label = platform + '/' + style + '/' + variant.id;
        assert.ok(variant.text.includes('16:9'), label + ' 丢了 16:9：' + variant.text);
        assert.ok(!/16[。\s]*9/.test(variant.text), label + ' 把 16:9 拆开了');
        assert.ok(variant.text.includes('1,200.50'), label + ' 丢了 1,200.50');
        assert.ok(variant.text.includes('别'), label + ' 丢了否定词');
      }
    }
  }
});

test('两稿正文和简介都不带给编辑的指导语', async () => {
  for (const platform of ['抖音', '快手', '小红书']) {
    for (const style of voice.STYLES) {
      const result = await voice.run(input({ platform, style }));
      for (const variant of result.data.variants) {
        const label = platform + '/' + style + '/' + variant.id;
        for (const phrase of FORBIDDEN_GUIDANCE) {
          assert.ok(!variant.text.includes(phrase), label + ' 正文含“' + phrase + '”：' + variant.text);
          assert.ok(!variant.intro.includes(phrase), label + ' 简介含“' + phrase + '”：' + variant.intro);
        }
      }
    }
  }
});

test('离线标志、目标偏差与风险提醒还在', async () => {
  const result = await voice.run(input({ target: { unit: '字', value: 400 }, style: '带货种草' }));
  assert.equal(result.data.mode, '离线草稿');
  assert.ok(result.data.disclaimer.includes('不承诺过审'));
  for (const variant of result.data.variants) {
    const codes = variant.warnings.map((w) => w.code);
    assert.ok(codes.includes('LENGTH_DEVIATION'), '应提醒目标偏差');
    assert.ok(codes.includes('STYLE_NOTICE'), '带货稿应有体验提醒');
  }

  const risky = await voice.run(input({ text: R1_TEXT + '这套方法绝对有效。', target: { unit: '字', value: 60 } }));
  assert.equal(risky.ok, true);
  for (const variant of risky.data.variants) {
    assert.ok(variant.warnings.some((w) => w.code === 'RISK_WORD' && w.term === '绝对有效'));
  }
});

test('每句原话在一稿里只出现一次，不重复凑字数', async () => {
  const sentences = voice.splitSentences(R1_TEXT).map((s) => s.trim());
  for (const style of voice.STYLES) {
    const result = await voice.run(input({ style }));
    for (const variant of result.data.variants) {
      for (const sentence of sentences) {
        const occurrences = variant.text.split(sentence).length - 1;
        const label = style + '/' + variant.id;
        assert.ok(occurrences <= 1, label + ' 原句重复 ' + occurrences + ' 次：' + sentence);
      }
    }
  }
});

test('旧接口字段仍然齐全，声音分支行为不变', async () => {
  const rewrite = await voice.run(input());
  for (const key of ['mode', 'platform', 'style', 'target', 'variants', 'disclaimer']) {
    assert.ok(key in rewrite.data, '缺少字段 ' + key);
  }
  for (const variant of rewrite.data.variants) {
    for (const key of ['text', 'title', 'topics', 'intro', 'warnings', 'chars', 'estimatedSeconds']) {
      assert.ok(key in variant, '缺少字段 ' + key);
    }
  }

  const noRights = await voice.run({
    action: 'voice',
    authorized: true,
    voiceAuthorized: false,
    samplePath: 'D:\\testdata\\虚拟样本\\sample-01.wav',
    durationMs: 45000,
  });
  assert.equal(noRights.code, 'NO_RIGHTS');

  const notConnected = await voice.run({
    action: 'voice',
    authorized: true,
    voiceAuthorized: true,
    samplePath: 'D:\\testdata\\虚拟样本\\sample-01.wav',
    durationMs: 45000,
  });
  assert.equal(notConnected.code, 'NOT_CONNECTED');
  assert.equal(notConnected.data.cloned, false);
});
