# agents\voice · DB-01 文案与声音模块

万智口播工坊第 2 棒（豆包工作）。只做可独立测试的改写约束、敏感词提醒和声音授权检查。
**本单离线，不联网、不付费、不读真实素材、不写项目数据库。**

## 文件

| 文件 | 说明 |
|---|---|
| `index.cjs` | 模块本体，导出 `async run(input)`，另附 `node index.cjs --demo` 自查 |
| `tests/rewrite.test.cjs` | 改写、平台差异、两稿差异、敏感词、超短、参数错误等用例 |
| `tests/rewrite-r1.test.cjs` | DB-01R1 返修用例：10:30/16:9/1,200.50/12.50 不被拆断、无编辑指导语、接口兼容 |
| `tests/voice.test.cjs` | 声音授权、样本路径、时长边界、禁止冒充克隆 |
| `tests/run-r1-20261225.log` | 最近一次测试原始输出（TAP，29 项） |
| `tests/demo-output-20261225.txt` | `--demo` 的完整返回，人工核对用 |
| `tests/style-check-20261225.cjs` / `.txt` | 短句、带货、观点三种风格的实际成稿抽查 |
| `tests/r1-check-20261225.cjs` / `.txt` | R1 指定样例的四风格成稿抽查 |

## 调用方式

```js
const voice = require('./index.cjs');
const r = await voice.run({
  action: 'rewrite',              // rewrite | voice
  authorized: true,               // 素材授权，必须为布尔 true
  platform: '抖音',               // 抖音 | 快手 | 小红书
  style: '知识讲解',              // 短句 | 知识讲解 | 带货种草 | 个人观点（缺省知识讲解）
  text: '要改写的口播原文',
  target: { unit: '秒', value: 30 } // unit: 秒 | 字；缺省 30 秒
});
```

成功：`{ok:true, data:{mode:'离线草稿', platform, style, target, variants:[…], disclaimer}}`

`variants` 固定两版，字段为接口约定的 `text / title / topics / intro / warnings / chars / estimatedSeconds`，另加 `id`（A/B）和 `label`（直给版/拆解版）方便界面区分。

失败：`{ok:false, code, message, actions:[…], data:{…}}`，`message` 是中文原因，`actions` 是下一步可点的按钮文案。

## 错误代号

| code | 触发条件 | data 里保留 |
|---|---|---|
| `BAD_INPUT` | 入参不是对象、text 不是文本、target 格式不对、原文为空 | `got` |
| `UNKNOWN_ACTION` | action 不是 rewrite / voice | `got` |
| `UNKNOWN_PLATFORM` | 平台不支持 | `got` |
| `UNKNOWN_STYLE` | 风格不支持 | `got` |
| `TEXT_TOO_SHORT` | 去标点后不足 20 字，或不足两句 | `chars`、`sentences`、`minChars` |
| `NO_RIGHTS` | `authorized` 或 `voiceAuthorized` 不是布尔 true | `authorized`、`voiceAuthorized` |
| `NO_SAMPLE` | `samplePath` 缺失或为空 | 无 |
| `DURATION_OUT_OF_RANGE` | `durationMs` 不是数字或不在 30000～120000 | `durationMs`、`minMs`、`maxMs` |
| `NOT_CONNECTED` | 声音校验全部通过，但克隆未接入 | `cloned:false`、`durationMs`、`check` |
| `INTERNAL` | 未预期异常 | 无 |

## 关键口径

- **字数**：去掉标点、符号和空白后按字符计（`chars`）。
- **估时**：`chars ÷ 4`，保留一位小数（`estimatedSeconds`）。与目标偏差超过 10% 时给 `LENGTH_DEVIATION` 提醒，只提醒，不改正文。
- **两版差别**：A 直给版保留原句顺序；B 拆解版把结论句提前，钩子改成提问式，连接词顺序反转，结尾不同。原句一句不删、数字一个不改，所以两版事实一致。
- **数字与比例**：断句时数字内部的分隔符不切——`10:30`、`16:9`、`12.50`、`1,200.50` 全部原样保留，短句版也不会出现“10。30”；否定词（不要 / 别）和原文步骤顺序不调换。
- **两版正文和简介**：不带“可以直接删”“不顺口就改”“按你的语气调”这类给编辑的指导语，结束语只说内容本身；离线草稿标志（`mode`）、风险词提醒、目标偏差提醒照旧保留，不虚构事实、不重复原句凑字数。
- **敏感词**：31 个固定词（明确 / 疑似两级）+ 2 条正则（百分比效果承诺、结果保证），每条给 `term`、`start/end` 字符位置、所在句序号、修改建议。**只提醒，不承诺平台过审**（`disclaimer` 里写明）。
- **风格**：短句按逗号切碎句（状语不单独成句，数字里的 : 和 , 不切）；知识讲解只在原文没有自带序号、句数≥3、且开头不是客套话时才补“第一、第二”；个人观点、带货种草只在钩子里亮立场，正文不再重复“我的看法”，带货稿附带“不得虚构使用体验”的提醒。钩子只说“把要点说清”这类不预设内容的说法，不替原文下结论。
- **平台**：抖音、快手、小红书各有自己的钩子、连接词、标题前缀、话题池和简介长度；小红书的简介分两行。
- **声音**：四道校验按 `authorized → voiceAuthorized → samplePath → durationMs` 顺序拦截；全部通过也只返回 `NOT_CONNECTED`，并把 `cloned` 明确置为 `false`，不允许把原音或系统朗读标成已克隆。

## 测试

```powershell
cd <项目目录>\agents\voice
node --test tests/*.test.cjs
```

最近一次：**29/29 通过**（2026-12-25，含 DB-01R1 新增 6 项），覆盖三平台、四种风格、秒/字两种目标、两稿差异、数字与原句保留、10:30 / 16:9 / 12.50 / 1,200.50 不被拆断、无编辑指导语、敏感词位置、超短拦截、未授权、时长 29999/30000/45000/120000/120001 边界、参数错误、结果稳定性。

> 说明：本机 Node 22.23.2 下 `node --test tests`（只给目录）会报 MODULE_NOT_FOUND，请用 `tests/*.test.cjs` 或显式列出两个测试文件。

## 未做 / 下一单

- 真实模型改写（P1c 后段）未接，当前是规则化重排，不改变原句措辞。
- 声音克隆、逐句时间轴、逐句配音未接（DB-02）。
- 不改写平台后台文案、不判断账号是否违规、不代替用户发布。
- 不落数据库；换稿保留旧版由桌面端（Codex）负责，本模块每次都是纯函数返回。
