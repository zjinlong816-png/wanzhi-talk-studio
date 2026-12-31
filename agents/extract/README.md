# WB-01 提取预处理（agents\extract）

第 1 棒，纯离线、无联网、无第三方依赖，Node 22 自带库即可。

## 能力边界

- 从分享文字中找官方链接，识别抖音 / 快手 / 小红书，原样保留链接。
- 拒绝仿冒域名、用户_info 伪装、IP 字面量、内网 / 本机地址与非默认端口（仅允许 http:80 / https:443 及不显式带端口）。
- 只清理并分段**已给出的口播字幕**（`transcript`），不联网抓取。
- 绝不把网页标题、分享文案、口令或话题标签冒充口播字幕。没有可用字幕时明确失败并给出「上传视频提取 / 手动粘贴文案」。

## 接口

```js
const { run } = require('./index.cjs');
const res = await run({
  action: 'extract',
  authorized: true,
  share: '看这里 https://v.douyin.com/abc/',
  transcript: '大家好　今天聊拍摄。'
});
```

- 成功：`{ ok: true, data: { platform: '抖音', url: 'https://v.douyin.com/abc/', text: '大家好，今天聊拍摄。' } }`
- 失败：`{ ok: false, code: '错误代号', message: '中文原因', actions: ['可做的下一步'], data: { ... } }`

识别到链接但取不到字幕时，`data` 仍保留 `platform` 与 `url`，`text` 为空。

官方域名白名单：`douyin.com`、`iesdouyin.com`、`kuaishou.com`、`gifshow.com`、`xiaohongshu.com`、`xhslink.com`（含子域）。

## 错误码

| code | 含义 |
|---|---|
| `NO_RIGHTS` | 未确认素材使用授权 |
| `INVALID_INPUT` / `UNSUPPORTED_ACTION` | 输入非法或 action 不是 extract |
| `NO_LINK` | 分享文字中无可用链接 |
| `FAKE_DOMAIN` | 仿冒平台域名或用户_info 伪装 |
| `PRIVATE_ADDRESS` | 内网、本机或保留地址 |
| `NON_DEFAULT_PORT` | 非默认端口（仅允许 80 / 443） |
| `UNSUPPORTED_PLATFORM` | 非三平台链接 |
| `NO_TRANSCRIPT` | 无可用口播字幕，`actions` 含「上传视频提取」「手动粘贴文案」 |

## 字幕清理规则

仅剔除**行首确定的字幕时间标记**（如 `[00:01.20]`、`00:03 `），正文中的 `10:30`、`16:09` 等数字与时间原样保留。仅在有把握时删除「分享口令 + 链接」尾巴与纯推广口令行，正文中的「打开抖音」「点击发布」等操作指令完整保留；纯推广引导不冒充口播。话题标签、@提及、说话人前缀、控制字符与表情符号清除后，中文语境半角标点转全角，中文间空格转为逗号，折叠重复标点，按句末标点拆句并分段（每 2 句或超过 60 字）。有效内容不足 6 字或无中文视为无可用字幕。

## WB-02A 本机字幕整理：`cleanPlainText(text)`

独立导出，用于手贴稿和本地转写文本，返回整理后的纯文本字符串。这类文本不是字幕文件，因此**只剔除确切括号时间码**（`[00:01.20]`、`【00:01】`、`(01:02:03.40)`、`（00:05）`），保留段落换行；普通行首 `10:30 开始上课，下午结束。`、`16:09`、`1,200.50`、`打开抖音` 等原文一律不动。只做中文语境标点全角化、中文间空格转逗号、空白与重复标点整理，不补句尾标点、不改数字。`cleanTranscript` 与 `run` 的行为保持原样。

## WB-02B 本机字幕文件读取：`parseCaptions(content)`

独立导出，不改原接口。输入本机已选的 SRT / VTT 字符串：
- 成功：`{ ok: true, text, segments: [{ startMs, endMs, text }] }`
- 失败：`{ ok: false, code, message }`，`message` 为中文

兼容 UTF-8 BOM、CRLF/LF/CR、单行与多行字幕、毫秒点或逗号、VTT 头与 NOTE/STYLE 元数据；去 HTML/ASS 样式标签与常见实体转义，保留时间、数字与否定词。拒绝空白、非字符串、超过 256 KB、乱序、非正时长、超过 5 分钟、非法时间，以及不含时间轴的普通稿（`NOT_CAPTIONS`）。只用自造样本，不联网、不处理用户素材。

## 测试

```powershell
cd <项目目录>\agents\extract
node --test tests/*.test.cjs
```

`tests\extract.test.cjs`（原 10 项）覆盖三平台、官方主域 / 子域、仿冒域名、内网地址、无授权、缺字幕、换行与标点、分段、无链接、不支持平台、非法输入；`tests\extract-r1.test.cjs`（WB-01R1 新增 7 项）覆盖数字/比例/时间原样保留、行首时间标记、指令正文完整、正文与分享尾巴共存、纯推广引导拒绝、非默认端口限制与默认端口放行、缺字幕兜底。`tests\clean-plain-text.test.cjs`（WB-02A 新增 7 项）覆盖普通行首时间保留、比例/金额/操作词保留、确切括号时间码剔除、非括号时间保留、换行与标点整理、空输入、run 原行为回归。`tests\parse-captions.test.cjs`（WB-02B 新增 8 项）覆盖 SRT BOM/CRLF/逗号毫秒/多行、VTT 头与样式块、去样式与实体、点逗号混用、空白/过大输入、乱序/负时长/超 5 分钟/非法时间、普通稿拒绝、空文本拒绝。最新全量结果见 `tests\result.txt`（32/32 通过）。

下一单 WB-02 再做合规公开读取和本地转写连接。
