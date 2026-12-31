# 安全说明

- 不要提交真实 API Key、账号、Cookie、Base URL 中的私有凭据、用户素材、数据库或日志。
- 发布前运行 `node scripts/privacy-scan.cjs`。需要补充仅限本机的禁用词时，用 `TALK_PRIVACY_FORBIDDEN_FILE` 指向仓库外的 JSON 字符串数组，不要把该文件提交。
- 如怀疑密钥曾进入工作副本，应先吊销并轮换，再清理副本；仅删除文件不足以消除 Git 历史中的副本。
- 本仓库当前为私有审阅状态。是否开源、选择何种许可证，由仓库所有者另行决定。
