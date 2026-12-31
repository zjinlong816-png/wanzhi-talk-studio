'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCaptions } = require('../index.cjs');

test('SRT：BOM、CRLF、逗号毫秒、序号与多行，保留时间与数字否定', () => {
  const srt = '\uFEFF1\r\n00:00:00,000 --> 00:00:01,500\r\n明天上午10:30见面。\r\n画面比例是16:09。\r\n\r\n'
    + '2\r\n00:00:01,500 --> 00:00:03,200\r\n费用是1,200.50元，不要重复缴费。\r\n';
  const res = parseCaptions(srt);
  assert.equal(res.ok, true);
  assert.deepEqual(res.segments, [
    { startMs: 0, endMs: 1500, text: '明天上午10:30见面。\n画面比例是16:09。' },
    { startMs: 1500, endMs: 3200, text: '费用是1,200.50元，不要重复缴费。' },
  ]);
  assert.equal(res.text, '明天上午10:30见面。\n画面比例是16:09。\n费用是1,200.50元，不要重复缴费。');
  assert.ok(res.text.includes('不要'));
});

test('VTT：WEBVTT 头、点毫秒、cue 标识、NOTE/STYLE 与 settings', () => {
  const vtt = [
    'WEBVTT',
    '',
    'NOTE 自造测试注释',
    '',
    'STYLE',
    '::cue { color: yellow; }',
    '',
    'cue-1',
    '00:00:01.000 --> 00:00:02.500 align:start position:0%',
    '先打开抖音再点击发布。',
    '',
    '00:00:02.500 --> 00:00:04.000',
    '别改成别的比例，保持16:09。',
  ].join('\n');
  const res = parseCaptions(vtt);
  assert.equal(res.ok, true);
  assert.deepEqual(res.segments, [
    { startMs: 1000, endMs: 2500, text: '先打开抖音再点击发布。' },
    { startMs: 2500, endMs: 4000, text: '别改成别的比例，保持16:09。' },
  ]);
  assert.ok(res.text.includes('别改成'));
});

test('去样式标签与实体转义，保留数字与否定', () => {
  const srt = [
    '1',
    '00:00:00,000 --> 00:00:02,000',
    '{\\an8}<i><font color="#fff">不是10:30，是1,200.50元</font></i> &nbsp;不要改。',
  ].join('\n');
  const res = parseCaptions(srt);
  assert.equal(res.ok, true);
  assert.equal(res.segments[0].text, '不是10:30，是1,200.50元  不要改。');
});

test('毫秒点逗号混用与 1~3 位毫秒', () => {
  const srt = [
    '1',
    '00:00:00.5 --> 00:00:01,25',
    '第一句。',
    '',
    '2',
    '00:00:01,250 --> 00:00:02.500',
    '第二句。',
  ].join('\n');
  const res = parseCaptions(srt);
  assert.equal(res.ok, true);
  assert.deepEqual(res.segments.map((s) => [s.startMs, s.endMs]), [[500, 1250], [1250, 2500]]);
});

test('拒绝空白、非字符串与过大输入', () => {
  for (const input of ['', '   \n\r\t ', null, undefined, 123]) {
    const res = parseCaptions(input);
    assert.equal(res.ok, false, String(input));
    assert.equal(res.code, 'EMPTY_INPUT');
    assert.ok(/[\u3400-\u9fff]/.test(res.message));
  }
  const huge = '1\n00:00:00,000 --> 00:00:01,000\n' + '字'.repeat(300 * 1024);
  const big = parseCaptions(huge);
  assert.equal(big.ok, false);
  assert.equal(big.code, 'TOO_LARGE');
});

test('拒绝乱序、负时长、超过 5 分钟与非法时间', () => {
  const cases = [
    ['1\n00:00:02,000 --> 00:00:03,000\n第二句。\n\n2\n00:00:01,000 --> 00:00:02,000\n第一句。', 'OUT_OF_ORDER'],
    ['1\n00:00:03,000 --> 00:00:02,000\n倒退。', 'NEGATIVE_DURATION'],
    ['1\n00:00:02,000 --> 00:00:02,000\n零时长。', 'NEGATIVE_DURATION'],
    ['1\n00:00:00,000 --> 00:05:01,000\n超长。', 'TOO_LONG'],
    ['1\n00:75:01,000 --> 00:75:02,000\n非法分秒。', 'INVALID_TIME'],
  ];
  for (const [input, code] of cases) {
    const res = parseCaptions(input);
    assert.equal(res.ok, false, input);
    assert.equal(res.code, code, input);
    assert.ok(/[\u3400-\u9fff]/.test(res.message));
  }
});

test('不能误把普通稿当字幕', () => {
  const plain = '10:30 开始上课，下午结束。\n画面比例是16:09，费用1,200.50元，先打开抖音再点击发布。';
  const res = parseCaptions(plain);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'NOT_CAPTIONS');
  assert.ok(/[\u3400-\u9fff]/.test(res.message));
});

test('只有时间轴没有文字时拒绝', () => {
  const res = parseCaptions('1\n00:00:00,000 --> 00:00:01,000\n\n');
  assert.equal(res.ok, false);
  assert.equal(res.code, 'EMPTY_CAPTIONS');
});
