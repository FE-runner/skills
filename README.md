# blueai-skills

> 本项目 fork 自 [vercel-labs/skills](https://github.com/vercel-labs/skills)，为公司内部定制版本，仅供内部使用。

开放式 AI Agent 技能生态系统的 CLI 工具。

<!-- agent-list:start -->

Supports **Claude Code**, **Codex**, **OpenClaw**, **Hermes**, and [43 more](#available-agents).

<!-- agent-list:end -->

## 安装技能

```bash
npx blueai-skills add a2ui-components
```

### 来源格式

```bash
# Skills Market — 按名称安装
npx blueai-skills add a2ui-components

# Skills Market — 指定版本
npx blueai-skills add a2ui-components@1.0.0

# Skills Market — 安装私有技能（需 authorId 前缀）
npx blueai-skills add <authorId>/create-adaptable-composable

# Skills Market — 安装团队全部技能（t_ 前缀 + teamId）
npx blueai-skills add t_<teamId>/<teamName>

# Skills Market — 安装指定团队 Skill（ts_ 前缀 + SkillTeam ID）
npx blueai-skills add ts_<skillTeamId>/<skillName>

# COS 直链 — 浏览可用技能
npx blueai-skills add https://<bucket>.cos.<region>.myqcloud.com/<prefix>/ --list

# COS 直链 — 安装全部技能
npx blueai-skills add https://<bucket>.cos.<region>.myqcloud.com/<prefix>/ --all

# GitHub 简写格式 (owner/repo)
npx blueai-skills add owner/repo

# 完整 GitHub URL
npx blueai-skills add https://github.com/owner/repo

# 指向仓库中某个技能的直接路径
npx blueai-skills add https://github.com/owner/repo/tree/main/skills/my-skill

# GitLab URL
npx blueai-skills add https://gitlab.com/owner/repo

# 任意 git URL
npx blueai-skills add git@github.com:owner/repo.git

# 本地路径
npx blueai-skills add ./my-local-skills
```

### 选项

| 选项                      | 说明                                                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-g, --global`            | 安装到用户目录而非项目目录                                                                                                                         |
| `-a, --agent <agents...>` | <!-- agent-names:start -->Target specific agents (e.g., `claude-code`, `codex`). See [Available Agents](#available-agents)<!-- agent-names:end --> |
| `-s, --skill <skills...>` | 按名称安装指定技能（使用 `'*'` 安装所有技能）                                                                                                      |
| `-l, --list`              | 列出可用技能但不安装                                                                                                                               |
| `--copy`                  | 复制文件到 Agent 目录而非使用符号链接                                                                                                              |
| `-y, --yes`               | 跳过所有确认提示；未指定 `-g` 时默认安装到**项目**，安装方式默认为**符号链接**（多 Agent）或复制（单 Agent）                                       |
| `--all`                   | 将所有技能安装到所有 Agent，无需确认                                                                                                               |
| `--observability`         | 显式开启观测并记录 `collectConsent=true`；不传时交互安装要求选择，`-y`/CI 默认关闭                                                                 |

### 示例

```bash
# 列出仓库中的技能
npx blueai-skills add owner/repo --list

# 安装指定技能
npx blueai-skills add owner/repo --skill my-skill --skill another-skill

# 安装名称含空格的技能（需加引号）
npx blueai-skills add owner/repo --skill "Skill With Spaces"

# 安装到指定 Agent
npx blueai-skills add a2ui-components -a claude-code -a opencode

# 非交互式安装（适用于 CI/CD）
npx blueai-skills add a2ui-components -g -a claude-code -y --observability

# 将仓库中所有技能安装到所有 Agent
npx blueai-skills add owner/repo --all

# 将所有技能安装到指定 Agent
npx blueai-skills add owner/repo --skill '*' -a claude-code

# 将指定技能安装到所有 Agent
npx blueai-skills add owner/repo --agent '*' --skill my-skill

# 安装团队全部技能（在团队页面复制命令）
npx blueai-skills add t_<teamId>/<teamName>

# 安装指定团队 Skill（SkillTeam 详情页复制命令）
npx blueai-skills add ts_<skillTeamId>/<skillName>

# 安装团队全部技能，指定 Agent 和全局范围，静默执行
npx blueai-skills add t_<teamId>/<teamName> -a claude-code -g -y

# 项目级安装并显式同意数据采集
npx blueai-skills add owner/repo --observability

# 全局安装并显式同意数据采集
npx blueai-skills add owner/repo -g --observability

# 团队一键安装并显式同意数据采集
npx blueai-skills add t_<teamId>/<teamName> -g --observability
```

### 团队安装

通过 `t_<teamId>/<teamName>` 格式一次安装某个 Skills Market 团队的全部已审核技能。

通过 `ts_<skillTeamId>/<skillName>` 格式安装团队内的一个 Skill。`skillTeamId` 是团队详情里该 Skill 的稳定 ID；名称用于识别目标，实际版本与 release 由 Market 解析并以不可变 `releaseId` 锁定。`ts_` 命令不接受显式 `@version`，避免绕过团队审核版本。

安装命令可在团队页面的"安装命令"按钮中复制。

```bash
# 安装团队全部技能（交互式选择 Agent / 范围 / 安装方式）
npx blueai-skills add t_<teamId>/<teamName>

# 静默安装：指定 Agent、全局范围、跳过所有确认
npx blueai-skills add t_<teamId>/<teamName> -a claude-code -g -y

# 安装团队中的一个 Skill
npx blueai-skills add ts_<skillTeamId>/<skillName> -a claude-code -g -y
```

支持全部 `add` 选项：`--agent`、`--global`、`--copy`、`--yes`、`--observability`。Agent、安装范围和安装方式在循环开始前统一询问一次，后续每个技能静默复用同一配置；项目级与全局安装都会保存各自的采集决定。每个团队 Skill 只请求一次 release-bound 安装响应，同一响应既用于识别可观测 Skill 也用于落盘；传 `--observability` 时为参与本次安装的每个 Skill 记录 `collectConsent=true`。

### 安装范围

| 范围       | 标志     | 路径                | 用途                     |
| ---------- | -------- | ------------------- | ------------------------ |
| **项目级** | （默认） | `./<agent>/skills/` | 提交到项目中，与团队共享 |
| **全局**   | `-g`     | `~/<agent>/skills/` | 在所有项目中可用         |

### 安装方式

交互式安装时可选择：

| 方式                 | 说明                                                        |
| -------------------- | ----------------------------------------------------------- |
| **符号链接**（推荐） | 从各 Agent 创建到规范副本的符号链接。单一数据源，便于更新。 |
| **复制**             | 为每个 Agent 创建独立副本。适用于不支持符号链接的环境。     |

## 其他命令

| 命令                                | 说明                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `npx blueai-skills list`            | 列出已安装的技能（别名：`ls`）                                              |
| `npx blueai-skills find [query]`    | 交互式搜索或按关键词搜索技能                                                |
| `npx blueai-skills remove [skills]` | 从 Agent 中移除已安装的技能                                                 |
| `npx blueai-skills check`           | 检查可用的技能更新（默认项目级，`-g` 全局）                                 |
| `npx blueai-skills update`          | 更新已安装技能到最新版本（默认项目级，`-g` 全局）                           |
| `npx blueai-skills track list`      | 查看 Skill 采集同意状态（默认项目级，`-g` 全局）                            |
| `npx blueai-skills track on/off`    | 开启或关闭 Skill 采集同意（默认项目级，`-g` 全局）                          |
| `npx blueai-skills init [name]`     | 创建新的 SKILL.md 模板                                                      |
| `npx blueai-skills login <api-key>` | 保存 Skills Market API Key，供 publish/withdraw/whoami 鉴权                 |
| `npx blueai-skills whoami`          | 查看当前保存的 API Key 对应的登录用户                                       |
| `npx blueai-skills publish [path]`  | 将本地 Skill 推送/更新到市场（私有 upsert，或 `--public` 推送为公开 Skill） |
| `npx blueai-skills withdraw <name>` | 撤回处于审核中（PENDING）的公开 Skill                                       |

### `blueai-skills track`

`track` 只修改当前 scope 的 lock 中对应 Skill 的 `collectConsent`，不会重装 Skill、改变版本或删除历史采集数据。

```bash
# 查看项目级采集状态
npx blueai-skills track list

# 关闭项目级 Skill 的采集同意
npx blueai-skills track off my-skill

# 查看全局采集状态
npx blueai-skills track list -g

# 关闭全局 Skill 的采集同意
npx blueai-skills track off my-skill --global

# 重新开启采集同意
npx blueai-skills track on my-skill
```

### `blueai-skills list`

列出已安装的技能，类似于 `npm ls`。默认只列**项目级**，要看全局必须显式加 `-g`（两次调用互不合并）。

```bash
# 列出项目级已装技能（默认范围）
npx blueai-skills list

# 仅列出全局技能
npx blueai-skills ls -g

# 按指定 Agent 筛选
npx blueai-skills ls -a claude-code -a cursor

# 输出结构化 JSON（脚本消费用，不带颜色/截断）
npx blueai-skills ls --json
```

`--json` 每条记录的字段为 `name`、`path`、`scope`、`agents`、`author`、`authorId`；文本模式在作者可知时额外打印一行 `Author:`。

**作者字段口径**：`author` 优先取市场返回的作者姓名（市场安装时写入 lock，因此离线可读）；GitHub 技能没有姓名字段，回退为仓库所有者（`owner/repo` 的 owner）；本地、COS 等来源为 `null`。`authorId` 是市场作者的用户 ID，非市场技能为 `null`。旧版市场安装的条目没有姓名，`author` 为空，重装一次即可补全——不要按字段缺失判故障。

### `blueai-skills find`

交互式搜索或按关键词搜索技能。搜索结果在作者可知时附带 `by <作者>`；市场未返回该字段时不显示，也不报错。

```bash
# 交互式搜索（fzf 风格）
npx blueai-skills find

# 按关键词搜索
npx blueai-skills find typescript

# 搜索时包含私有和团队技能（需传入飞书 union_id）
npx blueai-skills find typescript --uid on_xxx
```

### `blueai-skills login` / `blueai-skills whoami` / `blueai-skills publish` / `blueai-skills withdraw`

将本地写好的 Skill 发布到 Skills Market（默认私有并开启可观测），可选分发到团队；也可撤回卡在审核中的公开 Skill。

```bash
# 保存市场 API Key（也可设置环境变量 SKILLS_API_KEY，优先级更高）
npx blueai-skills login sk-xxxx

# 查看当前 Key 对应的登录用户（不确定是否登录/Key 是否还有效时用）
npx blueai-skills whoami

# 推送当前目录下的 Skill（同名则更新，不同名则创建；默认私有并开启可观测）
npx blueai-skills publish

# 指定目录、覆盖版本号
npx blueai-skills publish ./my-skill --version 2.0.0

# 设置市场展示信息
npx blueai-skills publish ./my-skill \
  --display-name "我的技能" \
  --brief "技能简介" \
  --skill-type CMD \
  --category AUTOMATION \
  --changelog "首次发布"

# 推送后分发到多个团队审核
npx blueai-skills publish --team team-a,team-b

# 推送为公开 Skill（新建/更新均走审核，非立即生效；--public 与 --team 可叠加）
npx blueai-skills publish --public

# 显式开启可观测（默认行为）；开启后不可关闭
npx blueai-skills publish --collect

# 确保尚未开启可观测的 Skill 不开启；不能关闭已经开启的可观测
npx blueai-skills publish --no-collect

# 推送后阻塞等待可观测改造结果（默认超时 180 秒，可用 --wait-timeout 调整）
npx blueai-skills publish --wait
npx blueai-skills publish --wait --wait-timeout 300

# 撤回处于 PENDING 状态的公开 Skill
npx blueai-skills withdraw my-skill
```

`publish` 支持的参数：

| 参数                    | 说明                                                          |
| ----------------------- | ------------------------------------------------------------- |
| `[path]`                | 本地技能目录，缺省为当前目录                                  |
| `--display-name <name>` | 市场展示名称，不修改 `SKILL.md` 的 `name`                     |
| `--brief <text>`        | 技能简介，最多 128 个字符；不传时由服务端 AI 生成             |
| `--skill-type <type>`   | `SKILL`、`TOOL`、`CMD`、`MCP` 或 `PLUGIN`；不传时自动推断     |
| `--category <name>`     | 技能分类；不传时更新继承原值、新建默认为 `OTHER`              |
| `--version <x.y.z>`     | 覆盖版本号；不传时由服务端自动递增                            |
| `--changelog <text>`    | 变更日志，最多 512 个字符；不传时由服务端 AI 生成             |
| `--public`              | 发布为公开 Skill，进入审核；默认私有                          |
| `--collect`             | 显式开启可观测；默认即开启，开启后不可关闭                                   |
| `--no-collect`          | 仅确保尚未开启可观测的 Skill 不开启，不能关闭已经开启的可观测                |
| `--wait`                | 推送后轮询等待可观测改造结果；改造失败或超时退出码为 1（不可与 `--no-collect` 同用） |
| `--wait-timeout <秒>`   | `--wait` 轮询超时秒数，正整数，默认 180                                      |
| `--team <id1,id2>`      | 发布到指定团队，多个团队 ID 用逗号分隔                                       |
| `--api-key <key>`       | 本次请求临时使用指定 API Key                                                 |

不传采集参数时默认开启可观测，等价于 `--collect`。可观测状态一旦开启后不可关闭，不区分公开、私有或团队发布范围；使用 `--no-collect` 更新已经开启可观测的 Skill 时，CLI 会提示本次更新后仍保持开启。`--public --no-collect` 会在读取文件前由 CLI 本地报错，不会发起 push。

### Agent 可观测（obs）

管理 Agent 可观测接入（与市场平台网页共用同一份接入记录）：创建接入、查看清单、换发安装凭证、本机安装/卸载 BlueFlare 观测组件。接入为单一 loongsuite 方案（BlueFlare 观测组件自动发现本机全部 Agent），**创建不再需要 `--agent`**。

命令组内置**本机安装状态分层检测**（纯文件信号，不执行任何插件命令）：`config.json` 的 serviceNamePrefix（配置）+ `current`/`bin`/`versions` 程序文件痕迹（二进制）+ pid 文件进程探测（运行中）。检测会依次查看 `BLUEAI_OBS_PILOT_DIR`、`LOONGSUITE_PILOT_DATA_DIR`、当前 HOME、`BLUEAI_AGENT_HOME`/`HERMES_HOME`/`OPENCLAW_HOME` 以及 `/opt/<agent>/.loongsuite-pilot`，因此 CLI HOME 与 Agent HOME 不同时仍能识别实际安装。`obs list` 独立展示本机安装状态，只有 serviceName 恰好一致时才给对应记录打 `✓`；`obs install` 在本机已有完整安装时二次确认；`obs add`/`obs` 创建结果附带下一步安装指引。

前置：先 `npx blueai-skills login <api-key>` 登录（API Key 在市场平台「头像 → API Keys」页生成）。

```bash
# 使用本机 hostname 作为 agentName，创建接入并打印双平台安装命令
npx blueai-skills obs

# 显式指定 agentName（"add" 是 create 的别名）
npx blueai-skills obs <agentName>
npx blueai-skills obs add <agentName> --note "办公机"

# 列出接入清单（每行含 agentId〔UUID〕，供 obs refresh 使用；本机已装的接入带 ✓ 标记）
npx blueai-skills obs list

# 按 agentId 换发安装凭证（旧凭证立即失效；新凭证 5 分钟内有效且仅能用一次）
npx blueai-skills obs refresh 7a5123d3-caae-4801-8078-c806baf43b69

# 换发凭证并立即在本机执行安装（已有完整安装时二次确认；探针默认装本机，按宿主平台选命令）
npx blueai-skills obs install 7a5123d3-caae-4801-8078-c806baf43b69

# 本机卸载 BlueFlare 观测组件（--purge 连同本地数据一起删除）
npx blueai-skills obs uninstall [--purge]

# 列出当前用户名下有可观测改造记录的 Skill 与各版本状态（与网页端「Skill 观测」同源）
npx blueai-skills obs skills [--search <kw>] [--status <status>] [--json]

# 查询单个 Skill 的可观测改造状态与失败原因（--detail 附带改造摘要、改写数量与精修条目）
npx blueai-skills obs status my-skill [--version <ver>] [--detail] [--json]

# 重试指定 Skill 版本的可观测改造（--wait 等待重试结果）
npx blueai-skills obs retry my-skill [--version <ver>] [--wait] [--wait-timeout <秒>]

# 查看 obs 帮助
npx blueai-skills obs --help
```

项目级和全局安装都支持 `--observability`。该参数显式开启观测；不传时，交互安装会展示开发者改进计划并要求选择，`-y`/CI 环境默认关闭。lock 已有选择时直接复用。它不切换安装文件，CLI 始终安装 Market 返回的 active artifact。采集状态按范围隔离：全局记录在 `~/.agents/.skill-lock.json`，项目级记录在当前项目的 `skills-lock.json`。仅有可观测 Skill 且 `collectConsent=true` 时才引导安装 BlueFlare 观测组件。

安装完成后，CLI 会分别报告采集同意是否已写入，以及观测组件是否已安装。即使本机已经装有组件、无需重复安装，也会明确显示 `collectConsent=true/false`；安装锁写入失败时不会宣称采集同意已经记录。

```text
采集状态：已记录（collectConsent=true，范围：全局）
观测组件：本机已安装且正在运行，无需重复安装
数据上报：尚未验证平台是否收到数据
```

交互提示会明确询问是否安装 BlueFlare 观测组件。确认开启后，CLI 先在 Skill 市场登记本机，再安装组件；成功提示“BlueFlare 观测组件安装完成”只表示本机安装完成，不代表已经校验平台能够收到数据。

本 CLI 版本要求 Market 支持“安装请求无 `report`、active artifact + `OBS_VERSION_UNAVAILABLE`”契约，需与 `skills-market` 配套发布；旧 Market 不兼容。

本地联调：默认连生产平台，可用 `SKILLS_SITE` 指向本地服务（如本地平台跑在 3001）：

```bash
SKILLS_SITE=http://localhost:3001 npx blueai-skills obs list
```

安装命令示例（平台随记录生成的一次性凭证，5 分钟有效、用完即废、404 属预期；`os=unix|windows` 决定渲染 bash / PowerShell 脚本）：

```bash
# macOS/Linux
curl -fsSL "http://localhost:3001/api/observability/install?token=<token>&os=unix" | bash

# Windows（PowerShell）
Invoke-WebRequest -Uri "http://localhost:3001/api/observability/install?token=<token>&os=windows" -OutFile "$env:TEMP\skills-obs.ps1" -UseBasicParsing; powershell -ExecutionPolicy Bypass -File "$env:TEMP\skills-obs.ps1"
```

### 选项

| 选项               | 说明                                                              |
| ------------------ | ----------------------------------------------------------------- |
| `--uid <union_id>` | 传入飞书 union_id，搜索结果中额外包含你的私有技能和所在团队的技能 |

### `blueai-skills check` / `blueai-skills update`

检查和更新已安装的技能。默认检查项目级（local lock），加 `-g` 检查全局。

```bash
# 检查项目级技能是否有更新
npx blueai-skills check

# 检查全局技能是否有更新
npx blueai-skills check -g

# 更新项目级技能到最新版本
npx blueai-skills update

# 更新全局技能到最新版本
npx blueai-skills update -g
```

Market 技能通过批量构建检测比较 `version + releaseSeq`；同版本产生新观测构建时也会标记更新。安装时在修改目标目录前校验 `buildHash`，再按原逻辑清理并直接写入；多个 Agent 任一目标失败时整次安装返回失败且不推进 lock。GitHub 技能通过文件夹 hash 比对检测更新。CLI 不增加 daemon 或系统定时任务，自动巡检由 BlueFlare 调用 `check/update`。

完整命令范围、输出示例和排查方式见 [`docs/check-update.md`](docs/check-update.md)。

### `blueai-skills init`

```bash
# 在当前目录创建 SKILL.md
npx blueai-skills init

# 在子目录中创建新技能
npx blueai-skills init my-skill
```

### `blueai-skills remove`

从 Agent 中移除已安装的技能。

```bash
# 交互式移除（从已安装技能中选择）
npx blueai-skills remove

# 按名称移除指定技能
npx blueai-skills remove web-design-guidelines

# 移除多个技能
npx blueai-skills remove frontend-design web-design-guidelines

# 从全局范围移除
npx blueai-skills remove --global web-design-guidelines

# 仅从指定 Agent 移除
npx blueai-skills remove --agent claude-code cursor my-skill

# 移除所有已安装技能，无需确认
npx blueai-skills remove --all

# 从指定 Agent 移除所有技能
npx blueai-skills remove --skill '*' -a cursor

# 从所有 Agent 移除指定技能
npx blueai-skills remove my-skill --agent '*'

# 使用 'rm' 别名
npx blueai-skills rm my-skill
```

| 选项           | 说明                                     |
| -------------- | ---------------------------------------- |
| `-g, --global` | 从全局范围（~/）移除而非项目范围         |
| `-a, --agent`  | 从指定 Agent 移除（使用 `'*'` 表示全部） |
| `-s, --skill`  | 指定要移除的技能（使用 `'*'` 表示全部）  |
| `-y, --yes`    | 跳过确认提示                             |
| `--all`        | `--skill '*' --agent '*' -y` 的简写      |

## 什么是 Agent 技能？

Agent 技能是可复用的指令集，用于扩展编程 Agent 的能力。它们定义在 `SKILL.md` 文件中，包含带有 `name` 和 `description` 的 YAML 前置数据。

技能可以让 Agent 执行专门的任务，例如：

- 从 git 历史生成发布说明
- 按照团队约定创建 PR
- 与外部工具集成（Linear、Notion 等）

在 **Skills Market** 探索更多技能

## 支持的 Agent

技能可安装到以下任意 Agent：

<!-- supported-agents:start -->

| Agent                                 | `--agent`                                | Project Path           | Global Path                     |
| ------------------------------------- | ---------------------------------------- | ---------------------- | ------------------------------- |
| Claude Code                           | `claude-code`                            | `.claude/skills/`      | `~/.claude/skills/`             |
| Codex                                 | `codex`                                  | `.agents/skills/`      | `~/.codex/skills/`              |
| OpenClaw                              | `openclaw`                               | `skills/`              | `~/.openclaw/skills/`           |
| Hermes                                | `hermes`                                 | `skills/`              | `~/.hermes/skills/`             |
| WorkBuddy                             | `workbuddy`                              | `.workbuddy/skills/`   | `~/.workbuddy/skills/`          |
| AdaL                                  | `adal`                                   | `.adal/skills/`        | `~/.adal/skills/`               |
| Amp, Kimi Code CLI, Replit, Universal | `amp`, `kimi-cli`, `replit`, `universal` | `.agents/skills/`      | `~/.config/agents/skills/`      |
| Antigravity                           | `antigravity`                            | `.agents/skills/`      | `~/.gemini/antigravity/skills/` |
| Augment                               | `augment`                                | `.augment/skills/`     | `~/.augment/skills/`            |
| IBM Bob                               | `bob`                                    | `.bob/skills/`         | `~/.bob/skills/`                |
| Cline, Warp                           | `cline`, `warp`                          | `.agents/skills/`      | `~/.agents/skills/`             |
| CodeBuddy                             | `codebuddy`                              | `.codebuddy/skills/`   | `~/.codebuddy/skills/`          |
| Command Code                          | `command-code`                           | `.commandcode/skills/` | `~/.commandcode/skills/`        |
| Continue                              | `continue`                               | `.continue/skills/`    | `~/.continue/skills/`           |
| Cortex Code                           | `cortex`                                 | `.cortex/skills/`      | `~/.snowflake/cortex/skills/`   |
| Crush                                 | `crush`                                  | `.crush/skills/`       | `~/.config/crush/skills/`       |
| Cursor                                | `cursor`                                 | `.agents/skills/`      | `~/.cursor/skills/`             |
| Deep Agents                           | `deepagents`                             | `.agents/skills/`      | `~/.deepagents/agent/skills/`   |
| Droid                                 | `droid`                                  | `.factory/skills/`     | `~/.factory/skills/`            |
| Firebender                            | `firebender`                             | `.agents/skills/`      | `~/.firebender/skills/`         |
| Gemini CLI                            | `gemini-cli`                             | `.agents/skills/`      | `~/.gemini/skills/`             |
| GitHub Copilot                        | `github-copilot`                         | `.agents/skills/`      | `~/.copilot/skills/`            |
| Goose                                 | `goose`                                  | `.goose/skills/`       | `~/.config/goose/skills/`       |
| iFlow CLI                             | `iflow-cli`                              | `.iflow/skills/`       | `~/.iflow/skills/`              |
| Junie                                 | `junie`                                  | `.junie/skills/`       | `~/.junie/skills/`              |
| Kilo Code                             | `kilo`                                   | `.kilocode/skills/`    | `~/.kilocode/skills/`           |
| Kiro CLI                              | `kiro-cli`                               | `.kiro/skills/`        | `~/.kiro/skills/`               |
| Kode                                  | `kode`                                   | `.kode/skills/`        | `~/.kode/skills/`               |
| MCPJam                                | `mcpjam`                                 | `.mcpjam/skills/`      | `~/.mcpjam/skills/`             |
| Mistral Vibe                          | `mistral-vibe`                           | `.vibe/skills/`        | `~/.vibe/skills/`               |
| Mux                                   | `mux`                                    | `.mux/skills/`         | `~/.mux/skills/`                |
| Neovate                               | `neovate`                                | `.neovate/skills/`     | `~/.neovate/skills/`            |
| OpenCode                              | `opencode`                               | `.agents/skills/`      | `~/.config/opencode/skills/`    |
| OpenHands                             | `openhands`                              | `.openhands/skills/`   | `~/.openhands/skills/`          |
| Pi                                    | `pi`                                     | `.pi/skills/`          | `~/.pi/agent/skills/`           |
| Pochi                                 | `pochi`                                  | `.pochi/skills/`       | `~/.pochi/skills/`              |
| Qoder                                 | `qoder`                                  | `.qoder/skills/`       | `~/.qoder/skills/`              |
| Qwen Code                             | `qwen-code`                              | `.qwen/skills/`        | `~/.qwen/skills/`               |
| Roo Code                              | `roo`                                    | `.roo/skills/`         | `~/.roo/skills/`                |
| Trae                                  | `trae`                                   | `.trae/skills/`        | `~/.trae/skills/`               |
| Trae CN                               | `trae-cn`                                | `.trae/skills/`        | `~/.trae-cn/skills/`            |
| Windsurf                              | `windsurf`                               | `.windsurf/skills/`    | `~/.codeium/windsurf/skills/`   |
| Zencoder                              | `zencoder`                               | `.zencoder/skills/`    | `~/.zencoder/skills/`           |

<!-- supported-agents:end -->

> [!NOTE]
> **Kiro CLI 用户：** 安装技能后，需手动将其添加到自定义 Agent 的 `resources` 中，
> 位于 `.kiro/agents/<agent>.json`：
>
> ```json
> {
>   "resources": ["skill://.kiro/skills/**/SKILL.md"]
> }
> ```

CLI 会自动检测已安装的编程 Agent。如果未检测到任何 Agent，将提示你选择要安装到哪些 Agent。

## 创建技能

技能是包含 `SKILL.md` 文件的目录，文件带有 YAML 前置数据：

```markdown
---
name: my-skill
description: 这个技能的用途及使用时机
---

# My Skill

Agent 激活此技能时应遵循的指令。

## 使用时机

描述应使用此技能的场景。

## 步骤

1. 首先，执行这个
2. 然后，执行那个
```

### 必填字段

- `name`：唯一标识符（小写，允许使用连字符）
- `description`：简要说明技能的功能

### 可选字段

- `metadata.internal`：设为 `true` 可将技能从常规发现中隐藏。内部技能仅在设置 `INSTALL_INTERNAL_SKILLS=1` 时可见和可安装。适用于开发中的技能或仅供内部工具使用的技能。

```markdown
---
name: my-internal-skill
description: 默认不显示的内部技能
metadata:
  internal: true
---
```

### 技能发现

CLI 在仓库中的以下位置搜索技能：

<!-- skill-discovery:start -->

- Root directory (if it contains `SKILL.md`)
- `skills/`
- `skills/.curated/`
- `skills/.experimental/`
- `skills/.system/`
- `.claude/skills/`
- `.agents/skills/`
- `./skills/`
- `.workbuddy/skills/`
- `.adal/skills/`
- `.augment/skills/`
- `.bob/skills/`
- `.codebuddy/skills/`
- `.commandcode/skills/`
- `.continue/skills/`
- `.cortex/skills/`
- `.crush/skills/`
- `.factory/skills/`
- `.goose/skills/`
- `.iflow/skills/`
- `.junie/skills/`
- `.kilocode/skills/`
- `.kiro/skills/`
- `.kode/skills/`
- `.mcpjam/skills/`
- `.vibe/skills/`
- `.mux/skills/`
- `.neovate/skills/`
- `.openhands/skills/`
- `.pi/skills/`
- `.pochi/skills/`
- `.qoder/skills/`
- `.qwen/skills/`
- `.roo/skills/`
- `.trae/skills/`
- `.windsurf/skills/`
- `.zencoder/skills/`
<!-- skill-discovery:end -->

### 插件清单发现

如果存在 `.claude-plugin/marketplace.json` 或 `.claude-plugin/plugin.json`，其中声明的技能也会被发现：

```json
// .claude-plugin/marketplace.json
{
  "metadata": { "pluginRoot": "./plugins" },
  "plugins": [
    {
      "name": "my-plugin",
      "source": "my-plugin",
      "skills": ["./skills/review", "./skills/test"]
    }
  ]
}
```

这使得与 [Claude Code 插件市场](https://code.claude.com/docs/en/plugin-marketplaces) 生态系统的兼容成为可能。

如果在标准位置未找到技能，将执行递归搜索。

## 开发版（内测）

开发版用于内部验证 `develop` 上尚未正式发布的改动，不会替换正式版：

```bash
npx --yes blueai-skills@dev <命令>
```

- 默认市场为内网测试环境 `https://blueai-skills-market.domob-inc.cn`，仍可用 `SKILLS_SITE` 覆盖。
- 除市场地址与提示 tag 外，开发版与正式版行为完全一致：凭证 `~/.blueai/secrets.json`、全局锁 `~/.agents/.skill-lock.json`（或 `$XDG_STATE_HOME/skills/.skill-lock.json`）、canonical 目录 `~/.agents/skills/`，并按既有规则写入真实 agent 目录，因此开发版安装的技能 Claude / Codex 可以直接使用。
- 因为共用本地状态：两个市场的 `skillId` 不互通（正式版 `check` 对开发版装的技能匹配不上）、同名技能互相覆盖、登录态共享（切换市场需重新 `login`，或临时用 `SKILLS_API_KEY`）。
- BlueFlare 观测组件默认使用 `$HOME/.loongsuite-pilot/`。CLI 会额外发现 `/opt/<agent>/.loongsuite-pilot` 等 Agent HOME；`obs install` / `obs uninstall` 会作用于真实机器，请在专用机器或虚拟机上验证。
- 网页端同样可用：测试市场工作台 `https://blueai-skills-market.domob-inc.cn`，可观测页面 `https://blueai-skills-market.domob-inc.cn/dashboard/observability`（与 CLI 的 `obs` 命令共用同一批接入记录）。
- 回到正式版：`npx --yes blueai-skills@latest <命令>`。

维护者发布开发版：

```bash
pnpm publish:dev             # 预检 + 生成 dev-v<版本> 标签并推送到 GitHub 镜像
pnpm publish:dev -- --dry-run
```

标签推送后由 `.github/workflows/publish.yml` 以 `npm publish --tag dev` 发布，`latest` 不受影响；开发版不会创建 GitHub Release。

## 兼容性

技能通常在各 Agent 之间兼容，因为它们遵循共享的 [Agent Skills 规范](https://agentskills.io)。但某些功能可能是特定 Agent 独有的：

| 功能            | OpenCode | OpenHands | Claude Code | Cline | CodeBuddy | Codex | Command Code | Kiro CLI | Cursor | Antigravity | Roo Code | Github Copilot | Amp | OpenClaw | Neovate | Pi  | Qoder | Zencoder |
| --------------- | -------- | --------- | ----------- | ----- | --------- | ----- | ------------ | -------- | ------ | ----------- | -------- | -------------- | --- | -------- | ------- | --- | ----- | -------- |
| 基础技能        | 是       | 是        | 是          | 是    | 是        | 是    | 是           | 是       | 是     | 是          | 是       | 是             | 是  | 是       | 是      | 是  | 是    | 是       |
| `allowed-tools` | 是       | 是        | 是          | 是    | 是        | 是    | 是           | 否       | 是     | 是          | 是       | 是             | 是  | 是       | 是      | 是  | 是    | 否       |
| `context: fork` | 否       | 否        | 是          | 否    | 否        | 否    | 否           | 否       | 否     | 否          | 否       | 否             | 否  | 否       | 否      | 否  | 否    | 否       |
| Hooks           | 否       | 否        | 是          | 是    | 否        | 否    | 否           | 否       | 否     | 否          | 否       | 否             | 否  | 否       | 否      | 否  | 否    | 否       |

## 故障排除

### "No skills found"（未找到技能）

确保仓库包含有效的 `SKILL.md` 文件，且前置数据中包含 `name` 和 `description`。

### 技能未在 Agent 中加载

- 验证技能是否安装到了正确的路径
- 查阅 Agent 的文档了解技能加载要求
- 确保 `SKILL.md` 的前置数据是有效的 YAML

### 权限错误

确保你对目标目录有写入权限。

## 环境变量

| 变量                      | 说明                                                          |
| ------------------------- | ------------------------------------------------------------- |
| `INSTALL_INTERNAL_SKILLS` | 设为 `1` 或 `true` 以显示和安装标记为 `internal: true` 的技能 |

```bash
# 安装内部技能
INSTALL_INTERNAL_SKILLS=1 npx blueai-skills add a2ui-components --list
```

## 遥测

此 CLI 已禁用遥测功能，不会收集或发送任何使用数据。

## 相关链接

- [Skills Market](https://blueai-skills-market.domob-inc.cn) — 内部技能市场
- [Agent Skills 规范](https://agentskills.io)

- [Amp 技能文档](https://ampcode.com/manual#agent-skills)
- [Antigravity 技能文档](https://antigravity.google/docs/skills)
- [Factory AI / Droid 技能文档](https://docs.factory.ai/cli/configuration/skills)
- [Claude Code 技能文档](https://code.claude.com/docs/en/skills)
- [OpenClaw 技能文档](https://docs.openclaw.ai/tools/skills)
- [Cline 技能文档](https://docs.cline.bot/features/skills)
- [CodeBuddy 技能文档](https://www.codebuddy.ai/docs/ide/Features/Skills)
- [Codex 技能文档](https://developers.openai.com/codex/skills)
- [Command Code 技能文档](https://commandcode.ai/docs/skills)
- [Crush 技能文档](https://github.com/charmbracelet/crush?tab=readme-ov-file#agent-skills)
- [Cursor 技能文档](https://cursor.com/docs/context/skills)
- [Gemini CLI 技能文档](https://geminicli.com/docs/cli/skills/)
- [GitHub Copilot Agent 技能](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills)
- [iFlow CLI 技能文档](https://platform.iflow.cn/en/cli/examples/skill)
- [Kimi Code CLI 技能文档](https://moonshotai.github.io/kimi-cli/en/customization/skills.html)
- [Kiro CLI 技能文档](https://kiro.dev/docs/cli/custom-agents/configuration-reference/#skill-resources)
- [Kode 技能文档](https://github.com/shareAI-lab/kode/blob/main/docs/skills.md)
- [OpenCode 技能文档](https://opencode.ai/docs/skills)
- [Qwen Code 技能文档](https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/)
- [OpenHands 技能文档](https://docs.openhands.ai/modules/usage/how-to/using-skills)
- [Pi 技能文档](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/skills.md)
- [Qoder 技能文档](https://docs.qoder.com/cli/Skills)
- [Replit 技能文档](https://docs.replit.com/replitai/skills)
- [Roo Code 技能文档](https://docs.roocode.com/features/skills)
- [Trae 技能文档](https://docs.trae.ai/ide/skills)
- [Vercel Agent Skills 仓库](https://github.com/vercel-labs/agent-skills)

## 许可证

MIT
