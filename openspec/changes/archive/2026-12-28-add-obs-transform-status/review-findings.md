# 审查未修项快照：add-obs-transform-status

## 方案审查

- 执行轮次：2
- 记录时间：2026-12-28T15:46:00+08:00
- 审查基线：90f3919bb999a38ab73b6f95f0d0a77776092c77

1. [openspec/changes/add-obs-transform-status/specs/cli-obs-transform-status/spec.md:「轮询超时」Scenario（spec.md:97-99），关联「轮询遇到 NONE 宽限后未触发改造」Scenario（spec.md:93-95）] — 边界缺口：NONE 宽限进行中即到达 `--wait-timeout` 的情形（如连续 2 次 NONE 后超时先到）结局未定义。「轮询遇到 NONE…」场景只规定“在超时范围内宽限”且终局绑定在“连续 3 次 NONE”；而「轮询超时」场景的 WHEN 仅列“仍为 `PENDING` 或 `RUNNING`”，未含 NONE——超时打断 NONE 宽限时按退出码 0 还是 1、提示文案是什么，spec 无验收依据，tasks 2.1 的“NONE 宽限”与“超时”两组测试可能写出不一致实现。默认 180s 下极难触发（需 `--wait-timeout` 小于约 9 秒），故不构成 Critical。
   建议: 将「轮询超时」Scenario 的 WHEN 扩为“仍为 `PENDING`、`RUNNING` 或处于 NONE 宽限未满 3 次”，并明确该情形按超时语义（上报当前状态、提示稍后 `obs status`、退出码 1）处理；或维持现状并在 design 决策 4 加一句说明该边界按超时处理。
   可自动修复：否
   影响落地：否
   - 解决：本 change 内修复（commit 37aabcd）— 用户归档前核对确认

## 代码审查

- 执行轮次：1
- 记录时间：2026-12-28T15:57:00+08:00
- 审查基线：f8f00ad9586d3072f0a4857bd06458fc2ff4324e

1. [openspec/changes/add-obs-transform-status/tasks.md:5、openspec/changes/add-obs-transform-status/tasks.md:13、openspec/changes/add-obs-transform-status/proposal.md:13] — 计划口径与实现不一致：tasks 1.1/3.1 与 proposal What Changes 1 声称 `push()` 透传 `collectForcedBySignature`/`collectForcedByVisibility` 且提示判定条件含这两个字段；实现实际透传权威字段 `version` 与 `collectEnabled`（src/providers/market.ts:605-609），提示判定为 `data.collectEnabled === true || collectEnabled !== false || isPublic === true`（src/publish.ts:363），且既有测试 `ignores legacy Market force source fields without printing them`（src/publish.test.ts:623 起）明确把 collectForcedBy* 定位为需忽略的 legacy 字段。context.md:32 实施说明已记录新口径，proposal/tasks 三处未同步（同一事实多处在制品表述不一致，权威方明确=代码+context.md）。
   建议: 以 context.md「实施说明」与 src/publish.ts:363 为准，机械更新上述三处：判定条件改为 `data.collectEnabled === true || collectEnabled !== false || isPublic === true`，并删去"透传 collectForcedBySignature/collectForcedByVisibility"的说法（采纳推荐方向：统一为 context.md 口径）。
   可自动修复：是
   影响落地：否
   - 解决：本 change 内修复（commit 13942b3）— 同步 proposal.md/tasks.md 的 collectEnabled 口径与实现一致
2. [src/obs-transform.ts:30-32] — `isObsInProgressStatus()` 导出函数全仓（src/ 与 tests/）零调用方：`waitForObsTransform` 的"进行中"判断是隐式的（非终态即继续轮询），未使用该函数，属本次 diff 引入的无使用者抽象（ponytail：不引入没有当前使用者的抽象）。
   建议: 删除该导出（采纳推荐方向：删除，符合"删除优先于新增"；type-check 与既有测试可验证未改坏）。
   可自动修复：是
   影响落地：否
   - 解决：本 change 内修复（commit 13942b3）— 删除未使用的 isObsInProgressStatus 导出
