# cli-obs-transform-status Specification

## Purpose

为 `skills` CLI 用户提供 Market Skill 可观测改造状态的终端查询、轮询等待与失败重试能力（`obs skills`、`obs status`、`obs retry` 及共享状态轮询），使开发者无需切换至 Web 端即可获知可观测改造结果与失败原因。

## Requirements

### Requirement: 列出当前用户的可观测 Skill 改造状态（`obs skills`）

CLI SHALL 提供 `skills obs skills [--search <kw>] [--status <status>] [--json] [--api-key <key>]` 子命令，携带当前 API Key 调用 `GET /api/observability/skillList` 并展示当前用户作为作者的 Skill 及其版本改造状态（版本号、生效状态、最近尝试状态、是否有可用产物及失败原因 `note`）。

#### Scenario: 列出非空可观测 Skill 列表
- **WHEN** 用户已配置有效 API Key 并执行 `skills obs skills`
- **THEN** CLI 调用 `GET /api/observability/skillList`，按 Skill 分组打印版本改造状态（中文状态标签 + 原始状态码）与失败原因 `note`（若存在），退出码为 0

#### Scenario: 支持搜索与状态过滤
- **WHEN** 用户执行 `skills obs skills --search my-skill --status FAILED`
- **THEN** CLI 将 `search=my-skill` 与 `status=FAILED` 作为查询参数传给 `GET /api/observability/skillList` 并展示过滤结果

#### Scenario: 列表为空
- **WHEN** 服务端返回空列表
- **THEN** CLI 输出空结果提示并以退出码 0 结束

#### Scenario: JSON 输出模式
- **WHEN** 用户执行 `skills obs skills --json`
- **THEN** CLI 向 stdout 输出合法 JSON 字符串（不混入装饰性文案），退出码为 0

#### Scenario: 缺少 API Key 或鉴权失败
- **WHEN** 未配置 API Key 或服务端返回 401
- **THEN** CLI 输出登录提示并置 `process.exitCode = 1`

### Requirement: 查询单个 Skill 的可观测改造结果（`obs status`）

CLI SHALL 提供 `skills obs status <name> [--version <ver>] [--detail] [--json] [--api-key <key>]` 子命令。命令先调用带鉴权的 `resolveMine(name, apiKey)` 获取 `skillId` 与默认版本（传 `--version` 时以指定版本为准；若两者均无版本号则省略 `version` 交由服务端解析当前目标），再调用 `GET /api/skill/obsPreview` 查询改造结果。

#### Scenario: 默认轻量状态查询（statusOnly=1）
- **WHEN** 用户执行 `skills obs status my-skill`
- **THEN** CLI 调用 `GET /api/skill/obsPreview?id=<skillId>&version=<ver>&statusOnly=1`，打印生效状态 `status`、最近尝试状态 `latestAttemptStatus`、是否沿用上一版可用产物 `usingLastGood` 与说明/失败原因 `note`

#### Scenario: 指定版本号查询
- **WHEN** 用户执行 `skills obs status my-skill --version 1.2.0`
- **THEN** CLI 将 `version=1.2.0` 传给 `obsPreview` 查询该指定版本的改造状态

#### Scenario: 详情模式（--detail）
- **WHEN** 用户执行 `skills obs status my-skill --detail`
- **THEN** CLI 调用不带 `statusOnly=1` 的 `GET /api/skill/obsPreview`，在状态基础上额外打印改造摘要 `summary`、改写数量 `rewrites.length` 及精修条目 `items` 摘要

#### Scenario: 改造失败且仍沿用上一版可用产物
- **WHEN** 服务端返回 `latestAttemptStatus="FAILED"` 且 `usingLastGood=true`
- **THEN** CLI 展示最近尝试失败原因 `note`，并明确说明当前仍沿用上一版可用可观测产物（`activeStatus`）

#### Scenario: 无改造记录（NONE）
- **WHEN** 用户执行 `skills obs status my-skill` 且服务端返回 `latestAttemptStatus="NONE"`
- **THEN** CLI 展示“无改造记录”提示，退出码为 0

#### Scenario: 缺少 Skill 名称参数
- **WHEN** 用户执行 `skills obs status` 未提供 `<name>`
- **THEN** CLI 本地报参数错误并置 `process.exitCode = 1`，不发起网络请求

### Requirement: 重试 Skill 可观测改造（`obs retry`）

CLI SHALL 提供 `skills obs retry <name> [--version <ver>] [--wait] [--wait-timeout <seconds>] [--api-key <key>]` 子命令。命令解析目标 `skillId` 与版本号后调用 `POST /api/skill/obsTransform/retry` 触发重新改造；传入 `--wait` 时复用统一轮询机制等待改造到达终态。

#### Scenario: 触发重试（异步返回）
- **WHEN** 用户执行 `skills obs retry my-skill` 且服务端返回 200 `{ triggered: true }`
- **THEN** CLI 输出已触发改造重试的提示与后续查询命令 `obs status my-skill`，退出码为 0

#### Scenario: 触发重试并等待结果（--wait）
- **WHEN** 用户执行 `skills obs retry my-skill --wait`
- **THEN** CLI 在触发成功后轮询 `obsPreview?statusOnly=1` 直至 `latestAttemptStatus` 进入终态或超时，并按统一终态语义输出结果与退出码

#### Scenario: 任务已在排队或运行中（409）
- **WHEN** 服务端返回 HTTP 409（已有 `PENDING`/`RUNNING` 任务）
- **THEN** CLI 走统一 API 失败输出并提示任务正在进行中，置 `process.exitCode = 1`

#### Scenario: 目标无可用版本号
- **WHEN** 未传 `--version` 且 `resolveMine` 返回的 `currentVersion` 为空
- **THEN** CLI 报错提示用户通过 `--version <ver>` 显式指定版本号，置 `process.exitCode = 1`，不发起 retry 请求

### Requirement: 可观测改造状态轮询机制

需要等待可观测改造结果的操作（`publish --wait` 与 `obs retry --wait`）SHALL 复用同一轮询逻辑：按 3 秒间隔调用 `GET /api/skill/obsPreview?id=<skillId>&version=<ver>&statusOnly=1`，默认超时 180 秒（支持 `--wait-timeout <seconds>` 正整数覆盖）。

#### Scenario: 轮询到达成功终态
- **WHEN** 轮询期间 `latestAttemptStatus` 变为 `SUCCESS` 或 `SIGNATURE_ONLY`
- **THEN** 轮询立即结束，输出最终状态结果，退出码为 0

#### Scenario: 轮询到达失败终态
- **WHEN** 轮询期间 `latestAttemptStatus` 变为 `FAILED`
- **THEN** 轮询立即结束，输出失败原因 `note`（若 `usingLastGood=true` 注明仍沿用上一版可用产物）并置 `process.exitCode = 1`

#### Scenario: 轮询遇到 NONE 宽限后未触发改造
- **WHEN** 轮询（`publish --wait` 或 `obs retry --wait`）首次遇到 `latestAttemptStatus="NONE"`
- **THEN** CLI 在超时范围内宽限继续轮询最多 2 次；若期间转为其他状态则按对应状态继续，若连续 3 次均为 `NONE` 则停止轮询、提示“未触发可观测改造”并以退出码 0 结束

#### Scenario: 轮询超时
- **WHEN** 超过 `--wait-timeout` 秒后 `latestAttemptStatus` 仍为 `PENDING` 或 `RUNNING`
- **THEN** 轮询停止，按失败上报当前状态并提示稍后运行 `obs status <name>` 查看，置 `process.exitCode = 1`

#### Scenario: 轮询期间接口调用失败
- **WHEN** `obsPreview` 请求返回 `ok: false`（如 401/403/500/网络异常）
- **THEN** 轮询立即终止，通过统一错误报告输出失败信息并置 `process.exitCode = 1`

#### Scenario: 非法 --wait-timeout 参数
- **WHEN** 用户传入非正整数或缺失值的 `--wait-timeout`（如 `0`、`-5`、`abc`）
- **THEN** CLI 在参数解析阶段报错并置 `process.exitCode = 1`，不发起网络请求
