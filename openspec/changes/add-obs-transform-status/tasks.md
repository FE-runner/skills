# Tasks

## 1. MarketProvider 改造状态与重试接口封装

- [x] 1.1 在 `src/providers/market.ts` 中新增类型定义与 `MarketProvider` 方法：`getObsPreview(params: { skillId: string; version?: string; statusOnly?: boolean }, apiKey: string)`（`GET /api/skill/obsPreview`）、`listObsSkills(params: { page?: number; pageSize?: number; search?: string; status?: string }, apiKey: string)`（`GET /api/observability/skillList`）、`retryObsTransform(skillId: string, version: string, apiKey: string)`（`POST /api/skill/obsTransform/retry`），并扩展 `push()` 响应解析透传 `version?: string`、`collectForcedBySignature?: boolean`、`collectForcedByVisibility?: boolean`。验证：运行 `pnpm type-check` 通过（exit 0）。

## 2. 共享可观测改造状态轮询与格式化模块

- [x] 2.1 新建 `src/obs-transform.ts`，实现状态中文标签映射（`NONE`/`PENDING`/`RUNNING`/`SUCCESS`/`SIGNATURE_ONLY`/`FAILED`）、终态判定、`waitForObsTransform()`（3s 轮询间隔、默认 180s 超时、支持注入 `sleep`/`now`、`NONE` 宽限 2 次、超时/失败/API 报错分别返回结构化结果）、单条状态与 `--detail`（`summary`/`rewrites`/`items`）输出格式化以及 `obs skills` 列表格式化。验证：新建 `src/obs-transform.test.ts` 覆盖成功、仅签名、失败、`usingLastGood`、`NONE` 宽限、超时、API 报错与格式化输出，运行 `pnpm test src/obs-transform.test.ts` 全绿。

## 3. `publish --wait` 支持与异步提示

- [x] 3.1 在 `src/publish.ts` 的 `PublishOptions` 与 `parsePublishOptions` 中新增 `--wait` 与 `--wait-timeout <seconds>`（校验正整数），并校验 `--no-collect --wait` 参数冲突（在读取文件前报错不发请求）；在 `runPublish` 中：推送成功且开启可观测（`collectEnabled !== false || collectForcedBySignature || collectForcedByVisibility`）且未传 `--wait` 时打印 `obs status <name>` 查询提示；传入 `--wait` 时按 `data.version ?? data.currentVersion` 调用 `waitForObsTransform()`，改造失败/超时/API 报错时置 `process.exitCode = 1`。验证：在 `src/publish.test.ts` 补充参数解析与 `--wait` 轮询/提示用例，运行 `pnpm test src/publish.test.ts` 全绿。

## 4. `obs skills` / `obs status` / `obs retry` 子命令

- [x] 4.1 在 `src/obs.ts` 中将 `skills`、`status`、`retry` 加入 `RESERVED_OBS_KEYWORDS` 并扩展 `parseObsOptions`、`showObsHelp` 与 `runObs`：
  - `obs skills [--search <kw>] [--status <status>] [--json] [--api-key <key>]`
  - `obs status <name> [--version <ver>] [--detail] [--json] [--api-key <key>]`
  - `obs retry <name> [--version <ver>] [--wait] [--wait-timeout <seconds>] [--api-key <key>]`
  并同步更新 `src/cli.ts` 的 `showHelp()` 帮助文案。验证：在 `src/obs.test.ts` 补充保留字冲突、参数解析、`skills`/`status`/`retry` 正常与失败路径用例，运行 `pnpm test src/obs.test.ts src/cli.test.ts` 全绿。

## 5. 文档与伴生 Skill 同步

- [x] 5.1 更新仓库 `README.md` 中的 `publish` 与 `obs` 命令说明及示例，覆盖 `publish --wait`/`--wait-timeout` 与 `obs skills`/`obs status`/`obs retry`。验证：检查 `README.md` 对应章节与 `src/cli.ts` 选项名完全一致。
- [x] 5.2 同步更新伴生 skill `/Users/ly/codes/learn/liyang-skills/src/blueai-skills-cli/SKILL.md` 及 `/Users/ly/codes/learn/liyang-skills/src/blueai-skills-cli/references/publish.md`（补充 `publish --wait` 与 `obs skills/status/retry` 用法与说明，并适当提升 `SKILL.md` frontmatter `metadata.version`）。验证：回读更新后的 `SKILL.md` 与 `references/publish.md` 确认命令与参数名与 CLI 实现一致。

## 6. 全量校验

- [x] 6.1 运行 `pnpm type-check`、`pnpm test`、`pnpm format:check` 全部通过（exit 0）。
