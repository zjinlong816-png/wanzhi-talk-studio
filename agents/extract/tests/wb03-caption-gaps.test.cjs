'use strict';

// WB-03：自造 SRT/VTT 回归，逐句核对文字与毫秒，并对照本模块与只读 app/modules/extract.cjs。
// 只新增独立回归测试，不改任何功能代码，不读取个人素材。

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const own = require('../index.cjs');
const integrated = require(path.resolve(__dirname, '../../../app/modules/extract.cjs'));

const EXPECTED_SEGMENTS = [
  { startMs: 0, endMs: 1200, text: '明天上午10:30见面。' },
  { startMs: 1280, endMs: 2500, text: '费用是12.50元，不要重复缴费。' },
  { startMs: 2500, endMs: 3800, text: '零间隙这一句紧接上句。' },
  { startMs: 4120, endMs: 5000, text: '跨分钟前最后一句。' },
  { startMs: 60320, endMs: 61500, text: '跨分钟后第一句。' },
  { startMs: 61680, endMs: 62900, text: '180毫秒空隙这一句。' },
];

// 空隙依次为 80ms、0ms、320ms、跨分钟、180ms
const SRT = '\uFEFF' + [
  '1', '00:00:00,000 --> 00:00:01,200', '明天上午10:30见面。', '',
  '2', '00:00:01,280 --> 00:00:02,500', '费用是12.50元，不要重复缴费。', '',
  '3', '00:00:02,500 --> 00:00:03,800', '零间隙这一句紧接上句。', '',
  '4', '00:00:04,120 --> 00:00:05,000', '跨分钟前最后一句。', '',
  '5', '00:01:00,320 --> 00:01:01,500', '跨分钟后第一句。', '',
  '6', '00:01:01,680 --> 00:01:02,900', '180毫秒空隙这一句。', '',
].join('\r\n');

const VTT = [
  'WEBVTT', '',
  'cue-1', '00:00:00.000 --> 00:00:01.200', '明天上午10:30见面。', '',
  'cue-2', '00:00:01.280 --> 00:00:02.500', '费用是12.50元，不要重复缴费。', '',
  'cue-3', '00:00:02.500 --> 00:00:03.800', '零间隙这一句紧接上句。', '',
  'cue-4', '00:00:04.120 --> 00:00:05.000', '跨分钟前最后一句。', '',
  'cue-5', '00:01:00.320 --> 00:01:01.500', '跨分钟后第一句。', '',
  'cue-6', '00:01:01.680 --> 00:01:02.900', '180毫秒空隙这一句。', '',
].join('\n');

for (const [name, mod] of [['本模块 agents/extract', own], ['只读 app/modules/extract.cjs', integrated]]) {
  test(`${name}：SRT 逐句文字与毫秒、80/180/320 空隙、零间隙、跨分钟、10:30 与 12.50`, () => {
    const res = mod.parseCaptions(SRT);
    assert.equal(res.ok, true);
    assert.deepEqual(res.segments, EXPECTED_SEGMENTS);
    assert.equal(res.text, EXPECTED_SEGMENTS.map((s) => s.text).join('\n'));
    assert.equal(res.segments[1].startMs - res.segments[0].endMs, 80);
    assert.equal(res.segments[2].startMs - res.segments[1].endMs, 0);
    assert.equal(res.segments[3].startMs - res.segments[2].endMs, 320);
    assert.equal(res.segments[5].startMs - res.segments[4].endMs, 180);
    assert.ok(res.segments[4].startMs >= 60000);
    assert.ok(res.text.includes('10:30'));
    assert.ok(res.text.includes('12.50'));
    assert.ok(res.text.includes('不要'));
  });

  test(`${name}：VTT 逐句文字与毫秒与 SRT 完全一致`, () => {
    const res = mod.parseCaptions(VTT);
    assert.equal(res.ok, true);
    assert.deepEqual(res.segments, EXPECTED_SEGMENTS);
    assert.equal(res.text, EXPECTED_SEGMENTS.map((s) => s.text).join('\n'));
  });
}

test('对照差异一：空段字幕，本模块跳过空段，集成版整份拒绝', () => {
  const srt = [
    '1', '00:00:00,000 --> 00:00:01,000', '第一句。', '',
    '2', '00:00:01,080 --> 00:00:02,000', '',
    '3', '00:00:02,080 --> 00:00:03,000', '第三句。', '',
  ].join('\n');
  const a = own.parseCaptions(srt);
  const b = integrated.parseCaptions(srt);
  assert.equal(a.ok, true);
  assert.equal(a.segments.length, 2);
  assert.equal(b.ok, false);
  assert.equal(b.code, 'EMPTY_CAPTIONS');
});

test('对照差异二：畸形时间行，本模块未按错误时间拦截，集成版返回 INVALID_TIME', () => {
  const srt = [
    '1', '00:00:00,000 --> 00:00:01,000', '第一句。', '',
    '2', '00:00:1,080 --> bad', '第二句。', '',
  ].join('\n');
  const a = own.parseCaptions(srt);
  const b = integrated.parseCaptions(srt);
  assert.equal(a.ok, true);
  assert.equal(a.segments.length, 1);
  assert.equal(b.ok, false);
  assert.equal(b.code, 'INVALID_TIME');
});
