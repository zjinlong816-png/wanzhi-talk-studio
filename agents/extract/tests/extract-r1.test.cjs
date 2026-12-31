'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../index.cjs');

const BASE = { action: 'extract', authorized: true, share: 'https://v.douyin.com/abc/' };

test('正文数字与比例原样保留，不被误判为时间标记', async () => {
  const res = await run({ ...BASE, transcript: '明天上午10:30见面。画面比例是16:09。' });
  assert.equal(res.ok, true);
  assert.equal(res.data.text, '明天上午10:30见面。画面比例是16:09。');
});

test('仅剔除行首确定字幕时间标记，正文时间数字不动', async () => {
  const res = await run({
    ...BASE,
    transcript: '[00:01.20] 明天上午10:30见面。\n00:03 画面比例是16:09。',
  });
  assert.equal(res.ok, true);
  assert.equal(res.data.text, '明天上午10:30见面。画面比例是16:09。');
});

test('指令正文完整保留，不误删“打开抖音”等操作词', async () => {
  const res = await run({ ...BASE, transcript: '先打开抖音再点击发布。一定要注意检查内容。' });
  assert.equal(res.ok, true);
  assert.equal(res.data.text, '先打开抖音再点击发布。一定要注意检查内容。');
});

test('正文与分享尾巴共存时只删尾巴，正文原字保留', async () => {
  const res = await run({
    ...BASE,
    transcript: '先打开抖音再点击发布。一定要注意检查内容。复制打开抖音看看 https://v.douyin.com/abc/ #拍摄 @小明',
  });
  assert.equal(res.ok, true);
  assert.equal(res.data.text, '先打开抖音再点击发布。一定要注意检查内容。');
});

test('纯推广引导不冒充口播，仍返回 NO_TRANSCRIPT 与两个兜底', async () => {
  for (const transcript of [
    '复制打开抖音，看这里 https://v.douyin.com/abc/ #拍摄技巧',
    '长按复制口令 abcdef:/ 打开抖音App',
    '分享口令 8.09 复制打开小红书',
  ]) {
    const res = await run({ ...BASE, transcript });
    assert.equal(res.ok, false, transcript);
    assert.equal(res.code, 'NO_TRANSCRIPT', transcript);
    assert.equal(res.data.platform, '抖音');
    assert.equal(res.data.url, 'https://v.douyin.com/abc/');
    assert.ok(res.actions.includes('上传视频提取'));
    assert.ok(res.actions.includes('手动粘贴文案'));
  }
});

test('限制非默认端口，合法链接与平台识别不受影响', async () => {
  const bad = [
    'https://v.douyin.com:8443/abc/',
    'http://v.kuaishou.com:8080/xyz',
    'https://xhslink.com:4430/a/BcD',
  ];
  for (const share of bad) {
    const res = await run({ ...BASE, share, transcript: '明天上午10:30见面。' });
    assert.equal(res.ok, false, share);
    assert.equal(res.code, 'NON_DEFAULT_PORT', share);
  }

  for (const share of [
    'https://www.douyin.com:443/video/1',
    'http://www.douyin.com:80/video/1',
    'https://v.douyin.com/abc/',
  ]) {
    const res = await run({ ...BASE, share, transcript: '明天上午10:30见面。' });
    assert.equal(res.ok, true, share);
    assert.equal(res.data.platform, '抖音');
    assert.equal(res.data.url, share);
    assert.equal(res.data.text, '明天上午10:30见面。');
  }
});

test('缺字幕兜底在端口限制后仍完整', async () => {
  const res = await run({ ...BASE, share: 'https://v.kuaishou.com/xyz', transcript: '' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'NO_TRANSCRIPT');
  assert.equal(res.data.platform, '快手');
  assert.equal(res.data.url, 'https://v.kuaishou.com/xyz');
  assert.ok(res.actions.includes('上传视频提取'));
  assert.ok(res.actions.includes('手动粘贴文案'));
});
