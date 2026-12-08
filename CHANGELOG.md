# Changelog

## 1.3.1 - 2026-12-09

- 仓库归属迁移到 `ly1713`。上游账号 `lianying1716` 已封禁，其名下仓库不可访问；
  `package.json` 的 `repositorySlug` 与 `plugin-catalog.json` 里的 `repository` /
  `install_payload.repo` 指向新仓库，`git_ref` 同步为 `v1.3.1`。
- 本次无行为变更：该技能没有独立的 CLI 入口判断，逻辑在 `scripts/query.mjs` 里直接执行，
  不受入口守卫那类问题影响；发版只为元数据对齐。

## 1.3.0 - 2026-09-17

- **修掉「在星算助手里授权过了，到 Codex/Claude 里用还要再授权一次」**：授权状态目录是按
  `sha256(auth_base_url + "\n" + base_url)` 命名的，而客户端用它当时连接的地址去写、技能
  却只会用写死的生产地址去找 —— 开发实例（以及以后任何非生产后端）里两边落进两个不同目录。
  现在安装器会把这对地址写进技能目录的 `.xsai-runtime.json`，技能优先按它算目录，两边对齐。
- 读不到 /. 写坏了那份配置时**回落到原来的生产默认地址**，老技能、手抄安装的技能行为不变。
- 状态文件里指向别处的地址依旧被拒绝：注入地址不是新的信任口子。

## 1.2.0 - 2026-09-16

- 修复一次网络抖动就把授权状态永久毒化：只有授权真的失效(invalid_grant/401)才会要求重新授权，断网、超时、5xx 现在会保留可重试状态。
- auth login 现在能在授权状态损坏时自愈，重新走一次设备授权，不再被同一标记挡回。
- 恢复授权时不再递交可能已被消费的旧 refresh_token，避免触发 refresh replay 把整个共享 Grant 撤销。
- 不带 --scope 的 auth login 直接申请该技能的完整权限，不再出现"登录成功但查余额 403"的往返。
- 权限不足时返回可执行的修复提示(scope_required)，不再是一句看不出下一步的失败。
- SKILL.md 补中文触发词，宿主 agent 更容易命中；新增 agent-directive.md，安装时注入宿主常驻指令，确保技能真的被调用。

## 1.1.0 - 2026-09-09

Shared suite OAuth runtime, one shared permission grant, and crash-safe refresh state.


## 1.0.1 - 2026-09-09

- 修复主站设备授权域与 Relay API 域分离。
- 统一受限 Token 刷新边界。

## 1.0.0 - 2026-09-08

- 首次发布独立 GitHub 仓库版本。
- 支持模型、余额、用量、排行、请求和错误只读查询。
- 内置 runtime。
