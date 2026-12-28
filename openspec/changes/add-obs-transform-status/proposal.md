# Proposal

## Why

用户通过 `blueai-skills publish` 上传开启可观测（默认行为）的 Skill 后，服务端的可观测改造是异步执行的；当前 CLI 只在 `publish` 阶段返回推送结果，无法查询改造进度、最终状态（已接入 / 仅签名 / 失败）、失败原因 `note` 或改造摘要，也无法从终端重试失败的改造，用户只能切到 Market Web 端「可观测 → Skill 观测」手动查看。而 `skills-market` 服务端已具备支持 `UserApiKey` 鉴权的 `obsPreview`、`observability/skillList` 与 `obsTransform/retry` 接口，只需在 CLI 侧补齐命令与轮询闭环即可打通终端体验。

## What Changes

1. **MarketProvider 扩展**：在 `src/providers/market.ts` 新增 3 个带 API Key 鉴权的方法（统一走 `requestApiResult` 返回 `ApiResult<T>`，沿用 503 有界重试与 401 重新登录提示）：
   - `getObsPreview(params, apiKey)` → `GET /api/skill/obsPreview`（支持 `statusOnly` 与完整预览模式）
   - `listObsSkills(params, apiKey)` → `GET /api/observability/skillList`
   - `retryObsTransform(skillId, version, apiKey)` → `POST /api/skill/obsTransform/retry`
   - 同时扩展 `push()` 返回解析以透传服务端返回的 `version`（即本次推送的版本号，用于公开审核 `PENDING` 时仍可定位 `version`）与 `collectForcedBySignature`/`collectForcedByVisibility`。
2. **`publish --wait`（上传后等待改造结果）**：
   - 新增 `--wait` 与 `--wait-timeout <seconds>`（默认 180 秒，正整数）选项；默认仍异步返回不破坏既有脚本。
   - 推送成功且本次开启可观测（非 `--no-collect` 或服务端强制开启）但未传 `--wait` 时，打印一行后续查询提示（`obs status <name>`）。
   - 传入 `--wait` 时，以 `skillId + targetVersion` 轮询 `GET /api/skill/obsPreview?statusOnly=1`（3 秒间隔），直到 `latestAttemptStatus` 进入终态（`SUCCESS` / `SIGNATURE_ONLY` / `FAILED`）、连续 3 次为 `NONE`（首遇 `NONE` 后宽限轮询最多 2 次，视为未触发可观测改造并退出码 0）或超时：
     - `SUCCESS` / `SIGNATURE_ONLY`：打印改造结果，保持退出码 0；
     - `FAILED`：打印失败原因 `note`（若 `usingLastGood=true` 明确注明仍沿用上一版可用产物），置 `process.exitCode = 1`；
     - 超时或轮询期间 API 报错：按失败上报当前状态并提示稍后执行 `obs status <name>`，置 `process.exitCode = 1`。
   - 传入 `--no-collect --wait` 且未传 `--public` 时，本地直接报参数冲突错误（公开发布的 `--public --no-collect` 仍由既有门禁拦截）。
3. **`obs` 新增 3 个 Skill 改造子命令**（并加入 `RESERVED_OBS_KEYWORDS`，防止被当作接入名）：
   - `obs skills [--search <kw>] [--status <status>] [--json] [--api-key <key>]`：列出当前用户名下有改造记录的 Skill 与各版本状态（与 Web 端「Skill 观测」同源）。
   - `obs status <name> [--version <ver>] [--detail] [--json] [--api-key <key>]`：查询单个 Skill 的改造状态与失败原因 `note`；`--detail` 拉取完整预览并打印 `summary`、改写数 `rewrites` 与精修条目 `items`。
   - `obs retry <name> [--version <ver>] [--wait] [--wait-timeout <seconds>] [--api-key <key>]`：触发指定 Skill 版本的改造重试，可选 `--wait` 等待重试结果。
4. **文档与伴生 Skill 同步**：
   - 更新 `src/cli.ts`、`src/obs.ts` 帮助文案与 `README.md`。
   - 同步伴生 skill `/Users/ly/codes/learn/liyang-skills/src/blueai-skills-cli/SKILL.md` 及 `references/publish.md`（不在本仓库 Git 内，实施阶段同步更新并校验）。

### 范围边界（非目标）
- 不修改 `skills-market` 服务端任何代码或接口契约。
- 不做改造后文件的本地 diff 渲染或下载（`obs status --detail` 只展示 `summary`/`rewrites` 计数/`items` 摘要）。
- 不支持 `obs retry --no-refine` 等高级内部参数，沿用服务端默认精修策略。

## Capabilities

### New Capabilities
- `cli-obs-transform-status`: 通过 CLI 查询、轮询与重试 Market Skill 的可观测改造状态（`obs skills`、`obs status`、`obs retry` 与共享轮询机制）。

### Modified Capabilities
- `cli-publish`: 为 `publish` 增加 `--wait` / `--wait-timeout` 选项与非阻塞推送后的查询提示，并拒绝 `--no-collect --wait` 参数冲突。
- `cli-observability-agent`: 将 `skills`、`status`、`retry` 加入 `obs` 子命令保留字集合，防止与接入名 `agentName` 冲突。

## Impact

- **代码文件**：`src/providers/market.ts`、`src/publish.ts`、`src/obs.ts`、`src/cli.ts`、新增共享轮询/状态格式化模块（如 `src/obs-transform.ts`）。
- **测试文件**：`src/publish.test.ts`、`src/obs.test.ts`、新增 `src/obs-transform.test.ts`、`src/cli.test.ts`。
- **文档与外部伴生 Skill**：`README.md`、`/Users/ly/codes/learn/liyang-skills/src/blueai-skills-cli/SKILL.md` 与 `references/publish.md`。
- **兼容影响**：向后兼容；`publish` 默认仍异步返回，仅新增 3 个 `obs` 子命令保留字（`skills`/`status`/`retry`）。
