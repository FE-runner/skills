# Design

## Context

详见 `proposal.md`。`skills-market` 服务端已提供以下 3 个均支持 `Authorization: Bearer <api-key>` 的接口，无需改动服务端：

1. `GET /api/skill/obsPreview?id=<skillId>&version=<ver>&statusOnly=1`（或省略 `statusOnly` 获取完整预览 `summary`/`rewrites`/`items`）
2. `GET /api/observability/skillList?page=1&pageSize=100&search=<kw>&status=<status>`
3. `POST /api/skill/obsTransform/retry`（请求体 `{ id, version }`，返回 `{ triggered: true }`）

另外，`POST /api/skill/push` 返回的 `data` 包含 Prisma `Skill` 对象的 `id`、`name`、`version`（本次提交版本）、`currentVersion`（已生效版本，首次公开 `PENDING` 时可能为 `null`）、`visibility`、`status` 以及 `collectForcedBySignature` / `collectForcedByVisibility`。

## Goals / Non-Goals

**Goals:**
- 在 `MarketProvider` 层以 `ApiResult<T>` 统一封装 3 个服务端接口，复用 `requestApiResult` 的 503 重试与错误信封解析。
- 抽取共享模块 `src/obs-transform.ts` 负责状态标签映射、状态格式化输出与轮询等待，供 `publish --wait` 和 `obs skills/status/retry` 复用，避免重复逻辑。
- 保持 `obs` 既有子命令（`add`/`list`/`refresh`/`install`/`uninstall`）与 `publish` 默认异步行为完全向后兼容。

**Non-Goals:**
- 不改写服务端接口或新增服务端路由。
- 不实现分页交互翻页器（`obs skills` 默认拉取 `page=1&pageSize=100` 并在有更多页时提示总数与 `--search`/`--status` 过滤）。
- 不做改造后文件的本地 diff 查看器。

## Decisions

### 1. 命令归属放在 `obs` 下而非顶层新命令
- **决策**：新增 `obs skills`、`obs status <name>`、`obs retry <name>`，同时给 `publish` 增加 `--wait` / `--wait-timeout`。
- **理由**：`obs` 已是 CLI 的可观测命令组（与 Market 网页 `/dashboard/observability` 一一对应，该页包含「接入配置」与「Skill 观测」两个 Tab），收拢在 `obs` 下不会让顶层命令膨胀。
- **备选方案**：新增顶层命令 `transform-status` → 否决，增加用户记忆负担且与 `obs` 割裂。

### 2. 新增 `src/obs-transform.ts` 作为共享逻辑层
- **决策**：把状态标签（`NONE`/`PENDING`/`RUNNING`/`SUCCESS`/`SIGNATURE_ONLY`/`FAILED`）、终态判定、轮询函数 `waitForObsTransform()`（支持注入 `sleep`/`now` 便于单元测试零等待执行）以及单条/列表输出格式化集中在 `src/obs-transform.ts`。
- **理由**：`publish.ts` 和 `obs.ts` 都需要轮询与状态渲染；依赖注入 `sleep`/`now` 让 vitest 单测无需真实等待 3 秒/180 秒即可完整覆盖成功、失败、`usingLastGood`、超时、API 报错等分支。

### 3. `publish --wait` 的版本号选取
- **决策**：`marketProvider.push()` 解析响应时保留 `version?: string`（服务端 `skill.version`，即本次 push 的版本号）和 `collectForcedBySignature?: boolean` / `collectForcedByVisibility?: boolean`。`publish --wait` 轮询时优先使用 `data.version ?? data.currentVersion`（若有本地 `--version` 则与服务端返回一致）。
- **理由**：首次 `--public` 推送处于 `PENDING` 时，`currentVersion` 可能为空或指向旧生效版，而 `skill.version` 才是本次推送并进入改造队列的候选版本。

### 4. 轮询终态与 `NONE` 处理
- **决策**：
  - 进行中态：`PENDING`、`RUNNING`（继续轮询）。
  - 成功终态：`SUCCESS`、`SIGNATURE_ONLY`（退出码 0）。
  - 失败终态：`FAILED`（退出码 1，打印 `note`；若 `usingLastGood` 为真额外说明当前仍沿用上一版可用产物）。
  - `NONE` 态：推送或触发重试后服务端可能极短暂尚未落库或未开启改造；共享轮询函数（同时服务 `publish --wait` 与 `obs retry --wait`）在遇到 `NONE` 时允许在超时内继续宽限轮询最多 2 次（共连续 3 次 `NONE`），仍为 `NONE` 则按“未触发可观测改造”提示并结束（退出码 0），避免死等 180 秒。`obs status` 单查遇到 `NONE` 直接展示“无改造记录”。

### 5. `obs` 子命令 `--api-key` 支持
- **决策**：`obs skills` / `obs status` / `obs retry` 支持 `--api-key <key>`（与 `publish`/`withdraw` 保持一致），通过 `getApiKey({ flagKey })` 统一读取凭证。

## Risks / Trade-offs

- **[Risk] 保留字扩展影响极少数用 `skills`/`status`/`retry` 作为 `agentName` 的用户** → Mitigation：`obs` 已有 `RESERVED_OBS_KEYWORDS` 保护机制，命中时给出明确报错提示，不影响已存在的接入记录。
- **[Risk] 轮询期间服务端改造耗时超过 180s** → Mitigation：提供 `--wait-timeout <seconds>` 允许按需延长；超时后打印当前状态与 `obs status <name>` 命令供后续手动查看，并按失败（`exitCode = 1`）退出以便 CI 感知。
- **[Risk] 伴生 Skill 位于外部仓库 `/Users/ly/codes/learn/liyang-skills`** → Mitigation：在 `tasks.md` 显式单列任务，实施阶段同步更新该目录文档并在验证报告中说明其处于本仓库 Git 之外（不混入本仓 commit）。
