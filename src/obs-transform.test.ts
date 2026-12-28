import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { marketProvider } from './providers/market.ts';
import type { ObsPreviewResponse, ObservabilitySkillListResponse } from './providers/market.ts';
import {
  formatObsStatusLabel,
  parseWaitTimeoutSeconds,
  waitForObsTransform,
  reportWaitOutcome,
  printObsStatus,
  printObsSkillList,
} from './obs-transform.ts';

function makePreview(overrides: Partial<ObsPreviewResponse> = {}): ObsPreviewResponse {
  return {
    status: 'PENDING',
    activeStatus: null,
    latestAttemptStatus: 'PENDING',
    usingLastGood: false,
    note: null,
    ...overrides,
  };
}

describe('obs-transform helpers', () => {
  it('formats known and unknown statuses', () => {
    expect(formatObsStatusLabel('SUCCESS')).toBe('已接入 (SUCCESS)');
    expect(formatObsStatusLabel('SIGNATURE_ONLY')).toBe('仅签名 (SIGNATURE_ONLY)');
    expect(formatObsStatusLabel('FAILED')).toBe('改造失败 (FAILED)');
    expect(formatObsStatusLabel('NONE')).toBe('无改造记录 (NONE)');
    expect(formatObsStatusLabel('CUSTOM')).toBe('CUSTOM');
    expect(formatObsStatusLabel(null)).toBe('无');
  });

  it('validates --wait-timeout values', () => {
    expect(parseWaitTimeoutSeconds('60')).toEqual({ value: 60 });
    expect(parseWaitTimeoutSeconds('0').error).toBeTruthy();
    expect(parseWaitTimeoutSeconds('-5').error).toBeTruthy();
    expect(parseWaitTimeoutSeconds('abc').error).toBeTruthy();
    expect(parseWaitTimeoutSeconds(undefined).error).toBeTruthy();
  });
});

describe('waitForObsTransform', () => {
  let getObsPreviewSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    getObsPreviewSpy = vi.spyOn(marketProvider, 'getObsPreview');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('polls until SUCCESS and invokes onProgress on status transitions', async () => {
    getObsPreviewSpy
      .mockResolvedValueOnce({ ok: true, data: makePreview({ latestAttemptStatus: 'PENDING' }) })
      .mockResolvedValueOnce({ ok: true, data: makePreview({ latestAttemptStatus: 'RUNNING' }) })
      .mockResolvedValueOnce({
        ok: true,
        data: makePreview({
          status: 'SUCCESS',
          activeStatus: 'SUCCESS',
          latestAttemptStatus: 'SUCCESS',
        }),
      });

    let clock = 0;
    const progress: string[] = [];
    const outcome = await waitForObsTransform({
      skillId: 'skill-1',
      version: '1.0.0',
      apiKey: 'sk-test',
      timeoutSeconds: 60,
      pollIntervalMs: 3000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      onProgress: (status) => progress.push(status),
    });

    expect(outcome.kind).toBe('success');
    expect(progress).toEqual(['PENDING', 'RUNNING']);
    expect(getObsPreviewSpy).toHaveBeenCalledTimes(3);
  });

  it('returns success immediately for SIGNATURE_ONLY', async () => {
    getObsPreviewSpy.mockResolvedValueOnce({
      ok: true,
      data: makePreview({
        status: 'SIGNATURE_ONLY',
        activeStatus: 'SIGNATURE_ONLY',
        latestAttemptStatus: 'SIGNATURE_ONLY',
      }),
    });

    const outcome = await waitForObsTransform({
      skillId: 'skill-1',
      apiKey: 'sk-test',
      sleep: async () => {},
    });

    expect(outcome.kind).toBe('success');
    expect(getObsPreviewSpy).toHaveBeenCalledTimes(1);
  });

  it('returns failed with note and usingLastGood preserved', async () => {
    getObsPreviewSpy.mockResolvedValueOnce({
      ok: true,
      data: makePreview({
        status: 'SUCCESS',
        activeStatus: 'SUCCESS',
        latestAttemptStatus: 'FAILED',
        usingLastGood: true,
        note: 'LLM 改造输出校验失败',
      }),
    });

    const outcome = await waitForObsTransform({
      skillId: 'skill-1',
      apiKey: 'sk-test',
      sleep: async () => {},
    });

    expect(outcome.kind).toBe('failed');
    if (outcome.kind === 'failed') {
      expect(outcome.preview.note).toBe('LLM 改造输出校验失败');
      expect(outcome.preview.usingLastGood).toBe(true);
    }
  });

  it('allows up to 2 grace polls on NONE before returning none', async () => {
    getObsPreviewSpy.mockResolvedValue({
      ok: true,
      data: makePreview({ status: 'NONE', latestAttemptStatus: 'NONE' }),
    });

    let clock = 0;
    const outcome = await waitForObsTransform({
      skillId: 'skill-1',
      apiKey: 'sk-test',
      timeoutSeconds: 60,
      pollIntervalMs: 3000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });

    expect(outcome.kind).toBe('none');
    expect(getObsPreviewSpy).toHaveBeenCalledTimes(3);
  });

  it('continues normally if NONE transitions to RUNNING then SUCCESS within grace window', async () => {
    getObsPreviewSpy
      .mockResolvedValueOnce({ ok: true, data: makePreview({ latestAttemptStatus: 'NONE' }) })
      .mockResolvedValueOnce({ ok: true, data: makePreview({ latestAttemptStatus: 'RUNNING' }) })
      .mockResolvedValueOnce({ ok: true, data: makePreview({ latestAttemptStatus: 'SUCCESS' }) });

    let clock = 0;
    const outcome = await waitForObsTransform({
      skillId: 'skill-1',
      apiKey: 'sk-test',
      timeoutSeconds: 60,
      pollIntervalMs: 3000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });

    expect(outcome.kind).toBe('success');
    expect(getObsPreviewSpy).toHaveBeenCalledTimes(3);
  });

  it('returns timeout when deadline is exceeded', async () => {
    getObsPreviewSpy.mockResolvedValue({
      ok: true,
      data: makePreview({ latestAttemptStatus: 'RUNNING' }),
    });

    let clock = 0;
    const outcome = await waitForObsTransform({
      skillId: 'skill-1',
      apiKey: 'sk-test',
      timeoutSeconds: 6,
      pollIntervalMs: 3000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });

    expect(outcome.kind).toBe('timeout');
    if (outcome.kind === 'timeout') {
      expect(outcome.lastPreview?.latestAttemptStatus).toBe('RUNNING');
    }
  });

  it('stops immediately on API error', async () => {
    getObsPreviewSpy.mockResolvedValueOnce({
      ok: false,
      status: 401,
      message: 'Unauthorized',
    });

    const outcome = await waitForObsTransform({
      skillId: 'skill-1',
      apiKey: 'sk-bad',
      sleep: async () => {},
    });

    expect(outcome.kind).toBe('api-error');
    if (outcome.kind === 'api-error') {
      expect(outcome.error.status).toBe(401);
    }
  });
});

describe('obs-transform formatters & reporters', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.exitCode = undefined;
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });

  it('reportWaitOutcome sets exitCode=1 on failed with usingLastGood', () => {
    reportWaitOutcome('my-skill', '1.0.0', {
      kind: 'failed',
      preview: makePreview({
        status: 'SUCCESS',
        activeStatus: 'SUCCESS',
        latestAttemptStatus: 'FAILED',
        usingLastGood: true,
        note: '解析失败',
      }),
    });

    expect(process.exitCode).toBe(1);
    const errText = errSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(errText).toContain('解析失败');
    expect(errText).toContain('仍沿用上一版可用可观测产物');
  });

  it('reportWaitOutcome sets exitCode=1 on timeout and hints obs status', () => {
    reportWaitOutcome('my-skill', '1.0.0', {
      kind: 'timeout',
      lastPreview: makePreview({ latestAttemptStatus: 'RUNNING' }),
    });

    expect(process.exitCode).toBe(1);
    const errText = errSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(errText).toContain('超时');
    expect(errText).toContain('obs status my-skill');
  });

  it('printObsStatus renders NONE, failed+usingLastGood, and --detail fields', () => {
    printObsStatus(
      's1',
      '1.0.0',
      makePreview({ status: 'NONE', latestAttemptStatus: 'NONE' }),
      false
    );
    expect(logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n')).toContain(
      '无改造记录'
    );

    logSpy.mockClear();
    printObsStatus(
      's1',
      '1.0.0',
      makePreview({
        status: 'SUCCESS',
        activeStatus: 'SUCCESS',
        latestAttemptStatus: 'SUCCESS',
        summary: '完成 2 处埋点改写',
        rewrites: [{}, {}],
        items: [{ title: '补充步骤节点 ID' }],
      }),
      true
    );
    const out = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(out).toContain('完成 2 处埋点改写');
    expect(out).toContain('改写数量: 2');
    expect(out).toContain('补充步骤节点 ID');
  });

  it('printObsSkillList handles empty list and multi-page hint', () => {
    const empty: ObservabilitySkillListResponse = {
      list: [],
      pagination: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
    };
    printObsSkillList(empty);
    expect(logSpy).toHaveBeenCalledWith('暂无可观测改造记录。');

    logSpy.mockClear();
    const multi: ObservabilitySkillListResponse = {
      list: [
        {
          id: 'id-1',
          name: 'demo-skill',
          displayName: '演示技能',
          version: '1.0.0',
          currentVersion: '1.0.0',
          draftVersion: null,
          collectEnabled: true,
          updatedAt: '2026-12-28T00:00:00.000Z',
          latestCandidateStatus: 'FAILED',
          versions: [
            {
              id: 'm-1',
              version: '1.0.0',
              releaseSeq: 1,
              status: 'FAILED',
              latestAttemptStatus: 'FAILED',
              note: '格式错误',
              generatedAt: '2026-12-28T00:00:00.000Z',
              isCurrent: true,
              isDraft: false,
              hasUsableArtifact: false,
            },
          ],
        },
      ],
      pagination: { page: 1, pageSize: 100, total: 150, totalPages: 2 },
    };
    printObsSkillList(multi);
    const out = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(out).toContain('demo-skill (演示技能)');
    expect(out).toContain('格式错误');
    expect(out).toContain('第 1/2 页（共 150 个 Skill）');
  });
});
