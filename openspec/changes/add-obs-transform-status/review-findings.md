# 审查未修项快照：add-obs-transform-status

## 方案审查

- 执行轮次：2
- 记录时间：2026-12-28T15:46:00+08:00
- 审查基线：90f3919bb999a38ab73b6f95f0d0a77776092c77

1. [openspec/changes/add-obs-transform-status/specs/cli-obs-transform-status/spec.md:「轮询超时」Scenario（spec.md:97-99），关联「轮询遇到 NONE 宽限后未触发改造」Scenario（spec.md:93-95）] — 边界缺口：NONE 宽限进行中即到达 `--wait-timeout` 的情形（如连续 2 次 NONE 后超时先到）结局未定义。「轮询遇到 NONE…」场景只规定“在超时范围内宽限”且终局绑定在“连续 3 次 NONE”；而「轮询超时」场景的 WHEN 仅列“仍为 `PENDING` 或 `RUNNING`”，未含 NONE——超时打断 NONE 宽限时按退出码 0 还是 1、提示文案是什么，spec 无验收依据，tasks 2.1 的“NONE 宽限”与“超时”两组测试可能写出不一致实现。默认 180s 下极难触发（需 `--wait-timeout` 小于约 9 秒），故不构成 Critical。
   建议: 将「轮询超时」Scenario 的 WHEN 扩为“仍为 `PENDING`、`RUNNING` 或处于 NONE 宽限未满 3 次”，并明确该情形按超时语义（上报当前状态、提示稍后 `obs status`、退出码 1）处理；或维持现状并在 design 决策 4 加一句说明该边界按超时处理。
   可自动修复：否
   影响落地：否
