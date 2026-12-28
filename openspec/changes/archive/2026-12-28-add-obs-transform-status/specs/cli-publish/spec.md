# Spec Delta

## ADDED Requirements

### Requirement: 推送后等待可观测改造结果（`--wait` / `--wait-timeout`）

`skills publish` SHALL 支持 `--wait` 与 `--wait-timeout <seconds>`（默认 180 秒，正整数）选项。未传 `--wait` 时保持异步返回；若本次推送已开启可观测（未传 `--no-collect` 或服务端返回强制开启），CLI SHALL 在推送成功后输出一行 `obs status <name>` 查询提示。传入 `--wait` 时，推送成功后 CLI SHALL 使用服务端返回的 `skillId` 与目标版本号轮询可观测改造结果，并在改造失败或超时时置 `process.exitCode = 1`。

#### Scenario: 默认推送开启可观测但不传 --wait
- **WHEN** 用户执行 `skills publish`（未传 `--wait` 与 `--no-collect`）且推送成功
- **THEN** CLI 保持异步返回，并在推送成功信息后提示可通过 `skills obs status <name>` 查看可观测改造结果

#### Scenario: 推送并等待改造成功
- **WHEN** 用户执行 `skills publish --wait` 且服务端异步改造最终返回 `SUCCESS` 或 `SIGNATURE_ONLY`
- **THEN** CLI 打印推送成功信息后轮询改造状态，终态到达时打印改造结果，退出码为 0

#### Scenario: 推送并等待改造失败
- **WHEN** 用户执行 `skills publish --wait` 且改造最终返回 `FAILED`
- **THEN** CLI 打印失败原因 `note`（若 `usingLastGood=true` 注明沿用上一版可用产物）并置 `process.exitCode = 1`

#### Scenario: 公开审核 PENDING 时仍按推送版本轮询
- **WHEN** 用户执行 `skills publish --public --wait` 且推送返回 `status: "PENDING"`（`currentVersion` 可能仍为旧版或空，`version` 为本次推送版本）
- **THEN** CLI 使用本次推送版本（优先 `data.version`，回退 `data.currentVersion`）轮询 `obsPreview`

#### Scenario: --no-collect 与 --wait 互斥
- **WHEN** 用户执行 `skills publish --no-collect --wait`
- **THEN** CLI 在读取文件前报参数冲突错误并置 `process.exitCode = 1`，不发起 push 请求

#### Scenario: --wait-timeout 非法
- **WHEN** 用户执行 `skills publish --wait --wait-timeout 0` 或 `--wait-timeout abc`
- **THEN** CLI 在读取文件前报参数错误并置 `process.exitCode = 1`，不发起 push 请求
