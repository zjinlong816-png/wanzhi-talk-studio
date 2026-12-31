'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const voice = require('../index.cjs');

/* 虚构样本路径，不使用真实音频 */

function voiceInput(overrides) {
  return Object.assign(
    {
      action: 'voice',
      authorized: true,
      voiceAuthorized: true,
      samplePath: 'D:\\testdata\\虚拟样本\\sample-01.wav',
      durationMs: 45000,
    },
    overrides || {}
  );
}

test('声音授权缺一不可：素材授权 + 声音授权', async () => {
  const noMaterial = await voice.run(voiceInput({ authorized: false }));
  assert.equal(noMaterial.ok, false);
  assert.equal(noMaterial.code, 'NO_RIGHTS');

  const noVoice = await voice.run(voiceInput({ voiceAuthorized: false }));
  assert.equal(noVoice.ok, false);
  assert.equal(noVoice.code, 'NO_RIGHTS');
  assert.ok(noVoice.message.includes('声音授权'));

  const missingVoice = await voice.run(voiceInput({ voiceAuthorized: undefined }));
  assert.equal(missingVoice.ok, false);
  assert.equal(missingVoice.code, 'NO_RIGHTS');

  const stringTrue = await voice.run(voiceInput({ voiceAuthorized: 'true' }));
  assert.equal(stringTrue.code, 'NO_RIGHTS', '字符串 true 不算授权');
});

test('缺样本路径直接拒绝', async () => {
  for (const value of [undefined, '', '   ', 123]) {
    const result = await voice.run(voiceInput({ samplePath: value }));
    assert.equal(result.ok, false);
    assert.equal(result.code, 'NO_SAMPLE');
    assert.ok(result.actions.length > 0);
  }
});

test('时长边界 30000～120000 毫秒', async () => {
  const boundary = [
    [29999, false],
    [30000, true],
    [45000, true],
    [120000, true],
    [120001, false],
    [0, false],
    [-1000, false],
  ];
  for (const [durationMs, allowed] of boundary) {
    const result = await voice.run(voiceInput({ durationMs }));
    if (allowed) {
      assert.equal(result.code, 'NOT_CONNECTED', durationMs + ' 毫秒应通过校验');
    } else {
      assert.equal(result.code, 'DURATION_OUT_OF_RANGE', durationMs + ' 毫秒应被拦截');
      assert.ok(result.data.minMs === 30000 && result.data.maxMs === 120000);
    }
  }
});

test('时长不是数字也拦住', async () => {
  for (const value of [undefined, null, '45000', NaN, Infinity]) {
    const result = await voice.run(voiceInput({ durationMs: value }));
    assert.equal(result.ok, false);
    assert.equal(result.code, 'DURATION_OUT_OF_RANGE');
  }
});

test('校验通过也只回 NOT_CONNECTED，绝不冒充已克隆', async () => {
  const result = await voice.run(voiceInput());
  assert.equal(result.ok, false);
  assert.equal(result.code, 'NOT_CONNECTED');
  assert.equal(result.data.cloned, false);
  assert.ok(result.message.includes('还没接入'));
  assert.ok(!result.message.includes('已克隆'));
  assert.ok(result.actions.some((item) => item.includes('合成语音')));
  assert.ok(result.actions.some((item) => item.includes('原音')));
});

test('声音分支不返回草稿字段，也不写数据库', async () => {
  const result = await voice.run(voiceInput());
  assert.equal(result.data.variants, undefined);
  assert.equal(result.data.mode, undefined);
  const keys = Object.keys(result.data).sort();
  assert.deepEqual(keys, ['check', 'cloned', 'durationMs']);
  assert.equal(result.data.check, 'LOCAL_RULES_PASSED');
});

test('声音分支结果稳定可序列化', async () => {
  const first = await voice.run(voiceInput({ durationMs: 60000 }));
  const second = await voice.run(voiceInput({ durationMs: 60000 }));
  assert.deepEqual(first, second);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), first);
});
