# 安全说明

- 不要提交真实 API Key、账号、Cookie、Base URL 中的私有凭据、用户素材、数据库或日志。
- 发布前运行 `node scripts/privacy-scan.cjs`。需要补充仅限本机的禁用词时，用 `TALK_PRIVACY_FORBIDDEN_FILE` 指向仓库外的 JSON 字符串数组，不要把该文件提交。
- 如怀疑密钥曾进入工作副本，应先吊销并轮换，再清理副本；仅删除文件不足以消除 Git 历史中的副本。
- 本仓库以 MIT License 公开开源。发现安全问题或误提交的敏感信息时，请通过仓库的私密漏洞报告渠道联系维护者，不要在公开 Issue 中粘贴密钥或用户数据。
