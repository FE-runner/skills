# Changelog

> 本 CHANGELOG 仅记录 BMC 内部 Fork（`-bmc` 标签）自身的改动，不包含上游 `blueai-skills` 原始项目的版本历史。

## [1.4.7-bmc2.5.0] - 2026-12-28

### 新功能

- **Skill 可观测改造状态查询与重试（`obs skills` / `obs status` / `obs retry`）**：新增 3 个 `obs` 子命令，直接复用 Skills Market 现有 API（支持 API Key 鉴权与 `--api-key` 临时覆盖）：
  - `obs skills [--search <kw>] [--status <status>] [--json]`：列出当前作者名下所有可观测 Skill 与各版本改造状态（与网页端「Skill 观测」同源）。
  - `obs status <name> [--version <ver>] [--detail] [--json]`：查询单个 Skill 指定版本的生效状态、最近尝试状态、`usingLastGood` 降级说明及失败原因 `note`；`--detail` 额外输出改造摘要、改写数量与精修条目。
  - `obs retry <name> [--version <ver>] [--wait] [--wait-timeout <秒>]`：触发改造重试，可选 `--wait` 轮询等待最终结果。
- **`publish --wait` 阻塞等待改造结果**：`publish` 默认保持异步返回（开启可观测时输出 `obs status <name>` 提示）；传入 `--wait`（可选 `--wait-timeout <秒>`，默认 180 秒）后按 3 秒间隔轮询 `obsPreview`，改造失败或超时退出码为 1；本地拦截 `--no-collect --wait` 参数冲突。

## [1.4.7-bmc2.4.1] - 2026-12-25

### 修复

- **Market 与团队 `add --list` 只列不装**：`handleMarketSkill` 与 `handleTeamInstall` 补齐 `--list` 早退，仅展示可用技能与版本（含显式 `@version`），不再下载文件、创建符号链接或写入锁文件。
- **全局 universal Agent 旧目录遮蔽告警**：Codex 等 universal Agent 全局安装到 `~/.agents/skills/<name>` 时（symlink 与 `--copy` 模式均生效），若原生 `globalSkillsDir`（如 `~/.codex/skills/<name>`）已存在独立的同名旧目录，安装摘要将明确告警提示备份或删除，避免旧版静默遮蔽新版；已指向 canonical 的软链不误报。

## [1.4.7-bmc2.4.0] - 2026-12-04

### 新功能

- **技能列表与搜索展示作者**：`list`（含 `--json`）新增 `author`/`authorId` 字段并打印 `Author:` 行，`find` 结果附带 `by <作者>`；作者姓名来自市场搜索与安装响应，市场安装时写入 lock 因而离线可读。GitHub 技能以仓库所有者兜底，旧版市场条目在重装前为空。

### 修复

- **安装结果分别报告采集同意与观测组件状态**：即使本机已安装 BlueFlare 观测组件而跳过重复安装，CLI 也会明确显示 `collectConsent=true/false` 是否已写入；安装锁写入失败时不再暗示采集同意已经生效。团队安装改为汇总一次，避免逐 Skill 重复输出组件状态。

## [1.4.7-bmc2.3.0] - 2026-11-25

### 新功能

- **BlueFlare 观测组件文案统一**：安装选择、已安装、安装不完整、暂不安装、未登录、非交互、安装链接失效和卸载场景统一使用“BlueFlare 观测组件”；主选择改为定稿版 `Yes（推荐）/ No（暂不安装，稍后可补）`。
- **默认接入名**：`obs` 与 `obs add` 省略 `agentName` 时默认使用本机 hostname，显式传入时仍可覆盖。

### 修复

- **BlueFlare Agent HOME 检测**：`obs` 会检查显式 Pilot 目录、Agent HOME 环境变量和 `/opt/<agent>/.loongsuite-pilot`，完整安装优先于残留配置；Hermes 等 CLI HOME 与组件安装 HOME 不同的环境不再误报未安装。
- **安装与卸载 HOME**：检测到实际 Pilot 目录后，安装、卸载和补装子进程使用该目录的父目录作为 HOME/USERPROFILE，避免操作错误目录。
- **本机标识与设备记录解耦**：`serviceNamePrefix` 不要求与 Market 返回的 `serviceName` 相同；不同时独立展示本机已安装状态，不再提示缺少对应设备记录。

## [1.4.7-bmc2.2.1] - 2026-11-20

### 变更

- **可观测提示改为用户视角**：安装带采集能力的 Skill 时，统一使用“本机运行数据采集”“登记本机”和“采集工具”等文案；补齐未登录、无法交互、安装链接失效和卸载场景的说明。安装成功只提示“采集工具安装完成”，不声称已经校验平台能够收到数据。

## [1.4.7-bmc2.2.0] - 2026-11-18

### 新功能

- **项目级采集同意管理**：`track list/on/off` 默认操作当前项目的 `skills-lock.json`，传 `-g`/`--global` 时继续操作全局 lock；切换 scope 只修改对应 `collectConsent`，不重装 Skill 或改变版本。

## [1.4.7-bmc2.1.0] - 2026-11-16

### 新功能

- **安装观测选择统一**：可观测 Skill 首次交互安装改为无预选必选，lock 已有 `true`/`false` 直接复用；裸 `-y`、非 TTY 和 CI 默认关闭且不中断。
- **公开发布采集校验**：`publish --public --no-collect` 在读取文件前本地报错，避免发出与公开强制采集冲突的请求。

### 修复

- **非交互安装阻塞**：单 Skill 与团队批量安装统一使用 TTY、`-y`、CI 判断，消除无 TTY 时停在确认框的问题。
- **占位选择被误接受**：观测选择增加显式 sentinel，回车不会把占位项当作开启。
- **不可观测 Skill 参数误写**：`add --observability` 对不可观测 Skill 改为 no-op，不写入虚假 consent。
- **update 内部参数失效**：嵌套 update 改用受支持的 `--no-logo`，移除已失效的采集重确认参数。

### 变更

- **文档与规范**：同步 README、OpenSpec 主规范和 `blueai-skills-cli` 配套 Skill 的安装、发布与排查口径。

## [1.4.7-bmc1.11.1] - 2026-11-10

### 修复

- **安装链路改为完全匿名**：公开、私有和团队 Skill 的构建检测与文件下载不再附带本地 API Key，避免登录身份与目标作者或团队不一致时被 Market 拒绝；`publish`、`withdraw`、`whoami` 等需要鉴权的命令不受影响。

## [1.4.7-bmc1.11.0] - 2026-11-09

### 新功能

- **可观测构建拉取与校验**：`check/update` 通过 Market 批量构建检测比较源版本 `version + releaseSeq`；安装只消费 active artifact，并在落盘前校验响应 `buildHash`。观测构建缺失、字段不完整或内容校验失败时 fail-closed，不推进 lock。
- **lock-only 采集同意**：`add --observability` 与 `track on/off` 只更新当前作用域 lock 的 `collectConsent`，不再切换安装文件或重新下载 Skill；重新安装和交互式更新会为已拒绝采集的 Skill 重新提供选择，非交互安装保持拒绝。
- **单 Skill 单次安装请求**：普通、私有和团队可观测 Skill 在一次安装流程内只请求一次目标版本产物，避免重复选择版本或在探测与安装之间发生构建变化。

### 修复

- **安装流程简化**：移除目录事务、备份、崩溃恢复、跨 Agent 回滚和跨进程锁；恢复直接写入，保留构建指纹预校验，并仅在全部目标成功后推进 lock。失败目标允许目录残缺但不记录为已安装。
- **团队发布部分成功**：Market 返回主 Skill 已写入、团队发布失败时，CLI 明确展示团队错误和已成功的版本号，以非零状态退出，并提示不要再次整包发布消耗新版本号。

## [1.4.7-bmc1.10.0] - 2026-11-05

### 新功能

- **项目级可观测版本安装**：项目级 `add` 现在会读取并写入 `skills-lock.json` 中的 `collectConsent`，支持首次采集询问、`--observability` 显式选择和非交互安装默认拒绝。团队批量安装、团队单 Skill 安装和 LoongSuite Pilot 本机检查同步覆盖项目级；全局与项目级采集状态彼此隔离，lock schema version 不变。

### 修复

- **项目级采集状态持久化**：重新安装项目级可观测 Skill 时会复用已有同意或拒绝状态；显式请求监测版但服务端改造失败时保留原采集决定，不再因覆盖 lock entry 丢失状态。

## [1.4.7-bmc1.9.0] - 2026-11-04

### 新功能

- **团队单 Skill 安装**：新增 `ts_<skillTeamId>/<skillName>` 安装源，通过团队 resolver 定位当前 approved release，并只安装该入口指向的单个 Skill。下载、采集探测和正式安装统一携带 `skillId`、`teamId`、版本与 `releaseId`，避免名称变化或 release 切换造成错装；解析失败时 fail-closed，不回退公开、私有、GitHub 或全团队安装。全局与项目 lock 保存团队单 Skill 上下文，`track on/off` 复用同一 release，`check/update` 走团队 resolver；CLI help 与 README 同时展示 `t_` 批量安装和 `ts_` 单 Skill 安装。

### 修复

- **团队单 Skill 的 track 失败提示**：当 `releaseId` 已失效时，`track on/off` 明确输出“团队版本不可用”，与 fail-closed 契约一致；普通 Market entry 的失败提示保持不变。

## [1.4.7-bmc1.8.1] - 2026-11-04

### 修复

- **团队 Skill 批量安装首个 Skill 失败**：团队安装会预解析 Skill ID、teamId 和版本，因此跳过 `handleMarketSkill` 的 spinner 启动；原逻辑仍无条件停止 spinner，触发 `s is not a function` 并中止全部 Skill。现在解析前后统一配对 spinner 生命周期，`t_<teamId>/<teamName>` 可继续逐个下载并安装，普通公开 Skill 与私有 Skill 安装行为不变。

## [1.4.7-bmc1.8.0] - 2026-11-04

### 新功能

- **开发版（内测）分发**：新增 `dev-v*` 标签触发的 CI 发布通道（`npm publish --tag dev`，不影响 `latest`，且不为开发版创建 GitHub Release）；开发版构建与正式版只有两处差异——默认市场为内网 `https://blueai-skills-market.domob-inc.cn`、npx 提示为 `@dev`；凭证、全局锁、技能目录与真实 agent 目录均与正式版共用，开发版安装的技能可被 Claude / Codex 直接使用（LoongSuite Pilot 保持 `~/.loongsuite-pilot`）。正式构建的默认值不变。
- **开发版隔离范围收窄**：移除上一版开发构建引入的状态根隔离与 `BLUEAI_SKILLS_HOME` / `BLUEAI_SKILLS_DEV` 两个临时开关；共用本地状态后，开发版与正式版的登录态、技能清单、全局锁统一，已知代价是两个市场的 `skillId` 不互通（正式版 `check` 对开发版装的技能匹配不上）与同名技能互相覆盖。
- **团队 Skill 集合安装**：新增 `t_<teamId>/<teamName>` 入口，按团队生效 release 的 Skill ID、teamId 和 `installVersion` 批量安装；待审新版不会阻塞团队已批准旧版，采集预检与实际安装使用同一版本，全局 lock 保存 teamId 以支持 `track on/off`。
- **二进制资产无损安装**：Market 安装响应中的 `binaryFiles` 会与文本文件合并处理，二进制内容按原始字节落盘；写入前统一校验标准 Base64，校验失败不会创建、清空或改写目标目录。
- **`publish` 上传元数据**：新增 `--display-name`、`--brief`、`--skill-type`、`--category`、`--changelog`、`--collect` / `--no-collect` 和 `--api-key`，并支持在一次 push 请求内完成 `--team` 分发。
- **`obs` 命令对齐 LoongSuite Pilot（替换 hermes/openclaw 双探针）**：
  - 删除 `--agent <hermes|openclaw>`：创建改为 `obs <agentName> [--note …]`（`add` 仍为 create 别名），create 请求体不再携带 `agentType`
  - 双平台命令消费：create/renewToken 响应字段改为 `installCommand: { unix, windows }`，`obs refresh` 打印两条命令，`obs install` 按宿主平台（`process.platform`）选择对应命令执行（unix 走 `/bin/sh -c`，Windows 走 `powershell.exe -ExecutionPolicy Bypass`）
  - 清单打印不再含 Agent 类型列（单一 loongsuite 方案）
- **`obs` 命令**：管理 Agent 可观测接入（与市场平台网页共用同一份接入记录）
  - `obs <agentName> [--note …]`（`add` 为 create 别名）：创建接入记录并打印 macOS/Linux 与 Windows 双平台安装命令
  - `obs list`：列出接入清单（每行含 agentId，供 refresh/install 引用）
  - `obs refresh <agentId>`：换发安装凭证并打印双平台命令（旧凭证立即失效；新凭证一次性、5 分钟有效）
  - `obs install <agentId>`：换发凭证并二次确认后在本机执行对应宿主平台的安装命令（探针装运行命令的机器）
- **本机 LoongSuite Pilot 安装检测**：`obs` 命令组内置分层检测（纯文件信号 + pid 进程探测，不执行任何插件命令）
  - `obs list`：给本机已装的接入打 `✓ 本机已安装` 标记（含服务未运行标注）；卸载残留（仅配置）不误标
  - `obs install`：执行前本机检查，已有完整安装时二次确认（区分重装覆盖与切换 serviceNamePrefix）；残留配置走普通确认
  - `obs add`：创建结果附带本机检测提示与 `obs install` 下一步指引
  - `obs uninstall [--purge]`：本机卸载 LoongSuite Pilot，未安装直接跳过；残留配置仍可清理；`--purge` 连同 `~/.loongsuite-pilot` 本地数据一起删除
- **安装带采集 skill 自动装监测插件**：全局安装带采集 Skill 且本机无插件时，已登录用户可一键「创建接入记录（主机名，备注自动创建）+ 自动安装 LoongSuite Pilot」；未登录提示先 `login`；非交互环境仅保留指引

### 修复

- **`track on` 误判采集失败降级响应**：Market 返回 `collect = { reason }` 时原逻辑仍会安装原版并写入 `collectConsent=true`；现统一要求 `collect.config` 与 `collect.meta.blueai_signature` 同时存在，失败降级时不安装、不写 lock，并输出失败原因
- **采集同意 spec 旧口径清理**：delta spec 已移除 `blueai-track.js`、插文字、按包类型判定采集状态等已废弃描述；归档后 CLI 行为统一以 `collectConsent` lock 三态与当前签名/`bsm-obs-run.cjs` 产物契约为准
- **采集同意 spec 产物文件名对齐 market 硬切**：跨仓契约 spec 中残留的旧文件名 `.blueai-skills-market/obs-manifest.yaml` / `.blueai-skills-market/obs-run` 更正为 `.blueai-skills-market/bsm-obs-manifest.yaml` / `.blueai-skills-market/bsm-obs-run.cjs`；CLI 行为不变，仍只按响应 `files` 目录结构落盘、不解析文件名
- **采集同意询问从未触发**：Market 端仅 `report=true` 携带 `collect`，原版（`report=false`）先行拉取后判 collect 恒为 false——首次未定夺时改为先 `report=true` 探测再询问，同意后复用探测产物省一次拉取
- **`report` 参数类型错误**：`fetchById` 发字符串 `'true'`，Market 契约为布尔（路由 `body.report === true` 判定）——改发 `true`，修复单装探测、同意询问、团队批量探测全链路拿不到 collect 的问题
- **开发版 dry-run 误发布**：`pnpm publish:dev -- --dry-run` 传入的分隔符此前会被当作普通参数，导致预检实际创建并推送 `dev-v*` 标签；现在脚本会剥离首个 `--`，未知或多余参数直接失败，不再落入发布路径。

## [1.4.7-bmc1.6.5] - 2026-10-08

### 新功能

- 新增 WorkBuddy agent 支持
  - 项目级安装到 `<工作区>/.workbuddy/skills/`，全局安装到 `~/.workbuddy/skills/`（支持 `WORKBUDDY_CONFIG_DIR` 覆盖配置目录）
  - `.workbuddy/skills` 纳入技能发现路径
  - 安装状态探测依据 WorkBuddy 配置目录是否存在

### 改进

- agent 列表展示顺序调整：`claude-code`、`codex`、`openclaw`、`hermes`、`workbuddy` 置顶，其余按字母序；README 头部 agent-list 改为跟随该顺序自动生成

### 修复

- 修复 `src/git.ts` 中 `simpleGit` 的 `env` 误用（`env` 是实例方法而非构造选项），`pnpm type-check` 恢复通过

## [1.4.7-bmc1.6.2] - 2026-08-11

### 修复

- 撤销 1.4.7-bmc1.5.4 中 OpenClaw 项目级安装目录改动，改回 `skills`
- 撤销 1.4.7-bmc1.5.4 中 Hermes keyword 修复改动

## [1.4.7-bmc1.6.1] - 2026-08-06

### 改进

- `publish --team` 改为随 push 请求一次性发出（服务端 `/api/skill/push` 支持 `teamIds`），不再链式调用 `publishToTeam`

## [1.4.7-bmc1.6.0] - 2026-08-04

### 新功能

- **`login` 命令**：保存 Skills Market API Key 到本地（`~/.blueai/secrets.json`，权限 600），供 `publish`/`withdraw` 命令鉴权使用
- **`whoami` 命令**：查询当前 API Key 对应的用户身份（名称/邮箱/角色/超级管理员标识）
- **`publish` 命令**：将本地目录推送为 Skill
  - 默认推送为私有 Skill，二次推送自动更新（版本号 patch +1，或用 `--version` 显式指定）
  - `--public`：推送为公开 Skill，提交后进入 PENDING 走审核流程；已发布过的公开 Skill 再次推送走 draft 更新
  - `--team <id1>,<id2>`：推送成功后链式提交团队审核，可叠加 `--public`
  - 目录遍历默认跳过符号链接、二进制文件、`.env`（防止误传密钥，`.env.example` 例外）及 VCS/编辑器噪音目录
- **`withdraw` 命令**：撤回处于 PENDING 审核状态的公开 Skill，恢复为私有

### 修复

- 目录遍历跳过规则改为白名单策略，避免误传敏感文件
- `release.sh` 发布前同步双 remote，避免推送被拒

## [1.4.7-bmc1.5.4] - 2026-07-28

### 修复

- OpenClaw 项目级安装目录改为 `.agents/skills`，避免与自带 bundled skill 目录冲突
- 合并上游分支时补回丢失的 Hermes agent keyword

## [1.4.7-bmc1.5.2] - 2026-06-25

### 新功能

- 新增 Hermes agent 支持

## [1.4.7-bmc1.5.1] - 2026-06-15

### 改进

- `release.sh` 支持 retrigger 模式（不改版本号重推 tag 触发 CI），修复脚本执行权限

## [1.4.7-bmc1.5.0] - 2026-06-15

### 新功能

- 支持 `t_<teamId>/<teamName>` 格式批量安装团队全部 Skill

## [1.4.7-bmc1.4.1] - 2026-06-11

### 改进

- COS provider 的 `index.json` 格式增加校验并输出诊断信息

## [1.4.7-bmc1.4.0] - 2026-06-11

### 新功能

- COS provider 改用 `index.json` 模式，支持批量安装

## [1.4.7-bmc1.3.8] - 2026-06-10

### 修复

- 修复 publish workflow 中 `PREV_TAG` 拼接错误

## [1.4.7-bmc1.3.6] - 2026-06-10

### 新功能

- `find` 搜索结果展示 description 摘要

## [1.4.7-bmc1.3.5] - 2026-05-15

### 新功能

- `find` 结果展示 displayName

### 改进

- CLI 调用路径统一更新为 RPC 风格

## [1.4.7-bmc1.3.0] - 2026-04-28

（含 bmc1.2.2/1.3.1/1.3.2/1.3.4 的重发/回归，内容合并列出）

### 新功能

- `find` 支持 `--uid` 参数搜索私有和团队 Skill

### 修复

- 修复交互搜索竞态条件，过期响应直接丢弃

## [1.4.7-bmc1.2.1] - 2026-04-02

完成一轮与上游的选择性合并（cli.ts / source-parser.ts 等高冲突文件手动合并，保留 BMC 品牌/Market 集成逻辑，吸收上游 `--json`、`update-source`、SSH URL 支持等改动）。

### 新功能

- MarketProvider 支持 Team Skill 安装

### 修复

- `-y` 项目安装时复用已有 agent 目录，避免创建多余目录
- 修复 source-parser 中 `github:` 前缀和 `#branch` 与 Market 解析冲突

## [1.4.3-bmc1.1.12] - 2026-03-31

### 新功能

- 锁文件新增 `authorId` 字段以支持私有技能验证
- 新增技能名称空格校验

## [1.4.3-bmc1.1.7] 至 [1.4.3-bmc1.1.11] - 2026-03-13 ~ 2026-03-17

### 新功能

- 实现 Market 优先级解析策略，支持 GitHub 回退

### 改进

- 包名/命令名从 `bmc-skills` 统一迁移为 `blueai-skills`
- Skills Market 域名切换为生产环境地址

## [1.4.3-bmc1.1.3] 至 [1.4.3-bmc1.1.5] - 2026-03-11 ~ 2026-03-13

### 改进

- Skills Market API 地址切换为生产环境域名
- 统一私有技能作者标识格式

## [1.4.3-bmc1.1.2] - 2026-03-11

### 改进

- 简化 provider 注册机制

### 移除

- 移除基于 token 的私有技能安装方式（改为走 Skills Market 身份体系）

## [1.4.3-bmc1.1.1] - 2026-03-09

### 新功能

- 私有技能安装时支持传递作者参数

### 修复

- 统一处理 API 响应信封格式

### 改进

- 优化技能搜索结果的显示格式

## [1.4.3-bmc1.1.0] - 2026-03-09

### 新功能

- 新增 COS 和 Skills Market 技能源支持

## [1.4.3-bmc1.0.1] 至 [1.4.3-bmc1.0.2] - 2026-03-03

### 新功能

- 添加版本发布脚本 `release.sh`

### 改进

- 简化 CI 发布工作流程

## [1.4.3-bmc1.0.0] - 2026-03-03

基于上游 `blueai-skills` v1.2.0 建立 BMC 内部 Fork。

### 新功能

- 配置常量集中化管理（branding）

### 修复

- `package.json` 添加 `repository` 字段，修复 npm provenance 验证
- CI 发布流程添加 `--tag latest`，修复 prerelease 发布问题
