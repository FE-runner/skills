import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'child_process';
import * as p from '@clack/prompts';
import { marketProvider } from './providers/market.ts';
import type { ObservabilityInstallCommand } from './providers/market.ts';
import { getApiKey } from './auth.ts';
import { reportApiFailure } from './api-error.ts';
import { BIN_NAME, OBSERVABILITY_COMPONENT_NAME } from './branding.ts';
import {
  formatObsStatusLabel,
  parseWaitTimeoutSeconds,
  printObsSkillList,
  printObsStatus,
  reportWaitOutcome,
  waitForObsTransform,
} from './obs-transform.ts';

/**
 * 子命令/别名关键字。`obs list` / `obs refresh` / `obs install` / `obs uninstall` /
 * `obs skills` / `obs status` / `obs retry` 已有子命令语义，
 * `obs add <name>` 与 `obs <name>` 等价（add 为 create 语义的别名），
 * 因此这些关键字不能再被当作接入名（agentName）。
 * 接入为单一 loongsuite 方案：创建不再需要 `--agent`。
 */
const RESERVED_OBS_KEYWORDS = new Set([
  'add',
  'list',
  'refresh',
  'install',
  'uninstall',
  'skills',
  'status',
  'retry',
]);

export type ObsSubcommand =
  | 'create'
  | 'list'
  | 'refresh'
  | 'install'
  | 'uninstall'
  | 'skills'
  | 'status'
  | 'retry';

export interface ObsOptions {
  subcommand?: ObsSubcommand;
  /** create：接入名（agentName） */
  agentName?: string;
  /** create：可选备注 */
  note?: string;
  /** refresh/install：agentId 原始字符串 */
  agentId?: string;
  /** uninstall：连同本地数据（~/.loongsuite-pilot）一起删除 */
  purge?: boolean;
  /** status/retry：目标 Skill 名称 */
  skillName?: string;
  /** status/retry：显式指定的版本号 */
  version?: string;
  /** status：拉取完整预览（summary/rewrites/items） */
  detail?: boolean;
  /** skills：按名称/展示名搜索 */
  search?: string;
  /** skills：按改造状态筛选 */
  statusFilter?: string;
  /** skills/status：以 JSON 输出 */
  json?: boolean;
  /** retry：触发后轮询等待改造结果 */
  wait?: boolean;
  /** retry：轮询超时秒数（正整数，默认 180） */
  waitTimeout?: number;
  /** `--api-key`：单次调用临时覆盖凭证，不落盘 */
  apiKey?: string;
  help: boolean;
  /** 本地参数校验/保留字冲突错误消息（非空时命令应立即失败，不发起请求） */
  error?: string;
}

/** 官方 LoongSuite Pilot 安装脚本 OSS 直链（与 Market 端 OBSERVABILITY_INSTALL_TEMPLATE 同源，改动需两边同步） */
const PILOT_INSTALLER_SH_URL =
  'https://aliyun-observability-release-cn-shanghai.oss-cn-shanghai.aliyuncs.com/loongsuite-pilot/installer.sh';
const PILOT_INSTALLER_PS1_URL =
  'https://aliyun-observability-release-cn-shanghai.oss-cn-shanghai.aliyuncs.com/loongsuite-pilot/installer.ps1';

/**
 * 解析 `skills obs …` 子命令参数。
 *
 * - `obs [agentName] [--note …]`（省略名称时取 hostname；`add` 是 create 别名）→ create
 * - `obs list`　→ list（仅接受该关键字，带 `--agent`/`--note` 时视为把 list 当接入名，报保留字冲突）
 * - `obs refresh <agentId>` → refresh（agentId 必填，UUID（与 serviceName 同源），`--agent`/`--note` 不适用）
 * - 位置参数缺失、位置参数命中保留字、未知选项时返回 `error`（本地拒绝）
 */
export function parseObsOptions(args: string[]): ObsOptions {
  const positionals: string[] = [];
  let note: string | undefined;
  let purge = false;
  let version: string | undefined;
  let detail = false;
  let search: string | undefined;
  let statusFilter: string | undefined;
  let json = false;
  let wait = false;
  let waitTimeout: number | undefined;
  let apiKey: string | undefined;
  let help = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--note') {
      note = args[++i];
    } else if (arg === '--purge') {
      purge = true;
    } else if (
      arg === '--version' ||
      arg === '--search' ||
      arg === '--status' ||
      arg === '--api-key'
    ) {
      const value = args[++i];
      if (!value || value.startsWith('-')) {
        return { help, error: `${arg} 需要一个非空的值` };
      }
      if (arg === '--version') version = value;
      else if (arg === '--search') search = value;
      else if (arg === '--status') statusFilter = value;
      else apiKey = value;
    } else if (arg === '--wait-timeout') {
      const parsed = parseWaitTimeoutSeconds(args[++i]);
      if (parsed.error) return { help, error: parsed.error };
      waitTimeout = parsed.value;
    } else if (arg === '--detail') {
      detail = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--wait') {
      wait = true;
    } else if (arg && arg.startsWith('-')) {
      return { help, error: `不支持的选项: ${arg}` };
    } else if (arg) {
      positionals.push(arg);
    }
  }

  if (help) return { help: true };

  const first = positionals[0];
  if (!first) {
    if (version || detail || search || statusFilter || json || wait || waitTimeout !== undefined) {
      return { help, error: '当前选项不适用于创建接入记录，请参考 `obs --help`' };
    }
    return { help, subcommand: 'create', agentName: hostname(), note, apiKey };
  }

  if (first === 'skills') {
    if (positionals.length > 1) {
      return {
        help,
        error:
          'skills 不接受位置参数。用法: obs skills [--search <kw>] [--status <status>] [--json]',
      };
    }
    if (note || purge || version || detail || wait || waitTimeout !== undefined) {
      return { help, error: 'obs skills 仅支持 --search、--status、--json、--api-key 选项' };
    }
    return { help, subcommand: 'skills', search, statusFilter, json, apiKey };
  }

  if (first === 'status') {
    if (positionals.length < 2) {
      return {
        help,
        error: '缺少 Skill 名称。用法: obs status <name> [--version <ver>] [--detail] [--json]',
      };
    }
    if (positionals.length > 2) {
      return { help, error: 'status 只接受一个 Skill 名称位置参数' };
    }
    if (note || purge || search || statusFilter || wait || waitTimeout !== undefined) {
      return { help, error: 'obs status 仅支持 --version、--detail、--json、--api-key 选项' };
    }
    return {
      help,
      subcommand: 'status',
      skillName: positionals[1],
      version,
      detail,
      json,
      apiKey,
    };
  }

  if (first === 'retry') {
    if (positionals.length < 2) {
      return {
        help,
        error:
          '缺少 Skill 名称。用法: obs retry <name> [--version <ver>] [--wait] [--wait-timeout <seconds>]',
      };
    }
    if (positionals.length > 2) {
      return { help, error: 'retry 只接受一个 Skill 名称位置参数' };
    }
    if (note || purge || search || statusFilter || detail || json) {
      return { help, error: 'obs retry 仅支持 --version、--wait、--wait-timeout、--api-key 选项' };
    }
    return {
      help,
      subcommand: 'retry',
      skillName: positionals[1],
      version,
      wait,
      waitTimeout,
      apiKey,
    };
  }

  if (version || detail || search || statusFilter || json || wait || waitTimeout !== undefined) {
    return { help, error: `当前选项不适用于 obs ${first}，请参考 \`obs --help\`` };
  }

  if (first === 'list') {
    if (positionals.length > 1 || note) {
      return {
        help,
        error: `"list" 是子命令关键字，不能作为接入名。直接运行 \`${BIN_NAME} obs list\` 查看清单`,
      };
    }
    return { help, subcommand: 'list', apiKey };
  }

  if (first === 'uninstall') {
    if (positionals.length > 1) {
      return { help, error: 'uninstall 不接受位置参数。用法: obs uninstall [--purge]' };
    }
    return { help, subcommand: 'uninstall', purge };
  }

  if (first === 'refresh' || first === 'install') {
    const subcommand = first;
    if (positionals.length < 2) {
      return { help, error: `缺少 agentId。用法: obs ${subcommand} <agentId>` };
    }
    if (positionals.length > 2 || note) {
      return { help, error: `${subcommand} 只接受一个 agentId 位置参数` };
    }
    const agentId = positionals[1];
    if (!agentId || !/^[0-9a-fA-F-]{36}$/.test(agentId)) {
      return {
        help,
        error: `agentId 必须是 UUID（36 位，与 serviceName 同源），收到 "${agentId}"`,
      };
    }
    return { help, subcommand, agentId, apiKey };
  }

  if (first === 'add') {
    const agentName = positionals[1] ?? hostname();
    if (RESERVED_OBS_KEYWORDS.has(agentName)) {
      return { help, error: `"${agentName}" 是子命令关键字，不能作为接入名（agentName）。` };
    }
    if (positionals.length > 2) {
      return { help, error: '多余的位置参数。用法: obs add [agentName] [--note ……]' };
    }
    return { help, subcommand: 'create', agentName, note, apiKey };
  }

  // create 语义（第一位置参数即 agentName）
  const agentName = first;
  if (RESERVED_OBS_KEYWORDS.has(agentName)) {
    return { help, error: `"${agentName}" 是子命令关键字，不能作为接入名（agentName）。` };
  }
  if (positionals.length > 1) {
    return { help, error: '多余的位置参数。用法: obs [agentName] [--note ……]' };
  }

  return { help, subcommand: 'create', agentName, note, apiKey };
}

/**
 * 展示 `skills obs --help` 用法。供 `obs --help`/`-h` 与 `skills --help` 复用文案约定。
 */
export function showObsHelp(): void {
  console.log(`
Usage: ${BIN_NAME} obs <command> [options]

Manage AI Coding Agent observability records (shared with the Market web dashboard and ${OBSERVABILITY_COMPONENT_NAME}).

Commands:
  obs [agentName] [--note <note>]
                           Create an observability record and print its install commands
                           (agentName defaults to the machine hostname)
                           (plus a local ${OBSERVABILITY_COMPONENT_NAME} check)
  obs add [agentName] [--note <note>]
                           Same as above (add is an alias)
  obs list                 List your observability records (marks ones installed on this machine)
  obs refresh <agentId>    Generate a new install token (old ones are invalidated immediately)
  obs install <agentId>    Generate a new install token AND run it on this machine
                           (double-confirms when a local install already exists)
  obs uninstall [--purge]  Uninstall ${OBSERVABILITY_COMPONENT_NAME} on this machine
                           (--purge also deletes local data in ~/.loongsuite-pilot)
  obs skills [options]     List your Skills and their observability transform status
                           (--search <kw>, --status <status>, --json)
  obs status <name>        Check observability transform status for one Skill
                           (--version <ver>, --detail, --json)
  obs retry <name>         Retry observability transform for one Skill
                           (--version <ver>, --wait, --wait-timeout <seconds>)

Options:
  --note <note>            Optional note for the record
  --api-key <key>          Use an API key for this request only
  --help, -h               Show this help message
`);
}

/**
 * 本机 LoongSuite Pilot 安装状态（分层信号，均不执行任何插件命令）。
 *
 * - `serviceName`：config.json 的 serviceNamePrefix（BSM-<agentId>），缺失/损坏为 null
 * - `hasBinary`：程序文件痕迹（current 版本文件 / bin / versions 目录），用于排除
 *   「官方 uninstall 保留本地数据后只剩配置」的残留误报
 * - `isRunning`：pid 文件 + `process.kill(pid, 0)` 探测进程存活；null = 无 pid 文件，无法判断
 */
export interface LocalPilotStatus {
  serviceName: string | null;
  hasBinary: boolean;
  isRunning: boolean | null;
}

export interface LocalPilotResolution {
  pilotDir: string;
  status: LocalPilotStatus;
}

const PILOT_DIR_NAME = '.loongsuite-pilot';

function listDirectoryNames(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/**
 * 解析本机可能使用的 Pilot 目录。CLI 进程的 HOME 不一定是 Agent 运行环境的 HOME
 * （例如 BlueFlare 容器内 Hermes 使用 `/opt/hermes`），因此除当前 HOME 外还检查：
 *
 * - `BLUEAI_OBS_PILOT_DIR`：显式指定完整 Pilot 目录；
 * - `LOONGSUITE_PILOT_DATA_DIR`：官方 Pilot 运行环境提供的实际数据目录；
 * - `BLUEAI_AGENT_HOME`、`HERMES_HOME`、`OPENCLAW_HOME`：Agent 进程的 HOME；
 * - `/opt/<agent>/.loongsuite-pilot`：BlueFlare Agent 容器的常见布局。
 */
export function getLocalPilotDirCandidates(options?: {
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  listDirectory?: (dir: string) => string[];
  pathExists?: (path: string) => boolean;
}): string[] {
  const homeDir = options?.homeDir ?? homedir();
  const env = options?.env ?? process.env;
  const listDir = options?.listDirectory ?? listDirectoryNames;
  const pathExists = options?.pathExists ?? existsSync;
  const candidates: string[] = [];

  const add = (path: string | undefined): void => {
    const trimmed = path?.trim();
    if (trimmed) candidates.push(resolve(trimmed));
  };

  add(env.BLUEAI_OBS_PILOT_DIR);
  add(env.LOONGSUITE_PILOT_DATA_DIR);
  add(join(homeDir, PILOT_DIR_NAME));

  for (const agentHome of [env.BLUEAI_AGENT_HOME, env.HERMES_HOME, env.OPENCLAW_HOME]) {
    const trimmed = agentHome?.trim();
    if (trimmed) add(join(trimmed, PILOT_DIR_NAME));
  }

  for (const agentDir of listDir('/opt').sort()) {
    const pilotDir = join('/opt', agentDir, PILOT_DIR_NAME);
    if (pathExists(pilotDir)) add(pilotDir);
  }

  return [...new Set(candidates)];
}

/** 二进制痕迹判定：任一程序文件/目录存在即认为二进制还在 */
function hasPilotBinary(pilotDir: string): boolean {
  return (
    existsSync(join(pilotDir, 'current')) ||
    existsSync(join(pilotDir, 'bin')) ||
    existsSync(join(pilotDir, 'versions')) ||
    existsSync(join(pilotDir, 'runtime'))
  );
}

/** pid 文件 + kill(pid, 0) 探测服务进程；无 pid 文件返回 null（无法判断） */
function probePilotRunning(pilotDir: string): boolean | null {
  const pidPath = join(pilotDir, 'loongsuite-pilot.pid');
  if (!existsSync(pidPath)) return null;
  try {
    const raw = readFileSync(pidPath, 'utf-8').trim();
    const pid = Number.parseInt(raw, 10);
    if (!Number.isInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0); // 信号 0 不发数据，仅探测进程存在
    return true;
  } catch (err) {
    // EPERM = 进程存在但无权限发信号，同样视为在运行
    if ((err as NodeJS.ErrnoException).code === 'EPERM') return true;
    return false;
  }
}

/** 读取指定 Pilot 目录的状态。目录缺失时返回全空状态（静默降级，不报错）。 */
function readPilotStatusAt(pilotDir: string): LocalPilotStatus {
  const configPath = join(pilotDir, 'config.json');
  let serviceName: string | null = null;
  if (existsSync(configPath)) {
    try {
      const raw = JSON.parse(readFileSync(configPath, 'utf-8')) as {
        serviceNamePrefix?: unknown;
      };
      const prefix = raw.serviceNamePrefix;
      if (typeof prefix === 'string' && prefix.length > 0) serviceName = prefix;
    } catch {
      // config 损坏：保留 serviceName=null，由程序文件痕迹兜底判断
    }
  }
  return {
    serviceName,
    hasBinary: hasPilotBinary(pilotDir),
    isRunning: probePilotRunning(pilotDir),
  };
}

/**
 * 在多个候选目录中选择最可信的本机安装状态：
 * 完整安装优先于残留配置，残留配置优先于未安装。
 */
export function resolveLocalPilotStatus(
  candidates: string[] = getLocalPilotDirCandidates()
): LocalPilotResolution {
  const inspected = candidates.map((pilotDir) => ({
    pilotDir,
    status: readPilotStatusAt(pilotDir),
  }));
  const complete = inspected.find(({ status }) => status.serviceName != null && status.hasBinary);
  const hasTrace = inspected.find(({ status }) => status.serviceName != null || status.hasBinary);
  const fallback = inspected[0] ?? {
    pilotDir: join(homedir(), PILOT_DIR_NAME),
    status: { serviceName: null, hasBinary: false, isRunning: null },
  };

  return complete ?? hasTrace ?? fallback;
}

/**
 * 读取本机 LoongSuite Pilot 安装状态。未指定目录时自动检查当前 HOME 与 Agent HOME。
 */
export function readLocalPilotStatus(pilotDir?: string): LocalPilotStatus {
  if (pilotDir !== undefined) return readPilotStatusAt(pilotDir);
  return resolveLocalPilotStatus().status;
}

/**
 * 读取本机 LoongSuite Pilot 配置（`<pilotDir>/config.json`）中的 `serviceNamePrefix`。
 * 该字段是本机安装标识，不要求与 Market 接入记录的 serviceName 相同；仅当恰好相同时用于标记对应记录。
 * 未安装、文件损坏或字段缺失时返回 null（静默降级，不报错）。
 */
export function readLocalPilotServiceName(pilotDir?: string): string | null {
  return readLocalPilotStatus(pilotDir).serviceName;
}

/**
 * 打印接入清单。每条记录必须打印 `agentId`（`obs refresh <agentId>` 所需 id 由此获取）。
 * 接入为单一 loongsuite 方案：不印 Agent 类型列。
 * `localStatus` 非空时独立表示本机安装状态；仅当 serviceName 恰好一致时给记录打「本机已安装」标记；
 * 仅配置残留（程序文件缺失）时改为在尾部提示残留，不误标已安装。
 */
function printObservabilityList(
  records: Array<{
    id: string;
    agentName: string;
    note?: string | null;
    serviceName: string;
    createdAt: string;
  }>,
  localStatus?: LocalPilotStatus
): void {
  if (records.length === 0) {
    console.log('暂无设备安装记录。运行 `' + BIN_NAME + ' obs` 登记本机。');
    return;
  }
  const markable = localStatus?.serviceName != null && localStatus.hasBinary;
  const runningSuffix =
    localStatus?.isRunning === false ? `(${OBSERVABILITY_COMPONENT_NAME}未运行)` : '';
  console.log(`共 ${records.length} 台设备:`);
  for (const record of records) {
    const noteSuffix = record.note ? ` (备注: ${record.note})` : '';
    const localMark =
      markable && record.serviceName === localStatus?.serviceName
        ? `  ✓ 本机已安装${runningSuffix}`
        : '';
    console.log(
      `#${record.id}  ${record.agentName}  ${record.serviceName}  ${record.createdAt}${noteSuffix}${localMark}`
    );
  }
  if (markable && !records.some((r) => r.serviceName === localStatus?.serviceName)) {
    console.log(`本机已安装 ${OBSERVABILITY_COMPONENT_NAME} (${localStatus?.serviceName})`);
  } else if (localStatus?.serviceName != null && !localStatus.hasBinary) {
    console.log(`注意: ${OBSERVABILITY_COMPONENT_NAME}安装不完整，建议重新安装`);
  } else if (localStatus?.serviceName == null && !localStatus?.hasBinary) {
    console.log(`本机未安装 ${OBSERVABILITY_COMPONENT_NAME}`);
  }
  console.log(`重新生成安装链接: ${BIN_NAME} obs refresh <agentId>`);
}

/** 检测宿主平台：Windows 走 PowerShell，其余统一 unix bash */
export function detectHostPlatform(): 'unix' | 'windows' {
  return process.platform === 'win32' ? 'windows' : 'unix';
}

/** 取对应宿主平台的包壳命令（unix 用 curl|bash；windows 用 Invoke-WebRequest + powershell） */
export function pickPlatformCommand(cmd: ObservabilityInstallCommand): string {
  return detectHostPlatform() === 'windows' ? cmd.windows : cmd.unix;
}

/**
 * 在本机执行平台生成的包壳安装命令。unix 走 `/bin/sh -c`（curl … | bash 形态），
 * windows 走 `powershell.exe -ExecutionPolicy Bypass -Command`（Invoke-WebRequest …）。
 * 安装凭证为一次性、5 分钟有效：命令执行一次后即作废，不可重复使用。
 */
export function runInstallCommand(command: string, homeDir?: string): Promise<void> {
  const isWindows = detectHostPlatform() === 'windows';
  const options =
    homeDir === undefined
      ? { stdio: 'inherit' as const }
      : {
          stdio: 'inherit' as const,
          env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir },
        };
  return new Promise((resolve, reject) => {
    const child = isWindows
      ? spawn('powershell.exe', ['-ExecutionPolicy', 'Bypass', '-Command', command], options)
      : spawn('/bin/sh', ['-c', command], options);
    child.once('error', (err) => reject(err));
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`安装命令执行失败 (exit ${code ?? signal})`));
    });
  });
}

/**
 * 构造官方卸载命令（双平台）。卸载不需要安装凭证，直接用 OSS 上的官方安装脚本
 * 执行 `uninstall` 子命令；`--purge` 连同 ~/.loongsuite-pilot 本地数据一起删除。
 */
export function buildUninstallCommand(purge: boolean): ObservabilityInstallCommand {
  const subcommand = purge ? 'uninstall --purge' : 'uninstall';
  return {
    unix: `curl -fsSL ${PILOT_INSTALLER_SH_URL} -o /tmp/loongsuite-pilot-installer.sh && bash /tmp/loongsuite-pilot-installer.sh ${subcommand}`,
    windows: `Invoke-WebRequest -Uri '${PILOT_INSTALLER_PS1_URL}' -OutFile "$env:TEMP\\loongsuite-pilot-installer.ps1" -UseBasicParsing; & "$env:TEMP\\loongsuite-pilot-installer.ps1" ${purge ? 'uninstall -Purge' : 'uninstall'}`,
  };
}

/**
 * 创建接入记录并在本机自动安装 LoongSuite Pilot（供带采集 skill 安装流程复用）。
 * 接入名取本机主机名（同名不唯一，多台机器各自创建即可），备注标注自动创建来源。
 * @returns ok=true 表示插件安装命令执行成功；失败时已输出原因与补救提示。
 */
export async function createRecordAndInstallPilot(apiKey: string): Promise<boolean> {
  const result = await marketProvider.createObservability(
    { agentName: hostname(), note: `${BIN_NAME} 自动创建` },
    apiKey
  );
  if (!result.ok) {
    reportApiFailure(result);
    return false;
  }
  const command = pickPlatformCommand(result.data.installCommand);
  const local = resolveLocalPilotStatus();
  const resolvedHome = dirname(local.pilotDir);
  const homeOverride = resolvedHome === homedir() ? undefined : resolvedHome;
  console.log(`正在安装 ${OBSERVABILITY_COMPONENT_NAME}…（安装输出见下方）`);
  try {
    await runInstallCommand(command, homeOverride);
    console.log(`✓ ${OBSERVABILITY_COMPONENT_NAME}安装完成。`);
    return true;
  } catch (err) {
    console.error(
      `${OBSERVABILITY_COMPONENT_NAME}安装失败: ${err instanceof Error ? err.message : String(err)}`
    );
    console.error(
      `安装链接只能使用一次且 5 分钟内有效；如已失效，可运行 \`${BIN_NAME} obs refresh ${result.data.id}\` 重新生成后重试`
    );
    process.exitCode = 1;
    return false;
  }
}

/**
 * `skills obs …` 命令：创建接入记录 / 列出接入清单 / 按 agentId 换发安装 token / 本机执行安装 / 本机卸载。
 * 复用既有 API Key 鉴权（`auth.ts`）与统一失败处理（`api-error.ts`）。
 */
export async function runObs(args: string[]): Promise<void> {
  const opts = parseObsOptions(args);

  if (opts.help) {
    showObsHelp();
    return;
  }
  if (opts.error) {
    console.error(`错误: ${opts.error}`);
    console.error(`参考: ${BIN_NAME} obs --help`);
    process.exitCode = 1;
    return;
  }

  const apiKey = getApiKey({ flagKey: opts.apiKey });
  if (!apiKey) {
    const isTransformCmd =
      opts.subcommand === 'skills' || opts.subcommand === 'status' || opts.subcommand === 'retry';
    console.error(
      isTransformCmd
        ? `请先运行 \`${BIN_NAME} login <api-key>\` 或设置 SKILLS_API_KEY 环境变量，再查询或重试 Skill 可观测改造。`
        : `请先运行 \`${BIN_NAME} login <api-key>\` 或设置 SKILLS_API_KEY 环境变量，再安装 ${OBSERVABILITY_COMPONENT_NAME}。`
    );
    process.exitCode = 1;
    return;
  }

  if (opts.subcommand === 'skills') {
    const result = await marketProvider.listObsSkills(
      { page: 1, pageSize: 100, search: opts.search, status: opts.statusFilter },
      apiKey
    );
    if (!result.ok) {
      reportApiFailure(result);
      return;
    }
    if (opts.json) {
      console.log(JSON.stringify(result.data, null, 2));
      return;
    }
    printObsSkillList(result.data);
    return;
  }

  if (opts.subcommand === 'status') {
    const resolved = await marketProvider.resolveMine(opts.skillName!, apiKey);
    if (!resolved.ok) {
      reportApiFailure(resolved);
      return;
    }
    const targetVersion = opts.version ?? resolved.data.currentVersion ?? undefined;
    const previewResult = await marketProvider.getObsPreview(
      { skillId: resolved.data.id, version: targetVersion, statusOnly: !opts.detail },
      apiKey
    );
    if (!previewResult.ok) {
      reportApiFailure(previewResult);
      return;
    }
    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            skillId: resolved.data.id,
            name: resolved.data.name,
            version: targetVersion ?? null,
            ...previewResult.data,
          },
          null,
          2
        )
      );
      return;
    }
    printObsStatus(resolved.data.name, targetVersion, previewResult.data, opts.detail === true);
    return;
  }

  if (opts.subcommand === 'retry') {
    const resolved = await marketProvider.resolveMine(opts.skillName!, apiKey);
    if (!resolved.ok) {
      reportApiFailure(resolved);
      return;
    }
    const targetVersion = opts.version ?? resolved.data.currentVersion;
    if (!targetVersion) {
      console.error(
        `错误: 无法确定 ${resolved.data.name} 的目标版本号，请使用 \`--version <ver>\` 显式指定`
      );
      process.exitCode = 1;
      return;
    }
    const retryResult = await marketProvider.retryObsTransform(
      resolved.data.id,
      targetVersion,
      apiKey
    );
    if (!retryResult.ok) {
      reportApiFailure(retryResult);
      if (retryResult.status === 409) {
        console.error('提示: 该版本的可观测改造任务已在排队或运行中，请稍后查询状态');
      }
      return;
    }
    console.log(`✓ 已触发可观测改造重试: ${resolved.data.name} (v${targetVersion})`);
    if (opts.wait) {
      console.log(`等待可观测改造结果: ${resolved.data.name} (v${targetVersion})…`);
      const outcome = await waitForObsTransform({
        skillId: resolved.data.id,
        version: targetVersion,
        apiKey,
        timeoutSeconds: opts.waitTimeout,
        onProgress: (status, elapsedSeconds) => {
          console.log(`  [${elapsedSeconds}s] 当前状态: ${formatObsStatusLabel(status)}`);
        },
      });
      reportWaitOutcome(resolved.data.name, targetVersion, outcome);
    } else {
      console.log(
        `提示: 可运行 \`${BIN_NAME} obs status ${resolved.data.name} --version ${targetVersion}\` 查看改造结果`
      );
    }
    return;
  }

  if (opts.subcommand === 'list') {
    const result = await marketProvider.listObservability(apiKey);
    if (!result.ok) {
      reportApiFailure(result);
      return;
    }
    printObservabilityList(result.data, readLocalPilotStatus());
    return;
  }

  if (opts.subcommand === 'refresh') {
    const result = await marketProvider.renewObservability(opts.agentId!, apiKey);
    if (!result.ok) {
      reportApiFailure(result);
      if (result.status === 404) {
        console.error(
          `提示: 没有找到这台设备的 ${OBSERVABILITY_COMPONENT_NAME}安装记录，或安装链接已失效`
        );
      }
      return;
    }
    console.log(`✓ 已生成新的 ${OBSERVABILITY_COMPONENT_NAME}安装链接`);
    console.log(`  serviceName: ${result.data.serviceName}`);
    console.log(`  macOS/Linux: ${result.data.installCommand.unix}`);
    console.log(`  Windows:     ${result.data.installCommand.windows}`);
    console.log('  注意: 安装链接只能使用一次，5 分钟内有效（请复制对应你系统的命令执行）');
    return;
  }

  if (opts.subcommand === 'install') {
    // 复用换发链路拿新凭证，随后确认后在本机执行（安装对象默认就是本机，按宿主平台选命令）
    const result = await marketProvider.renewObservability(opts.agentId!, apiKey);
    if (!result.ok) {
      reportApiFailure(result);
      if (result.status === 404) {
        console.error(
          `提示: 没有找到这台设备的 ${OBSERVABILITY_COMPONENT_NAME}安装记录，或安装链接已失效`
        );
      }
      return;
    }
    const command = pickPlatformCommand(result.data.installCommand);
    console.log(`  serviceName: ${result.data.serviceName}`);
    console.log(`  安装命令: ${command}`);
    // 本机检查：先告知现状再决定是否二次确认（防止无意覆盖本地配置）
    const local = resolveLocalPilotStatus();
    const localStatus = local.status;
    const resolvedHome = dirname(local.pilotDir);
    const homeOverride = resolvedHome === homedir() ? undefined : resolvedHome;
    if (localStatus.serviceName != null && localStatus.hasBinary) {
      console.log(
        `  本机已安装 ${OBSERVABILITY_COMPONENT_NAME}${localStatus.isRunning === false ? '，当前未运行' : ''}。`
      );
      if (localStatus.serviceName === result.data.serviceName) {
        console.log('  这台设备已经使用这条安装记录，再次安装会覆盖当前配置。');
      } else {
        console.log('  再次安装会把这台设备改为向新的目标上报数据。');
      }
    } else if (localStatus.serviceName != null) {
      console.log(`  ${OBSERVABILITY_COMPONENT_NAME}安装不完整，建议重新安装。`);
    }
    // 仅在「配置 + 程序文件」都在时才二次确认；残留配置场景重装即修复，走普通确认
    const needDoubleConfirm = localStatus.serviceName != null && localStatus.hasBinary;
    const confirmed = await p.confirm({
      message: needDoubleConfirm
        ? `这台设备已安装 ${OBSERVABILITY_COMPONENT_NAME}，确定要重新安装吗？`
        : `现在在这台设备上安装 ${OBSERVABILITY_COMPONENT_NAME}吗？安装链接只能使用一次，5 分钟内有效。`,
    });
    if (p.isCancel(confirmed) || !confirmed) {
      console.log('已取消；安装链接 5 分钟内仍可手动使用');
      return;
    }
    console.log(`开始安装 ${OBSERVABILITY_COMPONENT_NAME}…（脚本输出见下方）`);
    try {
      await runInstallCommand(command, homeOverride);
      console.log(`✓ ${OBSERVABILITY_COMPONENT_NAME}安装完成。`);
    } catch (err) {
      console.error(
        `${OBSERVABILITY_COMPONENT_NAME}安装失败: ${err instanceof Error ? err.message : String(err)}`
      );
      process.exitCode = 1;
    }
    return;
  }

  if (opts.subcommand === 'uninstall') {
    // 先做本机检查：配置与程序文件都缺失才视为未安装，不发请求也不执行脚本
    const local = resolveLocalPilotStatus();
    const localStatus = local.status;
    const resolvedHome = dirname(local.pilotDir);
    const homeOverride = resolvedHome === homedir() ? undefined : resolvedHome;
    if (localStatus.serviceName == null && !localStatus.hasBinary) {
      console.log(`本机未安装 ${OBSERVABILITY_COMPONENT_NAME}，无需卸载`);
      return;
    }
    if (localStatus.hasBinary) {
      console.log(
        `  本机已安装 ${OBSERVABILITY_COMPONENT_NAME}${localStatus.isRunning === false ? '，当前未运行' : ''}。`
      );
    } else {
      console.log(`  ${OBSERVABILITY_COMPONENT_NAME}安装不完整，可在这里清理。`);
    }
    const command = pickPlatformCommand(buildUninstallCommand(opts.purge ?? false));
    console.log(`  卸载命令: ${command}`);
    const confirmed = await p.confirm({
      message: opts.purge
        ? `将卸载本机 ${OBSERVABILITY_COMPONENT_NAME}，并删除本地数据。继续吗？`
        : `将卸载本机 ${OBSERVABILITY_COMPONENT_NAME}，本地数据会保留。继续吗？`,
    });
    if (p.isCancel(confirmed) || !confirmed) {
      console.log('已取消');
      return;
    }
    console.log(`开始卸载 ${OBSERVABILITY_COMPONENT_NAME}…（脚本输出见下方）`);
    try {
      await runInstallCommand(command, homeOverride);
      console.log(`✓ ${OBSERVABILITY_COMPONENT_NAME}已卸载。`);
    } catch (err) {
      console.error(
        `卸载 ${OBSERVABILITY_COMPONENT_NAME}失败: ${err instanceof Error ? err.message : String(err)}`
      );
      process.exitCode = 1;
    }
    return;
  }

  // create
  const result = await marketProvider.createObservability(
    { agentName: opts.agentName!, note: opts.note },
    apiKey
  );
  if (!result.ok) {
    reportApiFailure(result);
    return;
  }
  const { data } = result;
  console.log(`✓ 已登记本机`);
  console.log(`  agentId: ${data.id}`);
  console.log(`  接入名: ${data.agentName}`);
  console.log(`  serviceName: ${data.serviceName}`);
  console.log(`  安装链接（macOS/Linux）: ${data.installCommand.unix}`);
  console.log(`  安装链接（Windows）:     ${data.installCommand.windows}`);
  console.log(
    `  注意: 安装链接只能使用一次，5 分钟内有效；过期或使用后请 ${BIN_NAME} obs refresh ${data.id}`
  );
  // 本机检查：按分层状态提示下一步动作
  const localStatus = readLocalPilotStatus();
  if (localStatus.serviceName != null && localStatus.hasBinary) {
    console.log(`  本机已安装 ${OBSERVABILITY_COMPONENT_NAME}。`);
    console.log(`  如需将本机改为向新的目标上报数据，运行 \`${BIN_NAME} obs install ${data.id}\``);
  } else if (localStatus.serviceName != null) {
    console.log(`  ${OBSERVABILITY_COMPONENT_NAME}安装不完整，建议重新安装。`);
    console.log(`  运行 \`${BIN_NAME} obs install ${data.id}\` 可重新安装`);
  } else {
    console.log(
      `  本机未安装 ${OBSERVABILITY_COMPONENT_NAME}。运行 \`${BIN_NAME} obs install ${data.id}\` 可安装`
    );
  }
}
