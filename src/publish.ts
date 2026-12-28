import { readFileSync, readdirSync, lstatSync, realpathSync, existsSync } from 'fs';
import { join, resolve, sep } from 'path';
import { marketProvider } from './providers/market.ts';
import { getApiKey, API_KEY_MISSING_HINT } from './auth.ts';
import { reportApiFailure } from './api-error.ts';
import { BIN_NAME } from './branding.ts';
import {
  formatObsStatusLabel,
  parseWaitTimeoutSeconds,
  reportWaitOutcome,
  waitForObsTransform,
} from './obs-transform.ts';

const SKILL_MD_FILENAME = 'SKILL.md';
/** 二进制检测采样字节数，参考 Git 的检测量级 */
const BINARY_SNIFF_BYTES = 8000;

interface CollectedFile {
  /** 相对发布根目录的路径（正斜杠分隔） */
  path: string;
  content: string;
}

interface CollectResult {
  skillMd: string | null;
  files: CollectedFile[];
}

/** 检测文件内容是否为二进制：采样字节含 NUL，或严格 UTF-8 解码失败 */
function isBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, BINARY_SNIFF_BYTES));
  if (sample.includes(0)) return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return false;
  } catch {
    return true;
  }
}

/**
 * 遍历发布根目录，收集 SKILL.md 与附属文本文件。
 * 用户文件（含 .gitignore/.env.example/.github 等隐藏文件、.env* 密钥文件）一律收集，不做内容过滤，
 * 系统噪音（macOS 缓存、VCS 元数据）的剔除统一由服务端（skills-market 的 validateZip）收口。
 * 本地仅保留安全防线：符号链接（不跟随）、非常规文件（FIFO/socket 等）、realpath 越界（路径穿越）、二进制文件。
 */
function collectFiles(rootDir: string): CollectResult {
  const rootReal = realpathSync(rootDir);
  const files: CollectedFile[] = [];
  let skillMd: string | null = null;

  function walk(dir: string, relBase: string): void {
    for (const entry of readdirSync(dir)) {
      const fullPath = join(dir, entry);
      const relPath = relBase ? `${relBase}/${entry}` : entry;

      let stat;
      try {
        stat = lstatSync(fullPath);
      } catch {
        continue;
      }

      if (stat.isSymbolicLink()) {
        console.error(`警告: 跳过符号链接 ${relPath}`);
        continue;
      }

      if (stat.isDirectory()) {
        walk(fullPath, relPath);
        continue;
      }

      if (!stat.isFile()) {
        console.error(`警告: 跳过非常规文件 ${relPath}`);
        continue;
      }

      let realPath: string;
      try {
        realPath = realpathSync(fullPath);
      } catch {
        continue;
      }
      if (realPath !== rootReal && !realPath.startsWith(rootReal + sep)) {
        console.error(`警告: 跳过越界文件（路径穿越）${relPath}`);
        continue;
      }

      if (relPath === SKILL_MD_FILENAME) {
        skillMd = readFileSync(fullPath, 'utf-8');
        continue;
      }

      let buf: Buffer;
      try {
        buf = readFileSync(fullPath);
      } catch {
        continue;
      }
      if (isBinary(buf)) {
        console.error(`警告: 跳过二进制文件 ${relPath}`);
        continue;
      }
      files.push({ path: relPath, content: buf.toString('utf-8') });
    }
  }

  walk(rootDir, '');
  return { skillMd, files };
}

export interface PublishOptions {
  path: string;
  version?: string;
  teamIds?: string[];
  public?: boolean;
  displayName?: string;
  brief?: string;
  skillType?: string;
  category?: string;
  changelog?: string;
  /** 默认为 true；--no-collect 时请求保持关闭；已开启后不可关闭，不区分发布范围 */
  collectEnabled?: boolean;
  /** `--wait` flag：推送后轮询等待可观测改造结果 */
  wait?: boolean;
  /** `--wait-timeout <seconds>`：轮询超时秒数（正整数，默认 180） */
  waitTimeout?: number;
  /** `--api-key` flag：单次调用临时覆盖凭证，不落盘 */
  apiKey?: string;
  /** 参数解析错误（如 `--api-key` 缺值）；命中时应直接报错退出 */
  error?: string;
}

/** 解析 `publish` 命令参数：路径、市场元数据、可见性、团队和鉴权选项 */
export function parsePublishOptions(args: string[]): PublishOptions {
  let path: string | undefined;
  let version: string | undefined;
  let teamIds: string[] | undefined;
  let isPublic: boolean | undefined;
  let displayName: string | undefined;
  let brief: string | undefined;
  let skillType: string | undefined;
  let category: string | undefined;
  let changelog: string | undefined;
  let collectEnabled = true;
  let wait = false;
  let waitTimeout: number | undefined;
  let apiKey: string | undefined;
  let error: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (
      arg === '--version' ||
      arg === '--team' ||
      arg === '--display-name' ||
      arg === '--brief' ||
      arg === '--skill-type' ||
      arg === '--category' ||
      arg === '--changelog' ||
      arg === '--api-key'
    ) {
      const value = args[++i];
      if (!value || value.startsWith('-')) {
        error = `${arg} 需要一个非空的值`;
        break;
      }
      if (arg === '--version') {
        version = value;
      } else if (arg === '--team') {
        teamIds = value
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean);
        if (teamIds.length === 0) {
          error = '--team 至少需要一个团队 ID';
          break;
        }
      } else if (arg === '--display-name') {
        displayName = value;
      } else if (arg === '--brief') {
        brief = value;
      } else if (arg === '--skill-type') {
        skillType = value;
      } else if (arg === '--category') {
        category = value;
      } else if (arg === '--changelog') {
        changelog = value;
      } else {
        apiKey = value;
      }
    } else if (arg === '--wait-timeout') {
      const parsed = parseWaitTimeoutSeconds(args[++i]);
      if (parsed.error) {
        error = parsed.error;
        break;
      }
      waitTimeout = parsed.value;
    } else if (arg === '--wait') {
      wait = true;
    } else if (arg === '--public') {
      isPublic = true;
    } else if (arg === '--collect') {
      collectEnabled = true;
    } else if (arg === '--no-collect') {
      collectEnabled = false;
    } else if (arg && arg.startsWith('-')) {
      error = `publish 不支持选项 ${arg}`;
      break;
    } else if (arg && !arg.startsWith('--')) {
      path = arg;
    }
  }

  if (!error && isPublic && collectEnabled === false) {
    error = '公开发布必须开启可观测，不能使用 --no-collect';
  }
  if (!error && wait && collectEnabled === false) {
    error = '--no-collect 与 --wait 不能同时使用';
  }

  return {
    path: resolve(path ?? process.cwd()),
    version,
    teamIds,
    public: isPublic,
    displayName,
    brief,
    skillType,
    category,
    changelog,
    collectEnabled,
    ...(wait ? { wait } : {}),
    ...(waitTimeout !== undefined ? { waitTimeout } : {}),
    apiKey,
    ...(error ? { error } : {}),
  };
}

/**
 * `skills publish [path] [--version x.y.z] [--team a,b] [--public] [--api-key <key>]` 命令：
 * 读取本地 SKILL.md + 附属文本文件，调用 `/api/skill/push` upsert 到私有（默认）或公开（`--public`）Skill；
 * 未传采集参数时默认开启可观测；`--no-collect` 仅确保尚未开启可观测的 Skill 不开启；
 * 提供 `--team` 时随 push 请求一起发布到多个团队（服务端同请求内完成，与 `--public` 可叠加，互不影响）。
 */
export async function runPublish(args: string[]): Promise<void> {
  const {
    path: targetDir,
    version,
    teamIds,
    public: isPublic,
    displayName,
    brief,
    skillType,
    category,
    changelog,
    collectEnabled,
    wait,
    waitTimeout,
    apiKey: flagApiKey,
    error: optionsError,
  } = parsePublishOptions(args);

  if (optionsError) {
    console.error(`错误: ${optionsError}`);
    process.exitCode = 1;
    return;
  }

  const skillMdPath = join(targetDir, SKILL_MD_FILENAME);
  if (!existsSync(skillMdPath)) {
    console.error(`错误: ${skillMdPath} 不存在`);
    process.exitCode = 1;
    return;
  }

  const apiKey = getApiKey({ flagKey: flagApiKey });
  if (!apiKey) {
    console.error(API_KEY_MISSING_HINT);
    process.exitCode = 1;
    return;
  }

  const { skillMd, files } = collectFiles(targetDir);
  if (!skillMd) {
    console.error(`错误: ${skillMdPath} 不存在`);
    process.exitCode = 1;
    return;
  }

  console.log(`推送 Skill: ${targetDir}`);
  if (files.length > 0) {
    console.log(`附属文件: ${files.map((f) => f.path).join(', ')}`);
  }

  const pushResult = await marketProvider.push(
    skillMd,
    files,
    version,
    apiKey,
    isPublic ? 'PUBLIC' : undefined,
    teamIds,
    {
      displayName,
      brief,
      skillType,
      category,
      changelog,
      collectEnabled,
    }
  );
  if (!pushResult.ok) {
    reportApiFailure(pushResult);
    if (isPublic) {
      if (pushResult.status === 403) {
        console.error('提示: 当前账号角色无权发布公开 Skill');
      } else if (pushResult.status === 409) {
        console.error(
          '提示: 名称冲突——可能是你名下已有同名私有 Skill（需改走 Web 发布流程转公开），也可能是名称已被其他作者占用（需更换名称）'
        );
      } else if (pushResult.status === 400) {
        console.error(
          `提示: 该 Skill 可能正在审核中，可执行 \`${BIN_NAME} withdraw <name>\` 撤回后重试`
        );
      }
    }
    return;
  }

  const { data } = pushResult;
  const teamPublication = data.teamPublication;
  if (isPublic && data.status === 'PENDING') {
    console.log(`✓ 已提交审核`);
    console.log(`  名称: ${data.name}`);
    console.log(`  状态: ${data.visibility} / ${data.status}`);
    console.log(`  等待管理员/审核员审核后生效，非立即生效`);
  } else {
    console.log(`✓ 推送成功`);
    console.log(`  名称: ${data.name}`);
    console.log(`  版本: ${data.currentVersion}`);
    console.log(`  状态: ${data.visibility} / ${data.status}`);
  }

  if (collectEnabled === false) {
    console.log(
      '说明: 可观测一旦开启后不可关闭；--no-collect 只确保尚未开启可观测的 Skill 不开启，已开启的 Skill 更新后仍保持开启。'
    );
  }

  if (teamPublication) {
    console.error(
      `部分成功: Skill 已推送，但团队发布失败 (HTTP ${teamPublication.status}): ${teamPublication.message}`
    );
    console.error(
      `  已推送版本: ${data.currentVersion}；不要通过再次 publish 更换版本号重试，可单独重试团队发布`
    );
    process.exitCode = 1;
  } else if (teamIds && teamIds.length > 0) {
    console.log(`✓ 已提交团队审核: ${teamIds.join(', ')}`);
  }

  const obsEnabled = data.collectEnabled === true || collectEnabled !== false || isPublic === true;

  if (wait) {
    const targetVersion = data.version ?? data.currentVersion ?? version;
    console.log(`等待可观测改造结果: ${data.name}${targetVersion ? ` (v${targetVersion})` : ''}…`);
    const outcome = await waitForObsTransform({
      skillId: data.skillId,
      version: targetVersion,
      apiKey,
      timeoutSeconds: waitTimeout,
      onProgress: (status, elapsedSeconds) => {
        console.log(`  [${elapsedSeconds}s] 当前状态: ${formatObsStatusLabel(status)}`);
      },
    });
    reportWaitOutcome(data.name, targetVersion, outcome);
  } else if (obsEnabled) {
    console.log(`提示: 可运行 \`${BIN_NAME} obs status ${data.name}\` 查看可观测改造结果`);
  }
}
