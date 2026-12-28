# Spec Delta

## MODIFIED Requirements

### Requirement: 换发安装 token（refresh）

`skills obs refresh <agentId>` 命令 SHALL **仅接受 agentId**（UUID，36 位，与 serviceName 同源）作为参数，请求换发该记录的 installToken（旧 token 立即作废），并返回带新 token 的**双平台安装命令**（macOS/Linux + Windows）。

#### Scenario: 按 agentId 换发 token

- **WHEN** 用户运行 `skills obs refresh 11111111-2222-4333-8444-555555555555`
- **THEN** CLI 调用 renewToken API，打印带新 installToken 的 macOS/Linux 与 Windows 两条安装命令

#### Scenario: agentId 参数缺失或非 UUID

- **WHEN** 用户运行 `skills obs refresh`（缺 agentId）或传入非 36 位 UUID
- **THEN** CLI 提示用法错误并不发起请求

#### Scenario: agentName 为保留字拒绝

- **WHEN** 用户意图创建名为 `list`/`refresh`/`add`/`install`/`uninstall`/`skills`/`status`/`retry` 的接入记录（如 `skills obs add status`），而该位置参数已被子命令语义占用
- **THEN** CLI 提示保留字冲突并退出非零，不发起创建请求
