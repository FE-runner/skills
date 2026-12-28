# Context: add-obs-transform-status

## 执行上下文
- 隔离方式：`worktree`；来源分支：`develop`；开发分支：`feature/obs-transform-status`；worktree 路径：`/Users/ly/.ly/worktrees/skills-cli/feature/obs-transform-status`
- 测试模式：`normal`（宿主默认配置）
- 执行模式：`full-auto`（全自动：review-plan → apply → review-code）
- 拆分确认结论：未拆分（单一范围）——`publish --wait` 与 `obs skills/status/retry` 共享同一套 Market API 封装、状态标签与轮询逻辑，属于同一个端到端体验闭环。

## 关键决策与边界
- 服务端零改动：已核对 `../skills-market`，`GET /api/skill/obsPreview`、`GET /api/observability/skillList`、`POST /api/skill/obsTransform/retry` 均已支持 `UserApiKey`（`Authorization: Bearer sk-...`）。
- 归口在 `obs` 命令组：对应 Market Web `/dashboard/observability` 的「Skill 观测」Tab，否决新建顶层命令。
- 伴生 Skill `/Users/ly/codes/learn/liyang-skills/src/blueai-skills-cli` 位于外部仓库，不在本仓 Git 跟踪范围内；apply 阶段同步更新，不纳入本仓 commit。
- 主动省略：不做本地文件 diff 渲染、不做交互翻页器、不暴露内部 `obsRefine` 参数。

## 方案自审
1. 正向闭环：What Changes 1–4 逐条映射到 design 决策 1–5 与 tasks 1.1–5.2，无断链。
2. 反向闭环：Tasks 1.1–6.1 全部可溯源至 What Changes 或 `testMode=normal` 验证要求，无孤儿任务。
3. 波及与并行冲突：
   - 基线波及：`cli-publish` 仅新增 `--wait`/`--wait-timeout` 与提示，未破坏既有推送/采集/错误契约；`cli-observability-agent` 仅扩展保留字集合并完整保留 `MODIFIED` 块。
   - 并行冲突：当前无其他未归档 change，无同名 `### Requirement:` 冲突。
4. 通用业务维度：
   - 权限：通过，`obs skills/status/retry` 与 `publish` 均走 `getApiKey` + Bearer 鉴权，401 统一提示重新登录；
   - 失败路径：通过，覆盖缺少 API Key、401/404/409/500/503、网络异常、轮询超时、`FAILED`、`usingLastGood`、缺版本号与非法参数；
   - 并发：通过，服务端 `retry` 对并发 `PENDING`/`RUNNING` 返回 409，CLI 如实报错；
   - 兼容/迁移：通过，`publish` 默认异步行为不变，仅新增 3 个 `obs` 保留字（`skills`/`status`/`retry`）。
5. 实施就绪：Tasks 1.1–6.1 均含明确文件路径、方法签名/参数与可执行验证命令，无模糊描述。

## 审查记录
- review-plan：2 轮，正常清零（第 1 轮修复 1 条 Critical：补齐 `NONE` 宽限语义与单查 Scenario 并统一三处口径；第 2 轮 Critical 0、Warning 1 影响落地=否已落 `review-findings.md`）。
- review-code：1 轮，正常清零（Critical 0、Warning 2 影响落地=否已落 `review-findings.md`、Info 2）。

## 实施说明
- `MarketProvider.push()` 保留既有契约测试（`tests/market-push.test.ts` 明确断言不透传 `collectForcedBySignature`/`collectForcedByVisibility` 历史字段），改为透传权威字段 `version` 与 `collectEnabled`；`publish.ts` 依据 `data.collectEnabled === true || collectEnabled !== false || isPublic === true` 判定可观测提示。
- `obs.ts` 未登录报错文案区分原接入子命令（保留 `再安装 BlueFlare 观测组件` 断言兼容）与新增 Skill 改造子命令（`skills`/`status`/`retry`）。
- 伴生 Skill `/Users/ly/codes/learn/liyang-skills/src/blueai-skills-cli/SKILL.md`（2.2.4 → 2.3.0）与 `references/publish.md` 已同步更新（位于外部仓库，不在本仓 commit 内）。
