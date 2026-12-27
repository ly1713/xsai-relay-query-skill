---
name: xsai-relay-query-skill
description: 用户询问星算账户余额、还剩多少额度、词元/用量、花了多少钱、日周月消耗、模型排行、请求记录、调用报错时使用；只读查询星算中转账户数据，不做充值、下单、支付或任何写操作。Use when the user asks about Xingsuan relay balance, remaining credit, token usage, spend, model rankings, request history, or errors.
---

# 星算中转查询 Skill

这是只读查询工具。它可以查看模型状态、词元余额、日/周/月/累计消耗、模型排行、请求记录和错误记录，但没有充值、支付、购买、改价或其他写接口。

```bash
node scripts/query.mjs auth login --scope media.list_models,media.read_capabilities,media.query_balance,media.query_usage,media.query_rankings,media.query_requests,media.query_errors
node scripts/query.mjs auth status
node scripts/query.mjs auth logout
node scripts/query.mjs models
node scripts/query.mjs balance
node scripts/query.mjs usage --range today|7d|30d|90d
node scripts/query.mjs rankings --range 30d
node scripts/query.mjs requests --limit 50 --days 30
node scripts/query.mjs errors --limit 50
node scripts/query.mjs check-update
node scripts/query.mjs upgrade [--force]
```

除 `auth login` 外，命令输出一行稳定 JSON。`auth login` 会先输出一行 `awaiting_browser`（验证地址与用户码），用户在浏览器批准后再输出一行 `authorized`。把验证地址和用户码原样展示给用户，等用户完成批准。

`auth status` 会如实返回 `signed_out`（未登录）、`configured`（正常可用，含 `scopes`、`missing_scopes` 与 `base_url`）、`auth_recovery_required`（授权已失效或刷新中断，需重新登录）或 `env_mismatch`（本地授权记录与当前环境地址不一致）。

查询结果只返回当前用户的数据，时间范围和分页必须显式传递或使用安全默认值。错误信息脱敏，不显示 Token、Provider、分组 Key、SQL、管理员字段或原始上游响应。

## 未登录与授权失效

- 命令返回 `auth_required` 时，说明当前设备还没有星算账户授权。先运行 `node scripts/query.mjs auth login`，把输出里的验证地址和用户码原样展示给用户，等用户完成浏览器授权后重试。
- 命令返回 `auth_recovery_required` 时，说明授权已过期、被撤销、刷新中断或账户已切换。运行同一条 `auth login` 重新授权，不要声称服务故障。
- 两种情况下都停止估算或编造余额、用量和错误数据。

## 版本更新提示与自升级

- 运行 `models`、`balance`、`usage`、`rankings` 或 `auth status` 时，脚本每 24 小时最多静默比对一次星算目录版本（超时 1.5 秒、失败静默跳过，绝不阻塞查询）。
- 若输出包含 `update_notice`，**先完整回答用户的查询请求**，再在答复结尾顺带提醒用户有新版及更新方式（在星算助手更新，或征得用户同意后运行 `node scripts/query.mjs upgrade`），绝不打断干活，也**严禁未经用户确认擅自修改本地脚本**。
- 可主动运行 `node scripts/query.mjs check-update` 立即查新版（绕过 24 小时缓存）；确认升级时运行 `node scripts/query.mjs upgrade`。如需关闭自动检查，可设置环境变量 `XSAI_DISABLE_UPDATE_CHECK=1`。
