import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as p from '@clack/prompts';
import { handleMarketSkill, handleTeamInstall } from './add.ts';
import { marketProvider } from './providers/market.ts';
import { installWellKnownSkillForAgent } from './installer.ts';
import { addSkillToLock } from './skill-lock.ts';
import { addSkillToLocalLock, readLocalLock } from './local-lock.ts';
import { readLocalPilotStatus } from './obs.ts';

vi.mock('@clack/prompts', () => ({
  intro: vi.fn(),
  outro: vi.fn(),
  cancel: vi.fn(),
  note: vi.fn(),
  confirm: vi.fn(),
  select: vi.fn(),
  isCancel: vi.fn((value: unknown) => typeof value === 'symbol'),
  log: { info: vi.fn(), message: vi.fn(), error: vi.fn(), warn: vi.fn(), step: vi.fn() },
  spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
}));

vi.mock('./providers/market.ts', () => ({
  marketProvider: {
    resolve: vi.fn(),
    resolveTeamSkillInstallTarget: vi.fn(),
    fetchById: vi.fn(),
    installById: vi.fn(),
    checkBuildBatch: vi.fn(async (items: Array<Record<string, unknown>>) => ({
      ok: true,
      data: {
        items: items.map((item) => ({
          ok: true,
          scope: item.scope,
          skillId: item.skillId,
          observabilityEnabled: false,
          available: true,
        })),
      },
    })),
  },
}));

vi.mock('./installer.ts', async () => {
  const actual = await vi.importActual<typeof import('./installer.ts')>('./installer.ts');
  return {
    ...actual,
    installWellKnownSkillForAgent: vi.fn().mockResolvedValue({
      success: true,
      path: '/tmp/market-skill',
      mode: 'copy',
    }),
  };
});

vi.mock('./local-lock.ts', () => ({
  addSkillToLocalLock: vi.fn(),
  computeSkillFolderHash: vi.fn().mockResolvedValue('local-hash'),
  readLocalLock: vi.fn(),
}));

vi.mock('./skill-lock.ts', async () => {
  const actual = await vi.importActual<typeof import('./skill-lock.ts')>('./skill-lock.ts');
  return {
    ...actual,
    addSkillToLock: vi.fn(),
  };
});

vi.mock('./obs.ts', () => ({
  readLocalPilotStatus: vi.fn(() => ({ serviceName: null, hasBinary: false, isRunning: null })),
  createRecordAndInstallPilot: vi.fn(),
}));

vi.mock('./auth.ts', () => ({ getApiKey: vi.fn(() => null) }));
vi.mock('./telemetry.ts', () => ({ track: vi.fn(), setVersion: vi.fn() }));
vi.mock('../package.json', () => ({ default: { version: 'test' } }));

function marketSkill(name = 'demo', extra: Record<string, unknown> = {}) {
  return {
    name,
    description: 'desc',
    content: '# demo',
    installName: name,
    sourceUrl: 'https://market',
    version: '1.0.0',
    files: new Map([['SKILL.md', '# demo']]),
    skillId: `id-${name}`,
    skillFolderHash: 'hash',
    ...extra,
  };
}

function teamTarget() {
  return {
    skillTeamId: 'skill-team-1',
    teamId: 'team-1',
    teamName: 'Team One',
    skillId: 'id-team-skill',
    skillName: 'team-skill',
    displayName: 'Team Skill',
    installVersion: '1.2.3',
    releaseId: 'release-1',
  };
}

describe('market install paths', () => {
  const originalIsTTY = process.stdin.isTTY;

  beforeEach(() => {
    vi.stubEnv('CI', '');
    Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: true });
    vi.clearAllMocks();
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill(),
    } as never);
    vi.mocked(readLocalLock).mockResolvedValue({ version: 1, skills: {} });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Object.defineProperty(process.stdin, 'isTTY', {
      configurable: true,
      value: originalIsTTY,
    });
  });

  it('keeps public bare-name resolve and install behavior', async () => {
    vi.mocked(marketProvider.resolve).mockResolvedValue({
      id: 'id-demo',
      name: 'demo',
      currentVersion: '1.0.0',
      authorId: 'author-id',
    });

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      { agent: ['claude-code'], yes: true, copy: true, global: false },
      p.spinner()
    );

    expect(marketProvider.resolve).toHaveBeenCalledWith('demo', undefined);
    expect(marketProvider.installById).toHaveBeenCalledWith(
      'id-demo',
      undefined,
      undefined,
      undefined,
      undefined
    );
    expect(installWellKnownSkillForAgent).toHaveBeenCalled();
  });

  it('installs one active artifact when observability is explicit', async () => {
    vi.mocked(readLocalPilotStatus).mockReturnValue({
      serviceName: 'local-pilot',
      hasBinary: true,
      isRunning: true,
    });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
        skillFolderHash: 'hash-monitored',
        files: new Map([
          ['SKILL.md', '# monitored demo'],
          ['.blueai-skills-market/bsm-obs-run.cjs', 'module.exports = {};'],
        ]),
      }),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: false,
        observability: true,
      },
      p.spinner()
    );

    expect(marketProvider.installById).toHaveBeenCalledTimes(1);
    expect(marketProvider.installById).toHaveBeenCalledWith(
      'id-demo',
      undefined,
      undefined,
      undefined,
      undefined
    );
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: true }),
      expect.any(String)
    );
    expect(p.note).toHaveBeenCalledWith(
      expect.stringMatching(
        /采集状态：已记录（collectConsent=true，范围：项目）[\s\S]*观测组件：本机已安装且正在运行，无需重复安装[\s\S]*数据上报：尚未验证平台是否收到数据/
      ),
      'Observability'
    );
    const installCall = vi.mocked(installWellKnownSkillForAgent).mock.calls[0]!;
    expect(installCall[0].files.get('.blueai-skills-market/bsm-obs-run.cjs')).toBe(
      'module.exports = {};'
    );
    expect(installCall[1]).toBe('claude-code');
    expect(installCall[2]).toMatchObject({ global: false });
  });

  it('asks once for project-level collection consent and keeps the same file', async () => {
    vi.mocked(p.select).mockResolvedValue('on');
    vi.mocked(p.confirm).mockResolvedValue(true);
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
        skillFolderHash: 'hash-monitored',
      }),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      { agent: ['claude-code'], copy: true, global: false, skipPilotStatus: true },
      p.spinner()
    );

    expect(p.note).toHaveBeenCalledWith(expect.stringContaining('开启观测后'), '开发者改进计划');
    expect(p.select).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('请选择观测方式') })
    );
    expect(marketProvider.installById).toHaveBeenCalledTimes(1);
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: true }),
      expect.any(String)
    );
  });

  it('requires an actual observation choice instead of accepting the placeholder', async () => {
    vi.mocked(p.select).mockResolvedValueOnce('__unset__').mockResolvedValueOnce('off');
    vi.mocked(p.confirm).mockResolvedValue(true);
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
        skillFolderHash: 'hash-monitored',
      }),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      { agent: ['claude-code'], copy: true, global: false, skipPilotStatus: true },
      p.spinner()
    );

    expect(p.log.warn).toHaveBeenCalledWith('请先选择开启观测或关闭观测');
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: false }),
      expect.any(String)
    );
  });

  it('defaults project-level collection to off in non-interactive installs', async () => {
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
      }),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: false,
        skipPilotStatus: true,
      },
      p.spinner()
    );

    expect(p.confirm).not.toHaveBeenCalled();
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: false }),
      expect.any(String)
    );
  });

  it('does not prompt when stdin is not a TTY without -y', async () => {
    Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: false });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
      }),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        skipPilotStatus: true,
      },
      p.spinner()
    );

    expect(p.select).not.toHaveBeenCalled();
    expect(p.confirm).not.toHaveBeenCalled();
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: false }),
      expect.any(String)
    );
  });

  it('reuses existing project-level collection consent', async () => {
    vi.mocked(readLocalLock).mockResolvedValue({
      version: 1,
      skills: {
        demo: {
          source: 'market/demo',
          sourceType: 'market',
          computedHash: 'old-hash',
          collectConsent: true,
        },
      },
    });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
      }),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: false,
        skipPilotStatus: true,
      },
      p.spinner()
    );

    expect(p.confirm).not.toHaveBeenCalled();
    expect(marketProvider.installById).toHaveBeenCalledTimes(1);
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: true }),
      expect.any(String)
    );
  });

  it('reuses an existing project-level collection opt-out when interactive', async () => {
    vi.mocked(p.confirm).mockResolvedValue(true);
    vi.mocked(readLocalLock).mockResolvedValue({
      version: 1,
      skills: {
        demo: {
          source: 'market/demo',
          sourceType: 'market',
          computedHash: 'old-hash',
          collectConsent: false,
        },
      },
    });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
      }),
    } as never);
    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        copy: true,
        global: false,
        skipPilotStatus: true,
      },
      p.spinner()
    );

    expect(p.select).not.toHaveBeenCalled();
    expect(marketProvider.installById).toHaveBeenCalledTimes(1);
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: false }),
      expect.any(String)
    );
  });

  it('reuses an existing opt-out during update even when the internal recheck flag is set', async () => {
    vi.mocked(readLocalLock).mockResolvedValue({
      version: 1,
      skills: {
        demo: {
          source: 'market/demo',
          sourceType: 'market',
          computedHash: 'old-hash',
          collectConsent: false,
        },
      },
    });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
      }),
    } as never);
    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: false,
        skipPilotStatus: true,
      },
      p.spinner()
    );

    expect(p.select).not.toHaveBeenCalled();
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: false }),
      expect.any(String)
    );
  });

  it('keeps an existing opt-out during ordinary non-interactive reinstall', async () => {
    vi.mocked(readLocalLock).mockResolvedValue({
      version: 1,
      skills: {
        demo: {
          source: 'market/demo',
          sourceType: 'market',
          computedHash: 'old-hash',
          collectConsent: false,
        },
      },
    });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
      }),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: false,
        skipPilotStatus: true,
      },
      p.spinner()
    );

    expect(p.confirm).not.toHaveBeenCalled();
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ collectConsent: false }),
      expect.any(String)
    );
  });

  it('ignores explicit observability on a non-observable response', async () => {
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo'),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: false,
        observability: true,
      },
      p.spinner()
    );

    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.not.objectContaining({ collectConsent: expect.anything() }),
      expect.any(String)
    );
    expect(p.log.warn).toHaveBeenCalledWith(expect.stringContaining('--observability 已忽略'));
    expect(p.note).toHaveBeenCalledWith(
      expect.stringContaining('该 Skill 不支持可观测，--observability 已忽略'),
      'Observability'
    );
  });

  it('stops before writing when an explicit observability build hash does not match', async () => {
    vi.mocked(marketProvider.resolve).mockResolvedValue({
      id: 'id-demo',
      name: 'demo',
      currentVersion: '1.0.0',
      authorId: 'author-id',
    });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        observabilityEnabled: true,
        releaseSeq: 1,
        buildHash: 'sha256:not-the-downloaded-content',
      }),
    } as never);
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);

    try {
      await expect(
        handleMarketSkill(
          'demo',
          { type: 'market', url: 'demo', marketName: 'demo' },
          {
            agent: ['claude-code'],
            yes: true,
            copy: true,
            global: false,
            skipPilotStatus: true,
          },
          p.spinner()
        )
      ).rejects.toThrow('process.exit');

      expect(installWellKnownSkillForAgent).not.toHaveBeenCalled();
      expect(addSkillToLocalLock).not.toHaveBeenCalled();
      expect(p.outro).toHaveBeenCalledWith(
        expect.stringContaining('下载内容与 Market buildHash 不一致')
      );
    } finally {
      exitSpy.mockRestore();
    }
  });

  it('keeps files installed and warns when the lock cannot be written', async () => {
    vi.mocked(addSkillToLocalLock).mockRejectedValueOnce(new Error('lock write failed'));

    const result = await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      { agent: ['claude-code'], yes: true, copy: true, global: false },
      p.spinner()
    );

    expect(result).toEqual({
      fallbackToGitHub: false,
      installed: true,
      lockPersisted: false,
    });
    expect(p.log.warn).toHaveBeenCalledWith(
      expect.stringContaining('Skill 文件已安装，但安装锁更新失败')
    );
  });

  it('does not claim collection consent was recorded when the lock write fails', async () => {
    vi.mocked(readLocalPilotStatus).mockReturnValue({
      serviceName: 'local-pilot',
      hasBinary: true,
      isRunning: true,
    });
    vi.mocked(addSkillToLocalLock).mockRejectedValueOnce(new Error('lock write failed'));
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
      }),
    } as never);

    await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: false,
        observability: true,
      },
      p.spinner()
    );

    const collectionSummary = vi
      .mocked(p.note)
      .mock.calls.find(([, title]) => title === 'Observability')?.[0];
    expect(String(collectionSummary)).toContain('采集状态：未写入（安装锁更新失败）');
    expect(String(collectionSummary)).not.toContain('collectConsent=true');
  });

  it('returns failure without advancing the lock when one Agent target fails', async () => {
    vi.mocked(installWellKnownSkillForAgent)
      .mockResolvedValueOnce({
        success: true,
        path: '/tmp/market-skill-first',
        mode: 'copy',
      })
      .mockResolvedValueOnce({
        success: false,
        path: '/tmp/market-skill-second',
        mode: 'copy',
        error: 'write failed',
      });

    const result = await handleMarketSkill(
      'demo',
      { type: 'market', url: 'demo', marketName: 'demo' },
      { agent: ['claude-code', 'cursor'], yes: true, copy: true, global: false },
      p.spinner()
    );

    expect(result).toEqual({
      fallbackToGitHub: false,
      installed: false,
      lockPersisted: false,
    });
    expect(installWellKnownSkillForAgent).toHaveBeenCalledTimes(2);
    expect(addSkillToLocalLock).not.toHaveBeenCalled();
  });

  it('keeps private author/name resolve and install behavior', async () => {
    vi.mocked(marketProvider.resolve).mockResolvedValue({
      id: 'id-demo',
      name: 'demo',
      currentVersion: '1.0.0',
      authorId: 'author-id',
    });

    await handleMarketSkill(
      'author-id/demo',
      {
        type: 'market',
        url: 'author-id/demo',
        marketName: 'demo',
        marketAuthor: 'author-id',
      },
      { agent: ['claude-code'], yes: true, copy: true, global: false },
      p.spinner()
    );

    expect(marketProvider.resolve).toHaveBeenCalledWith('demo', 'author-id');
    expect(marketProvider.installById).toHaveBeenCalledWith(
      'id-demo',
      undefined,
      'author-id',
      undefined,
      undefined
    );
  });

  it('resolves and installs a release-bound team single Skill without name resolve', async () => {
    vi.mocked(marketProvider.resolveTeamSkillInstallTarget).mockResolvedValue({
      ok: true,
      data: teamTarget(),
    });

    await handleMarketSkill(
      'ts_skill-team-1/team-skill',
      {
        type: 'market',
        url: 'ts_skill-team-1/team-skill',
        marketName: 'team-skill',
        marketAuthor: 'ts_skill-team-1',
      },
      { agent: ['claude-code'], yes: true, copy: true, global: false },
      p.spinner()
    );

    expect(marketProvider.resolveTeamSkillInstallTarget).toHaveBeenCalledWith(
      'skill-team-1',
      'team-skill'
    );
    expect(marketProvider.resolve).not.toHaveBeenCalled();
    expect(marketProvider.installById).toHaveBeenCalledWith(
      'id-team-skill',
      '1.2.3',
      undefined,
      'team-1',
      'release-1'
    );
    expect(addSkillToLocalLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({
        source: 'ts_skill-team-1/team-skill',
        teamId: 'team-1',
        skillTeamId: 'skill-team-1',
        releaseId: 'release-1',
        teamSkillName: 'team-skill',
        version: '1.0.0',
      }),
      expect.any(String)
    );
  });

  it('writes release-bound team context to the global lock', async () => {
    vi.mocked(marketProvider.resolveTeamSkillInstallTarget).mockResolvedValue({
      ok: true,
      data: teamTarget(),
    });

    await handleMarketSkill(
      'ts_skill-team-1/team-skill',
      {
        type: 'market',
        url: 'ts_skill-team-1/team-skill',
        marketName: 'team-skill',
        marketAuthor: 'ts_skill-team-1',
      },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: true,
        skipPilotStatus: true,
      },
      p.spinner()
    );

    expect(addSkillToLock).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({
        source: 'ts_skill-team-1/team-skill',
        teamId: 'team-1',
        skillTeamId: 'skill-team-1',
        releaseId: 'release-1',
        teamSkillName: 'team-skill',
        version: '1.0.0',
      })
    );
  });

  it('keeps spinner start and stop paired for team single Skill installs', async () => {
    vi.mocked(marketProvider.resolveTeamSkillInstallTarget).mockResolvedValue({
      ok: true,
      data: teamTarget(),
    });
    let spinnerStarted = false;
    const spinner = {
      start: vi.fn(() => {
        spinnerStarted = true;
      }),
      stop: vi.fn(() => {
        if (!spinnerStarted) {
          throw new TypeError('spinner.stop called without start');
        }
        spinnerStarted = false;
      }),
    };

    await handleMarketSkill(
      'ts_skill-team-1/team-skill',
      {
        type: 'market',
        url: 'ts_skill-team-1/team-skill',
        marketName: 'team-skill',
        marketAuthor: 'ts_skill-team-1',
      },
      { agent: ['claude-code'], yes: true, copy: true, global: false },
      spinner as never
    );

    expect(spinner.start).toHaveBeenCalled();
    expect(spinner.stop).toHaveBeenCalled();
  });

  it('uses one release-bound install response for consent and installation', async () => {
    vi.mocked(marketProvider.resolveTeamSkillInstallTarget).mockResolvedValue({
      ok: true,
      data: teamTarget(),
    });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('demo', {
        collect: { config: { collectEnabled: true }, meta: { blueai_signature: 'sig' } },
        skillFolderHash: 'hash-monitored',
      }),
    } as never);

    await handleMarketSkill(
      'ts_skill-team-1/team-skill',
      {
        type: 'market',
        url: 'ts_skill-team-1/team-skill',
        marketName: 'team-skill',
        marketAuthor: 'ts_skill-team-1',
      },
      {
        agent: ['claude-code'],
        yes: true,
        copy: true,
        global: true,
        skipPilotStatus: true,
        collectConsent: true,
      },
      p.spinner()
    );

    expect(marketProvider.installById).toHaveBeenCalledTimes(1);
    expect(marketProvider.installById).toHaveBeenCalledWith(
      'id-team-skill',
      '1.2.3',
      undefined,
      'team-1',
      'release-1'
    );
  });

  it.each([
    ['ts_skill-team-1', { marketName: 'ts_skill-team-1' }],
    ['ts_/team-skill', { marketAuthor: 'ts_', marketName: 'team-skill' }],
    [
      'ts_skill-team-1/team-skill/extra',
      { marketAuthor: 'ts_skill-team-1', marketName: 'team-skill/extra' },
    ],
    [
      'ts_skill-team-1/team-skill@1.2.3',
      {
        marketAuthor: 'ts_skill-team-1',
        marketName: 'team-skill',
        marketVersion: '1.2.3',
      },
    ],
  ])('rejects malformed team single Skill source %s', async (source, fields) => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);

    try {
      await expect(
        handleMarketSkill(
          source,
          { type: 'market', url: source, ...fields },
          { agent: ['claude-code'], yes: true, copy: true, global: false },
          p.spinner()
        )
      ).rejects.toThrow('process.exit');

      expect(marketProvider.resolveTeamSkillInstallTarget).not.toHaveBeenCalled();
      expect(marketProvider.installById).not.toHaveBeenCalled();
      expect(p.outro).toHaveBeenCalledWith(expect.stringContaining('团队单 Skill 命令格式错误'));
    } finally {
      exitSpy.mockRestore();
    }
  });

  it('fails closed with resolver error and never falls back', async () => {
    vi.mocked(marketProvider.resolveTeamSkillInstallTarget).mockResolvedValue({
      ok: false,
      status: 409,
      code: 'CONFLICT',
      message: 'Team Skill 名称已变化，请重新复制安装命令',
    });
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);

    try {
      await expect(
        handleMarketSkill(
          'ts_skill-team-1/old-name',
          {
            type: 'market',
            url: 'ts_skill-team-1/old-name',
            marketName: 'old-name',
            marketAuthor: 'ts_skill-team-1',
          },
          { agent: ['claude-code'], yes: true, copy: true, global: false },
          p.spinner()
        )
      ).rejects.toThrow('process.exit');

      expect(marketProvider.resolve).not.toHaveBeenCalled();
      expect(marketProvider.installById).not.toHaveBeenCalled();
      expect(p.outro).toHaveBeenCalledWith(
        expect.stringContaining('Team Skill 名称已变化，请重新复制安装命令')
      );
    } finally {
      exitSpy.mockRestore();
    }
  });

  it('fails closed before install when an explicit team source lacks releaseId', async () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);

    try {
      await expect(
        handleMarketSkill(
          't_team-id/team-skill',
          {
            type: 'market',
            url: 't_team-id/team-skill',
            marketName: 'team-skill',
            marketSkillId: 'id-team-skill',
            marketTeamId: 'team-id',
            marketVersion: '1.2.3',
          },
          { agent: ['claude-code'], yes: true, copy: true, global: false },
          p.spinner()
        )
      ).rejects.toThrow('process.exit');

      expect(marketProvider.installById).not.toHaveBeenCalled();
      expect(p.outro).toHaveBeenCalledWith(expect.stringContaining('缺少 releaseId'));
    } finally {
      exitSpy.mockRestore();
    }
  });

  it('stops explicit team installs when the approved release is unavailable', async () => {
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: false,
      status: 409,
      code: 'OBS_VERSION_UNAVAILABLE',
      message: '当前版本尚无可安装的可观测产物',
    });
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit');
    }) as never);

    try {
      await expect(
        handleMarketSkill(
          't_team-id/team-skill',
          {
            type: 'market',
            url: 't_team-id/team-skill',
            marketName: 'team-skill',
            marketSkillId: 'id-team-skill',
            marketTeamId: 'team-id',
            marketVersion: '1.2.3',
            marketReleaseId: 'release-1',
          },
          { agent: ['claude-code'], yes: true, copy: true, global: false },
          p.spinner()
        )
      ).rejects.toThrow('process.exit');

      expect(marketProvider.resolve).not.toHaveBeenCalled();
      expect(marketProvider.installById).toHaveBeenCalledWith(
        'id-team-skill',
        '1.2.3',
        undefined,
        'team-id',
        'release-1'
      );
      expect(p.outro).toHaveBeenCalledWith(
        expect.stringContaining('当前版本尚无可安装的可观测产物：t_team-id/team-skill')
      );
    } finally {
      exitSpy.mockRestore();
    }
  });

  it('keeps spinner start and stop paired for explicit team installs', async () => {
    let spinnerStarted = false;
    const spinner = {
      start: vi.fn(() => {
        spinnerStarted = true;
      }),
      stop: vi.fn(() => {
        if (!spinnerStarted) {
          throw new TypeError('s is not a function');
        }
        spinnerStarted = false;
      }),
    };

    await handleMarketSkill(
      't_team-id/team-skill',
      {
        type: 'market',
        url: 't_team-id/team-skill',
        marketName: 'team-skill',
        marketSkillId: 'id-team-skill',
        marketTeamId: 'team-id',
        marketVersion: '1.2.3',
        marketReleaseId: 'release-1',
      },
      { agent: ['claude-code'], yes: true, copy: true, global: false },
      spinner as never
    );

    expect(spinner.start).toHaveBeenCalled();
    expect(spinner.stop).toHaveBeenCalled();
  });

  it('returns GitHub fallback when market name is not found', async () => {
    vi.mocked(marketProvider.resolve).mockResolvedValue(null);

    const result = await handleMarketSkill(
      'owner/repo',
      {
        type: 'market',
        url: 'owner/repo',
        marketName: 'repo',
        marketAuthor: 'owner',
      },
      { agent: ['claude-code'], yes: true, copy: true, global: false },
      p.spinner()
    );

    expect(result).toEqual({
      fallbackToGitHub: true,
      installed: false,
      lockPersisted: false,
    });
  });

  it('lists market skill without downloading, installing, or writing lock when --list is set', async () => {
    vi.mocked(marketProvider.resolve).mockResolvedValue({
      id: 'id-fantuan-ledger',
      name: 'fantuan-ledger',
      currentVersion: '1.0.0',
      authorId: 'author-1',
    });

    const result = await handleMarketSkill(
      'fantuan-ledger',
      {
        type: 'market',
        url: 'fantuan-ledger',
        marketName: 'fantuan-ledger',
      },
      { list: true },
      p.spinner()
    );

    expect(result).toEqual({
      fallbackToGitHub: false,
      installed: false,
      lockPersisted: false,
    });
    expect(marketProvider.installById).not.toHaveBeenCalled();
    expect(installWellKnownSkillForAgent).not.toHaveBeenCalled();
    expect(addSkillToLock).not.toHaveBeenCalled();
    expect(addSkillToLocalLock).not.toHaveBeenCalled();
    expect(p.outro).toHaveBeenCalledWith('Run without --list to install');
  });

  it('lists team skills without downloading, installing, or writing lock when --list is set', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            teamId: 'team-1',
            teamName: 'Core Team',
            skills: [
              {
                id: 'id-alpha',
                name: 'alpha',
                displayName: 'Alpha Skill',
                installVersion: '1.2.0',
                releaseId: 'rel-1',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    try {
      await handleTeamInstall('team-1', 'Core Team', { list: true }, p.spinner());
    } finally {
      fetchSpy.mockRestore();
    }

    expect(marketProvider.installById).not.toHaveBeenCalled();
    expect(installWellKnownSkillForAgent).not.toHaveBeenCalled();
    expect(addSkillToLock).not.toHaveBeenCalled();
    expect(addSkillToLocalLock).not.toHaveBeenCalled();
    expect(p.outro).toHaveBeenCalledWith('Run without --list to install');
  });

  it('shows shadowed old directory warning in install summary when installer reports shadowedPath', async () => {
    vi.mocked(marketProvider.resolve).mockResolvedValue({
      id: 'id-fantuan-ledger',
      name: 'fantuan-ledger',
      currentVersion: '1.0.0',
      authorId: 'author-1',
    });
    vi.mocked(marketProvider.installById).mockResolvedValue({
      ok: true,
      data: marketSkill('fantuan-ledger'),
    } as never);
    vi.mocked(installWellKnownSkillForAgent).mockResolvedValueOnce({
      success: true,
      path: '/Users/tester/.agents/skills/fantuan-ledger',
      canonicalPath: '/Users/tester/.agents/skills/fantuan-ledger',
      mode: 'symlink',
      shadowedPath: '/Users/tester/.codex/skills/fantuan-ledger',
    });

    await handleMarketSkill(
      'fantuan-ledger',
      {
        type: 'market',
        url: 'fantuan-ledger',
        marketName: 'fantuan-ledger',
      },
      { agent: ['codex'], global: true, yes: true },
      p.spinner()
    );

    const installedNote = vi
      .mocked(p.note)
      .mock.calls.find(([, title]) => title === 'Installed')?.[0];
    expect(installedNote).toContain('检测到旧目录');
    expect(installedNote).toContain('.codex/skills/fantuan-ledger');
  });
});
