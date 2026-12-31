# 万智口播工坊（源码）

本仓库是万智口播工坊的脱敏源码，应用版本为 **V1.19**，以 [MIT License](LICENSE) 开源。

## 目录

- `app/`：Electron 主进程、界面、本地语音/字幕/口型适配、最终成片装配和配置模块。
- `agents/`：文案整理与公开字幕文本解析模块及合成测试。
- `assets/`：项目自有图标与 SVG 素材。
- `installer/`：Windows 安装器、卸载器源码和分发说明。
- `scripts/`：构建、便携运行环境准备、安装包封装、脱敏扫描和自动化测试。

本仓库不包含 Electron 可执行运行时、FFmpeg/FFprobe、cloudflared、便携 Python、模型权重、生成的安装包、历史回档、实测视频、图片、数据库、用户配置、API Key、Base URL 账号信息或缓存。

## 环境

- Windows 10/11，PowerShell 5.1 或更高版本。
- Node.js 22 或兼容版本。
- 安装包编译需要 Windows 自带的 .NET Framework 4 C# 编译器。
- 构建完整发布目录时，自行准备 Electron 运行模板、FFmpeg、FFprobe、cloudflared；需要内置 Python 组件时再准备便携 Python 3.12 及依赖。

## 运行配置

应用不再写死个人盘符或账号目录。默认用户目录为：

```text
%LOCALAPPDATA%\WanzhiTalkStudio
```

可通过以下环境变量覆盖：

| 变量 | 用途 |
|---|---|
| `TALK_CONFIG_ROOT` | 配置目录 |
| `TALK_DATA_ROOT` | 用户项目与数据库目录 |
| `TALK_TEST_ROOT` | 隔离测试目录 |
| `TALK_FFMPEG` / `TALK_FFPROBE` | FFmpeg / FFprobe 可执行文件 |
| `TALK_CLOUDFLARED` | cloudflared 可执行文件 |
| `TALK_PYTHON` | Python 可执行文件 |
| `TALK_LOCAL_VOICE_ROOT` / `TALK_LOCAL_VOICE_PYTHON` | 可选本机声音组件 |
| `TALK_LOCAL_LIPSYNC_ROOT` | 可选本机口型组件 |
| `TALK_LOCAL_TEXT_MODULE` / `TALK_LOCAL_TEXT_MODEL` | 可选本机文案模型 |
| `TALK_LOCAL_ASR_MODULE` | 可选本机语音识别组件 |
| `TALK_DIGITAL_HUMAN_DATA_DIR` / `TALK_DIGITAL_HUMAN_PORT` | 可选本机数字人服务 |

云端 API Key 由应用设置页录入，并通过 Electron `safeStorage` 加密存储。不要把真实密钥写入源码、环境示例、日志或提交记录。

## 构建入口

```powershell
node scripts/build.cjs <新发布目录> `
  --runtime-template <Electron运行模板目录> `
  --ffmpeg <ffmpeg.exe> `
  --ffprobe <ffprobe.exe> `
  --cloudflared <cloudflared.exe> `
  --portable-python <便携Python目录>
```

`scripts/package-installer.ps1` 可将已生成的发布目录封装成带哈希校验的 Windows 安装程序。所有输出目录必须使用新路径，脚本不会覆盖已有发布物。

## 测试与扫描

```powershell
node --test scripts/*.test.cjs scripts/test117.cjs scripts/test118.cjs scripts/test119.cjs
node scripts/privacy-scan.cjs <发布目录> --report <新报告.json>
```

需要真实模型、临时服务或 Playwright 的脚本要先按本机路径配置相应环境变量。仓库中的测试只使用合成素材和本地模拟服务。

## 隐私

本仓库已移除开发机的个人目录、个人账号标识、服务密钥、用户数据、缓存与实测素材。贡献代码时请继续遵守 [安全说明](SECURITY.md)，不要提交真实密钥或用户素材。

## 许可证

本项目采用 [MIT License](LICENSE)。仓库内 `scripts/vendor/resedit/` 保留其原有 MIT 许可证。
