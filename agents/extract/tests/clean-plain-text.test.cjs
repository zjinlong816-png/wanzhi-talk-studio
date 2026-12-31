'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanPlainText, run } = require('../index.cjs');

test('普通行首时间不被当成时间码删掉', () => {
  const input = '10:30 开始上课，下午结束。';
  assert.equal(cleanPlainText(input), input);
});

test('段落中的比例、金额与操作词原样保留', () => {
  const input = '画面比例是16:09，费用是1,200.50元。\n先打开抖音再点击发布。一定要注意检查内容。';
  assert.equal(cleanPlainText(input), input);
});

test('仅剔除确切括号时间码', () => {
  const input = '[00:01.20] 明天上午10:30见面。【00:03】画面比例是16:09。(01:02:03.40) 费用1,200.50元。（00:05）打开抖音。';
  assert.equal(
    cleanPlainText(input),
    '明天上午10:30见面。画面比例是16:09。费用1,200.50元。打开抖音。'
  );
});

test('非括号行首时间码保留，不误删字幕时间文本', () => {
  assert.equal(cleanPlainText('00:03 第一，光线要稳。'), '00:03 第一，光线要稳。');
});

test('换行、全角空格与中文标点整理，保留段落结构', () => {
  const input = '大家好　今天聊拍摄\r\n\r\n第二,构图要干净??';
  assert.equal(cleanPlainText(input), '大家好，今天聊拍摄\n\n第二，构图要干净？');
});

test('空输入与非字符串输入安全返回空字符串', () => {
  assert.equal(cleanPlainText(''), '');
  assert.equal(cleanPlainText('   '), '');
  assert.equal(cleanPlainText(null), '');
  assert.equal(cleanPlainText(undefined), '');
});

test('cleanPlainText 独立导出，不影响现有 run 行为', async () => {
  const res = await run({
    action: 'extract',
    authorized: true,
    share: '看这里 https://v.douyin.com/abc/',
    transcript: '大家好　今天聊拍摄。',
  });
  assert.deepEqual(res, {
    ok: true,
    data: { platform: '抖音', url: 'https://v.douyin.com/abc/', text: '大家好，今天聊拍摄。' },
  });
});
