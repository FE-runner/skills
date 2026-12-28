import { marketProvider } from './providers/market.ts';
import type { ObsPreviewResponse, ObservabilitySkillListResponse } from './providers/market.ts';
import type { ApiResult } from './types.ts';
import { BIN_NAME } from './branding.ts';
import { reportApiFailure } from './api-error.ts';

export const DEFAULT_OBS_WAIT_TIMEOUT_SECONDS = 180;
export const DEFAULT_OBS_POLL_INTERVAL_MS = 3000;
export const NONE_GRACE_MAX_POLLS = 3;

const OBS_STATUS_LABELS: Record<string, string> = {
  NONE: '无改造记录',
  PENDING: '排队中',
  RUNNING: '改造中',
  SUCCESS: '已接入',
  SIGNATURE_ONLY: '仅签名',
  FAILED: '改造失败',
};

export function formatObsStatusLabel(status: string | null | undefined): string {
  if (!status) return '无';
  const label = OBS_STATUS_LABELS[status];
  return label ? `${label} (${status})` : status;
}

export function isObsSuccessStatus(status: string): boolean {
  return status === 'SUCCESS' || status === 'SIGNATURE_ONLY';
}

export function isObsInProgressStatus(status: string): boolean {
  return status === 'PENDING' || status === 'RUNNING';
}

export function parseWaitTimeoutSeconds(raw: string | undefined): {
  value?: number;
  error?: string;
} {
  if (!raw || raw.startsWith('-')) {
    return { error: '--wait-timeout 需要一个正整数秒数' };
  }
  if (!/^\d+$/.test(raw)) {
    return { error: `--wait-timeout 必须是正整数秒数，收到 "${raw}"` };
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    return { error: `--wait-timeout 必须是正整数秒数，收到 "${raw}"` };
  }
  return { value };
}

export type WaitObsTransformOutcome =
  | { kind: 'success'; preview: ObsPreviewResponse }
  | { kind: 'failed'; preview: ObsPreviewResponse }
  | { kind: 'none'; preview: ObsPreviewResponse }
  | { kind: 'timeout'; lastPreview?: ObsPreviewResponse }
  | { kind: 'api-error'; error: Extract<ApiResult<ObsPreviewResponse>, { ok: false }> };

export interface WaitObsTransformOptions {
  skillId: string;
  version?: string;
  apiKey: string;
  timeoutSeconds?: number;
  pollIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  onProgress?: (status: string, elapsedSeconds: number) => void;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 轮询单个 Skill 指定版本的可观测改造状态，直到进入终态、连续 NONE 宽限耗尽、超时或 API 报错。
 */
export async function waitForObsTransform(
  options: WaitObsTransformOptions
): Promise<WaitObsTransformOutcome> {
  const timeoutMs = (options.timeoutSeconds ?? DEFAULT_OBS_WAIT_TIMEOUT_SECONDS) * 1000;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_OBS_POLL_INTERVAL_MS;
  const sleepFn = options.sleep ?? defaultSleep;
  const nowFn = options.now ?? Date.now;
  const startAt = nowFn();

  let consecutiveNone = 0;
  let lastPreview: ObsPreviewResponse | undefined;
  let lastReportedStatus: string | undefined;

  for (;;) {
    const result = await marketProvider.getObsPreview(
      { skillId: options.skillId, version: options.version, statusOnly: true },
      options.apiKey
    );
    if (!result.ok) {
      return { kind: 'api-error', error: result };
    }

    const preview = result.data;
    lastPreview = preview;
    const latest = preview.latestAttemptStatus;

    if (isObsSuccessStatus(latest)) {
      return { kind: 'success', preview };
    }
    if (latest === 'FAILED') {
      return { kind: 'failed', preview };
    }
    if (latest === 'NONE') {
      consecutiveNone += 1;
      if (consecutiveNone >= NONE_GRACE_MAX_POLLS) {
        return { kind: 'none', preview };
      }
    } else {
      consecutiveNone = 0;
    }

    const elapsedMs = nowFn() - startAt;
    if (latest !== lastReportedStatus) {
      options.onProgress?.(latest, Math.floor(elapsedMs / 1000));
      lastReportedStatus = latest;
    }

    const remainingMs = timeoutMs - elapsedMs;
    if (remainingMs <= 0) {
      return { kind: 'timeout', lastPreview };
    }
    await sleepFn(Math.min(pollIntervalMs, remainingMs));
  }
}

/**
 * 格式化并输出轮询结果，按终态语义设置 `process.exitCode`：
 * - success / none → exitCode 不变（0）
 * - failed / timeout / api-error → `process.exitCode = 1`
 */
export function reportWaitOutcome(
  skillName: string,
  version: string | undefined,
  outcome: WaitObsTransformOutcome
): void {
  const versionSuffix = version ? ` (v${version})` : '';

  if (outcome.kind === 'api-error') {
    reportApiFailure(outcome.error);
    return;
  }

  if (outcome.kind === 'success') {
    const statusLabel = formatObsStatusLabel(outcome.preview.latestAttemptStatus);
    console.log(`✓ 可观测改造完成: ${skillName}${versionSuffix} — ${statusLabel}`);
    if (outcome.preview.note) {
      console.log(`  说明: ${outcome.preview.note}`);
    }
    return;
  }

  if (outcome.kind === 'none') {
    console.log(`ℹ 未触发可观测改造: ${skillName}${versionSuffix}`);
    return;
  }

  if (outcome.kind === 'failed') {
    const { preview } = outcome;
    console.error(`✗ 可观测改造失败: ${skillName}${versionSuffix}`);
    if (preview.note) {
      console.error(`  失败原因: ${preview.note}`);
    }
    if (preview.usingLastGood && preview.activeStatus) {
      console.error(
        `  当前状态: 仍沿用上一版可用可观测产物（${formatObsStatusLabel(preview.activeStatus)}）`
      );
    }
    console.error(`  可运行 \`${BIN_NAME} obs retry ${skillName}\` 重试改造`);
    process.exitCode = 1;
    return;
  }

  // timeout
  const current = outcome.lastPreview
    ? formatObsStatusLabel(outcome.lastPreview.latestAttemptStatus)
    : '未知';
  console.error(`✗ 等待可观测改造超时: ${skillName}${versionSuffix}，当前状态: ${current}`);
  console.error(`  可稍后运行 \`${BIN_NAME} obs status ${skillName}\` 查看最新改造结果`);
  process.exitCode = 1;
}

/** 打印单个 Skill 的可观测改造状态（供 `obs status` 使用） */
export function printObsStatus(
  skillName: string,
  version: string | undefined,
  preview: ObsPreviewResponse,
  detail: boolean
): void {
  console.log(`Skill: ${skillName}${version ? ` (v${version})` : ''}`);

  if (preview.latestAttemptStatus === 'NONE' && !preview.activeStatus) {
    console.log('  改造状态: 无改造记录 (NONE)');
    return;
  }

  console.log(`  生效状态: ${formatObsStatusLabel(preview.status)}`);
  console.log(`  最近尝试: ${formatObsStatusLabel(preview.latestAttemptStatus)}`);
  if (preview.usingLastGood && preview.activeStatus) {
    console.log(
      `  降级说明: 最近一次尝试未生效，当前仍沿用上一版可用可观测产物（${formatObsStatusLabel(preview.activeStatus)}）`
    );
  }
  if (preview.note) {
    const label = preview.latestAttemptStatus === 'FAILED' ? '失败原因' : '说明';
    console.log(`  ${label}: ${preview.note}`);
  }

  if (detail) {
    if (preview.summary) {
      console.log(`  改造摘要: ${preview.summary}`);
    }
    const rewriteCount = Array.isArray(preview.rewrites) ? preview.rewrites.length : 0;
    console.log(`  改写数量: ${rewriteCount}`);
    const items = Array.isArray(preview.items) ? preview.items : [];
    if (items.length > 0) {
      console.log(`  精修条目 (${items.length}):`);
      for (const item of items) {
        const text =
          item.title ?? item.summary ?? item.description ?? item.category ?? JSON.stringify(item);
        console.log(`    - ${text}`);
      }
    }
  }
}

/** 打印当前用户的可观测 Skill 改造状态列表（供 `obs skills` 使用） */
export function printObsSkillList(data: ObservabilitySkillListResponse): void {
  if (data.list.length === 0) {
    console.log('暂无可观测改造记录。');
    return;
  }

  for (const skill of data.list) {
    const title =
      skill.displayName && skill.displayName !== skill.name
        ? `${skill.name} (${skill.displayName})`
        : skill.name;
    const latestInfo = skill.latestCandidateStatus
      ? ` — 最新尝试: ${formatObsStatusLabel(skill.latestCandidateStatus)}`
      : '';
    console.log(`- ${title}${latestInfo}`);

    if (skill.versions.length === 0) {
      console.log(
        `    v${skill.version}  状态: ${formatObsStatusLabel(skill.latestCandidateStatus ?? 'NONE')}`
      );
      continue;
    }

    for (const ver of skill.versions) {
      const tags: string[] = [];
      if (ver.isCurrent) tags.push('当前');
      if (ver.isDraft) tags.push('草稿');
      const tagStr = tags.length > 0 ? ` [${tags.join('/')}]` : '';
      const attemptPart =
        ver.latestAttemptStatus && ver.latestAttemptStatus !== ver.status
          ? ` / 最近尝试: ${formatObsStatusLabel(ver.latestAttemptStatus)}`
          : '';
      const artifactPart =
        ver.hasUsableArtifact !== undefined
          ? ` | 可用产物: ${ver.hasUsableArtifact ? '是' : '否'}`
          : '';
      console.log(
        `    v${ver.version}${tagStr}  ${formatObsStatusLabel(ver.status)}${attemptPart}${artifactPart}`
      );
      if (ver.note) {
        console.log(`      说明: ${ver.note}`);
      }
    }
  }

  const { page, totalPages, total } = data.pagination;
  if (totalPages > page) {
    console.log(
      `\n当前展示第 ${page}/${totalPages} 页（共 ${total} 个 Skill），可用 --search 或 --status 缩小范围。`
    );
  }
}
