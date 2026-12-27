# Changelog

## 1.5.0 - 2026-12-27

- **主动查更新与命令行一键自升级**：`runtime/runtime.mjs` 升级至 `0.8.0`（与生图/视频技能逐字节一致），新增 `check-update`（立即绕过 24h 缓存查新版本）和 `upgrade [--force]`（优先走星算镜像 `dl.xsai5.xyz`，回落 GitHub raw，校验仓库与标签并拒绝路径穿越与隐藏配置，全量暂存校验后原子覆盖，保留 `.xsai-runtime.json` 和 `auth.json`）。
- **扩展无感更新提醒覆盖面**：在 `models`、`balance` 与 `auth status` 基础上，为 `usage` 和 `rankings` 一并接入 24 小时无感 `update_notice` 提醒；严格保持 `topup`/`pay` 禁止写入边界。
- **元数据对齐**：`scripts/query.mjs` 导出 `SKILL_VERSION = "1.5.0"`。

## 1.4.1 - 2026-12-14

- **命令行 24 小时无感版本提醒**：`runtime/runtime.mjs` 升级至 `0.7.0`（与生图/视频技能逐字节一致），在 `models`、`balance` 与 `auth status` 中每 24 小时最多静默检查一次星算插件目录版本（1.5 秒超时、断网/失败静默忽略、本地缓存于授权状态目录的 `update-check.json`、`XSAI_DISABLE_UPDATE_CHECK=1` 可关闭）；发现新版时附带 `update_notice` 字段，由 Agent 先完成查询后再顺带提醒升级。
- **元数据与测试**：`scripts/query.mjs` 导出 `SKILL_VERSION = "1.4.1"`，`SKILL.md` 新增版本更新提示约定，`test/auth-runtime.test.mjs` 补齐版本检查、24 小时缓存与降级测试。

## 1.4.0 - 2026-12-14

- **OAuth 授权运行时升级至 `0.6.0`**：与生图/视频技能逐字节一致，统一 `auth status`/`login`/`logout` 状态机、跨进程原子锁 `.auth.lock`/`.login.lock` 与死锁回收、`refresh_in_flight` 崩溃恢复保护、跨源防 `refresh_token` 泄露、设备轮询瞬断重试、双官方源对称信任、内存缓存状态键校验与 401 自动清理重试。
- **请求层根源统一**：`scripts/query.mjs` 迁移至 `runtime.authorizedRequest()` 并复用统一错误与 `scope` 归一化，补齐 403 `scope_required`、401 失效恢复与信任源校验，消除脚本与 `runtime` 重复逻辑。
- **元数据与文档补齐**：`plugin-catalog.json` 补齐缺失的 `"auth": "oauth"` 声明；`SKILL.md` 补齐 `auth status`/`logout`、两行登录 JSON 及未登录/授权失效说明。
- **测试覆盖与 Windows 兼容**：新增 `test/auth-runtime.test.mjs`（全部 9 项用例），`npm test` 显式列出全部测试文件以兼容 Windows。

## 1.3.2 - 2026-12-09

- **修掉「敲了命令什么都没发生」**：`scripts/query.mjs` 最后一行的入口判断一直是
  `` `file://${process.argv[1]}` ``，安装路径含空格或中文时 `import.meta.url` 是百分号编码的
  (`%20`)，Windows 上 argv[1] 是 `C:\...` 而 `import.meta.url` 是 `file:///C:/...`，
  两种情况都不相等 —— `main()` 一行不执行，**退出码还是 0**。用户看到的是空白输出，
  像是「没有数据」，而不是报错。现在改用 `pathToFileURL`。
- 新增 `test/cli-contract.test.mjs`（7 个用例）：带空格中文路径下 CLI 必须真的执行、
  只读边界（`topup`/`pay` 等一律拒绝）、允许命令清单、错误码归一化不透传内网地址。
- 1.3.1 的更新说明有一处错误，一并更正（见下）。

## 1.3.1 - 2026-12-09

- 仓库归属迁移到 `ly1713`。上游账号 `lianying1716` 已封禁，其名下仓库不可访问；
  `package.json` 的 `repositorySlug` 与 `plugin-catalog.json` 里的 `repository` /
  `install_payload.repo` 指向新仓库，`git_ref` 同步为 `v1.3.1`。
- 本次无行为变更，发版只为元数据对齐。

  > ⚠️ 当时这里写着「该技能没有独立的 CLI 入口判断，不受入口守卫那类问题影响」——**这是错的**。
  > `query.mjs` 最后一行就是那个写法，只是当时没有在带空格/中文的路径和 Windows 上实测过，
  > 所以没暴露。1.3.2 已修正，并补了会真跑起来的测试。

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
