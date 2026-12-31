'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../index.cjs');

const BASE = { action: 'extract', authorized: true };

test('三平台分享链接识别并原样保留链接', async () => {
  const cases = [
    ['看这里 https://v.douyin.com/abc123/ 复制打开抖音', '抖音', 'https://v.douyin.com/abc123/'],
    ['快手 https://v.kuaishou.com/xyz9 看看', '快手', 'https://v.kuaishou.com/xyz9'],
    ['小红书 https://xhslink.com/a/BcDeFg 收藏', '小红书', 'https://xhslink.com/a/BcDeFg'],
  ];
  for (const [share, platform, url] of cases) {
    const res = await run({ ...BASE, share, transcript: '大家好　今天聊拍摄。' });
    assert.equal(res.ok, true, share);
    assert.equal(res.data.platform, platform);
    assert.equal(res.data.url, url);
    assert.equal(res.data.text, '大家好，今天聊拍摄。');
  }
});

test('官方主域与子域均可识别', async () => {
  const cases = [
    ['https://www.douyin.com/video/123456', '抖音'],
    ['https://www.kuaishou.com/short-video/abc', '快手'],
    ['https://www.xiaohongshu.com/explore/abc', '小红书'],
  ];
  for (const [url, platform] of cases) {
    const res = await run({ ...BASE, share: url, transcript: '今天讲三个拍摄要点。' });
    assert.equal(res.ok, true, url);
    assert.equal(res.data.platform, platform);
    assert.equal(res.data.url, url);
  }
});

test('拒绝仿冒域名', async () => {
  const fakes = [
    'https://v.douyin.com.evil.com/abc/',
    'https://v-douyin.com/abc/',
    'https://douyin.com.cn/abc/',
    'https://v.douyin.com@evil.com/abc/',
    'https://xiaohongshu.com.cn/a/b',
    'https://kuaishou.fake.net/xyz',
    'https://8.8.8.8/douyin',
  ];
  for (const share of fakes) {
    const res = await run({ ...BASE, share, transcript: '大家好今天聊拍摄。' });
    assert.equal(res.ok, false, share);
    assert.equal(res.code, 'FAKE_DOMAIN', share);
    assert.equal(res.data.text, undefined);
  }
});

test('拒绝内网与本机地址', async () => {
  const privates = [
    'http://127.0.0.1:8080/v.douyin.com',
    'http://192.168.1.10/share',
    'http://10.0.0.5/abc',
    'http://localhost/abc',
    'http://[::1]/abc',
  ];
  for (const share of privates) {
    const res = await run({ ...BASE, share, transcript: '大家好今天聊拍摄。' });
    assert.equal(res.ok, false, share);
    assert.equal(res.code, 'PRIVATE_ADDRESS', share);
  }
});

test('无授权直接拒绝', async () => {
  const res = await run({
    action: 'extract',
    authorized: false,
    share: 'https://v.douyin.com/abc/',
    transcript: '大家好今天聊拍摄。',
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'NO_RIGHTS');
  assert.deepEqual(res.data, {});
});

test('缺字幕时保留平台与原链接并给出两个下一步', async () => {
  for (const transcript of ['', '   ', null, '复制打开抖音，看这里 https://v.douyin.com/abc/ #拍摄技巧']) {
    const res = await run({ ...BASE, share: '看这里 https://v.douyin.com/abc/', transcript });
    assert.equal(res.ok, false, String(transcript));
    assert.equal(res.code, 'NO_TRANSCRIPT');
    assert.equal(res.data.platform, '抖音');
    assert.equal(res.data.url, 'https://v.douyin.com/abc/');
    assert.ok(res.actions.includes('上传视频提取'));
    assert.ok(res.actions.includes('手动粘贴文案'));
  }
});

test('换行、全角空格、时间戳和平台噪声清理后分段', async () => {
  const transcript = [
    '[00:00.12] 主播：大家好　今天聊拍摄！',
    '00:03 第一，光线要稳。',
    '复制打开抖音看看 https://v.douyin.com/abc/ #拍摄 @小明',
    '第二,构图要干净??',
  ].join('\n');
  const res = await run({ ...BASE, share: 'https://v.douyin.com/abc/', transcript });
  assert.equal(res.ok, true);
  assert.equal(res.data.text, '大家好，今天聊拍摄！第一，光线要稳。\n第二，构图要干净？');
  assert.ok(!res.data.text.includes('http'));
  assert.ok(!res.data.text.includes('主播'));
  assert.ok(!res.data.text.includes('#'));
});

test('多句按照中文标点整理分段', async () => {
  const transcript = '大家好。今天讲拍摄。光线要稳。构图要干净。早上好。再来一条。';
  const res = await run({ ...BASE, share: 'https://v.douyin.com/abc/', transcript });
  assert.equal(res.ok, true);
  assert.ok(res.data.text.includes('\n'));
  assert.ok(res.data.text.split('\n').every((p) => /[。！？]$/.test(p)));
});

test('无链接与不支持平台', async () => {
  const noLink = await run({ ...BASE, share: '复制打开抖音，看看这个视频', transcript: '大家好今天聊拍摄。' });
  assert.equal(noLink.ok, false);
  assert.equal(noLink.code, 'NO_LINK');

  const other = await run({ ...BASE, share: 'https://www.bilibili.com/video/BV1', transcript: '大家好今天聊拍摄。' });
  assert.equal(other.ok, false);
  assert.equal(other.code, 'UNSUPPORTED_PLATFORM');
});

test('非法输入与不支持的 action', async () => {
  const bad = await run(null);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'INVALID_INPUT');

  const action = await run({ action: 'voice', authorized: true, share: 'https://v.douyin.com/abc/' });
  assert.equal(action.ok, false);
  assert.equal(action.code, 'UNSUPPORTED_ACTION');
});
