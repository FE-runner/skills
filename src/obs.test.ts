import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('./providers/market.ts', () => ({
  marketProvider: {
    createObservability: vi.fn(),
    listObservability: vi.fn(),
    renewObservability: vi.fn(),
    resolveMine: vi.fn(),
    getObsPreview: vi.fn(),
    listObsSkills: vi.fn(),
    retryObsTransform: vi.fn(),
  },
}));
vi.mock('./auth.ts', () => ({
  getApiKey: vi.fn(),
}));
vi.mock('@clack/prompts', () => ({
  confirm: vi.fn(),
  isCancel: (v: unknown) => v === Symbol.for('clack:cancel'),
}));
vi.mock('child_process', () => ({
  spawn: vi.fn(),
}));
// 允许用例将 homedir 指向临时目录，以覆盖本地 LoongSuite Pilot 配置的读取路径
const mockHome = { current: '' as string };
vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, homedir: () => mockHome.current || actual.homedir() };
});

import { EventEmitter } from 'events';
import * as p from '@clack/prompts';
import { spawn } from 'child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { marketProvider } from './providers/market.ts';
import { getApiKey } from './auth.ts';
import {
  runObs,
  parseObsOptions,
  showObsHelp,
  detectHostPlatform,
  pickPlatformCommand,
  readLocalPilotServiceName,
  readLocalPilotStatus,
  getLocalPilotDirCandidates,
  resolveLocalPilotStatus,
  buildUninstallCommand,
  createRecordAndInstallPilot,
} from './obs.ts';

const CMD = {
  unix: 'curl -fsSL "…/install?token=t1&os=unix" | bash',
  windows:
    'Invoke-WebRequest -Uri "…/install?token=t1&os=windows" -OutFile "$env:TEMP\\skills-obs.ps1" -UseBasicParsing; powershell -ExecutionPolicy Bypass -File "$env:TEMP\\skills-obs.ps1"',
};

const PILOT_ENV_KEYS = [
  'BLUEAI_OBS_PILOT_DIR',
  'LOONGSUITE_PILOT_DATA_DIR',
  'BLUEAI_AGENT_HOME',
  'HERMES_HOME',
  'OPENCLAW_HOME',
] as const;
const originalPilotEnv = Object.fromEntries(
  PILOT_ENV_KEYS.map((key) => [key, process.env[key]])
) as Record<(typeof PILOT_ENV_KEYS)[number], string | undefined>;

describe('obs', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.exitCode = undefined;
    mockHome.current = '';
    for (const key of PILOT_ENV_KEYS) delete process.env[key];
    vi.mocked(getApiKey).mockReturnValue('sk-test');
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    process.exitCode = undefined;
    mockHome.current = '';
    for (const key of PILOT_ENV_KEYS) {
      const value = originalPilotEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.clearAllMocks();
    errorSpy.mockRestore();
    logSpy.mockRestore();
  });

  /** 将 homedir 指向一个空的临时目录（无 ~/.loongsuite-pilot），保证 install/uninstall 用例封闭 */
  function useEmptyHome(): string {
    const home = mkdtempSync(join(tmpdir(), 'home-'));
    mockHome.current = home;
    return home;
  }

  /** 在临时 home 中写入一套「完整安装」的 Pilot 痕迹：config.json（serviceNamePrefix）+ current 程序文件 */
  function writePilotHome(home: string, serviceName: string): void {
    mkdirSync(join(home, '.loongsuite-pilot'), { recursive: true });
    writeFileSync(
      join(home, '.loongsuite-pilot', 'config.json'),
      JSON.stringify({ serviceNamePrefix: serviceName })
    );
    writeFileSync(join(home, '.loongsuite-pilot', 'current'), '1.0.0\n');
  }

  describe('parseObsOptions', () => {
    it('defaults agentName to the machine hostname when omitted', () => {
      expect(parseObsOptions([])).toEqual({
        help: false,
        subcommand: 'create',
        agentName: hostname(),
        note: undefined,
      });
      expect(parseObsOptions(['add'])).toEqual({
        help: false,
        subcommand: 'create',
        agentName: hostname(),
        note: undefined,
      });
    });

    it('parses a create command with optional note (no --agent)', () => {
      expect(parseObsOptions(['公司机', '--note', '主力开发机'])).toEqual({
        help: false,
        subcommand: 'create',
        agentName: '公司机',
        note: '主力开发机',
      });
    });

    it('accepts "add" as an alias for create', () => {
      expect(parseObsOptions(['add', 'nas-01'])).toEqual({
        help: false,
        subcommand: 'create',
        agentName: 'nas-01',
        note: undefined,
      });
    });

    it('rejects a now-removed --agent option locally', () => {
      const opts = parseObsOptions(['foo', '--agent', 'hermes']);
      expect(opts.subcommand).toBeUndefined();
      expect(opts.error).toContain('不支持的选项');
    });

    it('returns a usage error for refresh without agentId', () => {
      expect(parseObsOptions(['refresh']).error).toContain('agentId');
    });

    it('requires a UUID agentId for refresh', () => {
      expect(parseObsOptions(['refresh', 'abc']).error).toContain('UUID');
      expect(parseObsOptions(['refresh', '123']).error).toContain('UUID');
    });

    it('parses install with a UUID agentId', () => {
      expect(parseObsOptions(['install', '11111111-2222-4333-8444-555555555555'])).toEqual({
        help: false,
        subcommand: 'install',
        agentId: '11111111-2222-4333-8444-555555555555',
      });
    });

    it('rejects install without / non-UUID agentId', () => {
      expect(parseObsOptions(['install']).error).toContain('agentId');
      expect(parseObsOptions(['install', 'abc']).error).toContain('UUID');
    });

    it('rejects reserved subcommand keywords used as agentName', () => {
      // "list" 是子命令，不能创建名为 list 的接入记录
      expect(parseObsOptions(['list', '--note', 'x']).error).toContain('list');
      // "refresh" 同理（add 别名下，refresh 不能作为接入名）
      expect(parseObsOptions(['add', 'refresh']).error).toContain('refresh');
      // "install" 同理
      expect(parseObsOptions(['add', 'install']).error).toContain('install');
      // "uninstall" 同理
      expect(parseObsOptions(['add', 'uninstall']).error).toContain('uninstall');
    });

    it('parses uninstall with optional --purge and rejects positionals', () => {
      expect(parseObsOptions(['uninstall'])).toEqual({
        help: false,
        subcommand: 'uninstall',
        purge: false,
      });
      expect(parseObsOptions(['uninstall', '--purge'])).toEqual({
        help: false,
        subcommand: 'uninstall',
        purge: true,
      });
      expect(parseObsOptions(['uninstall', 'extra']).error).toContain('不接受位置参数');
    });
  });

  it('shows BlueFlare component help without the internal Pilot name', () => {
    showObsHelp();

    const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(output).toContain('BlueFlare 观测组件');
    expect(output).toContain('obs [agentName]');
    expect(output).not.toContain('LoongSuite Pilot');
  });

  describe('runObs', () => {
    it('creates a record and prints serviceName + dual install commands', async () => {
      const home = useEmptyHome();
      vi.mocked(marketProvider.createObservability).mockResolvedValue({
        ok: true,
        data: {
          id: '11111111-2222-4333-8444-555555555555',
          agentName: '公司机',
          serviceName: 'BSM-11111111-2222-3333-4444-555555555555',
          installCommand: CMD,
          installScript: CMD,
        },
      });

      await runObs(['公司机']);

      expect(marketProvider.createObservability).toHaveBeenCalledWith(
        { agentName: '公司机', note: undefined },
        'sk-test'
      );
      expect(process.exitCode).toBeUndefined();
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('BSM-11111111'))).toBe(
        true
      );
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('os=unix'))).toBe(true);
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('os=windows'))).toBe(
        true
      );
      // 本机未安装时提示可直接在本机安装
      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('本机未安装 BlueFlare 观测组件');
      expect(output).toContain('obs install 11111111-2222-4333-8444-555555555555');
      rmSync(home, { recursive: true, force: true });
    });

    it('prints a local-install hint on create when Pilot is already installed', async () => {
      const home = useEmptyHome();
      writePilotHome(home, 'BSM-99999999-2222-3333-4444-555555555555');
      vi.mocked(marketProvider.createObservability).mockResolvedValue({
        ok: true,
        data: {
          id: '11111111-2222-4333-8444-555555555555',
          agentName: '公司机',
          serviceName: 'BSM-11111111-2222-3333-4444-555555555555',
          installCommand: CMD,
          installScript: CMD,
        },
      });

      await runObs(['add', '公司机']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('本机已安装 BlueFlare 观测组件');
      expect(output).toContain('obs install 11111111-2222-4333-8444-555555555555');
      rmSync(home, { recursive: true, force: true });
    });

    it('lists records and prints agentId on every row (no Agent 类型列)', async () => {
      vi.mocked(marketProvider.listObservability).mockResolvedValue({
        ok: true,
        data: [
          {
            id: '33333333-4444-4555-4666-477777777777',
            agentName: 'nas-01',
            note: null,
            serviceName: 'BSM-22222222-2222-3333-4444-555555555555',
            createdAt: '2026-08-21T10:00:00Z',
          },
        ],
      });

      await runObs(['list']);

      expect(marketProvider.listObservability).toHaveBeenCalledWith('sk-test');
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('#33333333'))).toBe(
        true
      );
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('BSM-22222222'))).toBe(
        true
      );
      // 接入为单一 loongsuite：不打印 agentType
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('hermes'))).toBe(false);
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('openclaw'))).toBe(
        false
      );
    });

    it('prints an empty-list hint with exit code 0', async () => {
      vi.mocked(marketProvider.listObservability).mockResolvedValue({ ok: true, data: [] });

      await runObs(['list']);

      expect(process.exitCode).toBeUndefined();
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('暂无'))).toBe(true);
    });

    it('refreshes a token by agentId and prints dual commands', async () => {
      vi.mocked(marketProvider.renewObservability).mockResolvedValue({
        ok: true,
        data: { serviceName: 'BSM-11111111-2222-3333-4444-555555555555', installCommand: CMD },
      });

      await runObs(['refresh', '11111111-2222-4333-8444-555555555555']);

      expect(marketProvider.renewObservability).toHaveBeenCalledWith(
        '11111111-2222-4333-8444-555555555555',
        'sk-test'
      );
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('os=unix'))).toBe(true);
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('os=windows'))).toBe(
        true
      );
      expect(
        logSpy.mock.calls.some((c: unknown[]) =>
          String(c[0]).includes('已生成新的 BlueFlare 观测组件安装链接')
        )
      ).toBe(true);
    });

    it('rejects a reserved-keyword agentName locally without any network call', async () => {
      await runObs(['list', '--note', 'x']);

      expect(process.exitCode).toBe(1);
      expect(marketProvider.createObservability).not.toHaveBeenCalled();
      expect(marketProvider.listObservability).not.toHaveBeenCalled();
      expect(marketProvider.renewObservability).not.toHaveBeenCalled();
    });

    it('shows a usage error and skips the network when refresh lacks agentId', async () => {
      await runObs(['refresh']);

      expect(process.exitCode).toBe(1);
      expect(marketProvider.renewObservability).not.toHaveBeenCalled();
    });

    it('hints at login and exits 1 when no API key is configured', async () => {
      vi.mocked(getApiKey).mockReturnValue(null);

      await runObs(['公司机']);

      expect(process.exitCode).toBe(1);
      expect(marketProvider.createObservability).not.toHaveBeenCalled();
      expect(errorSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('login'))).toBe(true);
      expect(
        errorSpy.mock.calls.some((c: unknown[]) =>
          String(c[0]).includes('再安装 BlueFlare 观测组件')
        )
      ).toBe(true);
    });

    it('adds a login hint on a 401 failure', async () => {
      vi.mocked(marketProvider.createObservability).mockResolvedValue({
        ok: false,
        status: 401,
        message: '未登录',
      });

      await runObs(['公司机']);

      expect(process.exitCode).toBe(1);
      expect(errorSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('401'))).toBe(true);
      expect(errorSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('login'))).toBe(true);
    });

    it('adds a not-found hint when refresh hits a 404', async () => {
      vi.mocked(marketProvider.renewObservability).mockResolvedValue({
        ok: false,
        status: 404,
        message: '记录不存在',
      });

      await runObs(['refresh', '11111111-2222-4333-8444-555555555555']);

      expect(process.exitCode).toBe(1);
      expect(errorSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('记录不存在'))).toBe(
        true
      );
      expect(
        errorSpy.mock.calls.some((c: unknown[]) =>
          String(c[0]).includes('BlueFlare 观测组件安装记录')
        )
      ).toBe(true);
    });

    it('runs the platform install command after confirm (unix host → /bin/sh)', async () => {
      // process.platform 非 win32（测试机即如此）→ detectHostPlatform 返回 'unix'
      const home = useEmptyHome();
      vi.mocked(marketProvider.renewObservability).mockResolvedValue({
        ok: true,
        data: { serviceName: 'BSM-11111111-2222-3333-4444-555555555555', installCommand: CMD },
      });
      vi.mocked(p.confirm).mockResolvedValue(true);
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);
      setImmediate(() => child.emit('exit', 0));

      await runObs(['install', '11111111-2222-4333-8444-555555555555']);

      expect(marketProvider.renewObservability).toHaveBeenCalledWith(
        '11111111-2222-4333-8444-555555555555',
        'sk-test'
      );
      expect(spawn).toHaveBeenCalledWith('/bin/sh', ['-c', CMD.unix], { stdio: 'inherit' });
      expect(process.exitCode).toBeUndefined();
      expect(
        logSpy.mock.calls.some((c: unknown[]) =>
          String(c[0]).includes('BlueFlare 观测组件安装完成')
        )
      ).toBe(true);
      // 本机未安装时不出现二次确认文案
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('本机已安装'))).toBe(
        false
      );
      rmSync(home, { recursive: true, force: true });
    });

    it('skips execution when the user cancels', async () => {
      const home = useEmptyHome();
      vi.mocked(marketProvider.renewObservability).mockResolvedValue({
        ok: true,
        data: { serviceName: 'BSM-11111111-2222-3333-4444-555555555555', installCommand: CMD },
      });
      vi.mocked(p.confirm).mockResolvedValue(false);

      await runObs(['install', '11111111-2222-4333-8444-555555555555']);

      expect(spawn).not.toHaveBeenCalled();
      expect(process.exitCode).toBeUndefined();
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('已取消'))).toBe(true);
      rmSync(home, { recursive: true, force: true });
    });

    it('sets exit code 1 when the install command fails', async () => {
      const home = useEmptyHome();
      vi.mocked(marketProvider.renewObservability).mockResolvedValue({
        ok: true,
        data: { serviceName: 'BSM-11111111-2222-3333-4444-555555555555', installCommand: CMD },
      });
      vi.mocked(p.confirm).mockResolvedValue(true);
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);
      setImmediate(() => child.emit('exit', 1));

      await runObs(['install', '11111111-2222-4333-8444-555555555555']);

      expect(process.exitCode).toBe(1);
      rmSync(home, { recursive: true, force: true });
    });

    it('double-confirms with a local-install warning before reinstalling (same serviceName)', async () => {
      const home = useEmptyHome();
      const localServiceName = 'BSM-11111111-2222-3333-4444-555555555555';
      writePilotHome(home, localServiceName);
      vi.mocked(marketProvider.renewObservability).mockResolvedValue({
        ok: true,
        data: { serviceName: localServiceName, installCommand: CMD },
      });
      vi.mocked(p.confirm).mockResolvedValue(false);

      await runObs(['install', '11111111-2222-4333-8444-555555555555']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('本机已安装 BlueFlare 观测组件');
      expect(output).toContain('覆盖当前配置');
      // 二次确认文案出现，且用户拒绝后不执行
      const confirmArg = vi.mocked(p.confirm).mock.calls[0]?.[0] as { message?: string };
      expect(confirmArg?.message).toMatch(/确定要重新安装/);
      expect(spawn).not.toHaveBeenCalled();
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('已取消'))).toBe(true);
      rmSync(home, { recursive: true, force: true });
    });

    it('warns about serviceNamePrefix switch when local install points elsewhere', async () => {
      const home = useEmptyHome();
      writePilotHome(home, 'BSM-99999999-2222-3333-4444-555555555555');
      vi.mocked(marketProvider.renewObservability).mockResolvedValue({
        ok: true,
        data: { serviceName: 'BSM-11111111-2222-3333-4444-555555555555', installCommand: CMD },
      });
      vi.mocked(p.confirm).mockResolvedValue(false);

      await runObs(['install', '11111111-2222-4333-8444-555555555555']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('改为向新的目标上报数据');
      expect(spawn).not.toHaveBeenCalled();
      rmSync(home, { recursive: true, force: true });
    });
  });

  describe('readLocalPilotServiceName', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'loongsuite-pilot-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('reads serviceNamePrefix from <pilotDir>/config.json', () => {
      writeFileSync(
        join(dir, 'config.json'),
        JSON.stringify({ serviceNamePrefix: 'BSM-11111111-2222-3333-4444-555555555555' })
      );
      expect(readLocalPilotServiceName(dir)).toBe('BSM-11111111-2222-3333-4444-555555555555');
    });

    it('returns null when config is missing, corrupt, or has no serviceNamePrefix', () => {
      expect(readLocalPilotServiceName(dir)).toBeNull();
      writeFileSync(join(dir, 'config.json'), '{oops');
      expect(readLocalPilotServiceName(dir)).toBeNull();
      writeFileSync(join(dir, 'config.json'), JSON.stringify({ serviceNamePrefix: '' }));
      expect(readLocalPilotServiceName(dir)).toBeNull();
    });

    it('defaults to ~/.loongsuite-pilot based on homedir', () => {
      const home = mkdtempSync(join(tmpdir(), 'home-'));
      mockHome.current = home;
      writePilotHome(home, 'BSM-22222222-2222-3333-4444-555555555555');
      expect(readLocalPilotServiceName()).toBe('BSM-22222222-2222-3333-4444-555555555555');
      rmSync(home, { recursive: true, force: true });
    });
  });

  describe('readLocalPilotStatus', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'loongsuite-pilot-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('reports full install when config and binary markers exist', () => {
      writeFileSync(
        join(dir, 'config.json'),
        JSON.stringify({ serviceNamePrefix: 'BSM-11111111-2222-3333-4444-555555555555' })
      );
      writeFileSync(join(dir, 'current'), '1.0.0\n');
      const status = readLocalPilotStatus(dir);
      expect(status.serviceName).toBe('BSM-11111111-2222-3333-4444-555555555555');
      expect(status.hasBinary).toBe(true);
      expect(status.isRunning).toBeNull(); // 无 pid 文件，无法判断
    });

    it('flags residual config when program files are gone (e.g. uninstall kept data)', () => {
      writeFileSync(
        join(dir, 'config.json'),
        JSON.stringify({ serviceNamePrefix: 'BSM-11111111-2222-3333-4444-555555555555' })
      );
      const status = readLocalPilotStatus(dir);
      expect(status.serviceName).toBe('BSM-11111111-2222-3333-4444-555555555555');
      expect(status.hasBinary).toBe(false);
    });

    it('detects a running service via the pid file', () => {
      writeFileSync(join(dir, 'current'), '1.0.0\n');
      writeFileSync(join(dir, 'loongsuite-pilot.pid'), `${process.pid}\n`);
      expect(readLocalPilotStatus(dir).isRunning).toBe(true);
    });

    it('treats a stale or malformed pid file as not running', () => {
      writeFileSync(join(dir, 'loongsuite-pilot.pid'), 'not-a-pid');
      expect(readLocalPilotStatus(dir).isRunning).toBe(false);
    });

    it('returns an all-empty status when the pilot dir does not exist', () => {
      const status = readLocalPilotStatus(join(dir, 'nope'));
      expect(status).toEqual({ serviceName: null, hasBinary: false, isRunning: null });
    });

    it('builds candidates from CLI HOME, Agent HOME env vars, and /opt agent dirs', () => {
      const candidates = getLocalPilotDirCandidates({
        homeDir: '/home/cli',
        env: {
          BLUEAI_OBS_PILOT_DIR: '/custom/pilot',
          LOONGSUITE_PILOT_DATA_DIR: '/runtime/pilot',
          BLUEAI_AGENT_HOME: '/agent/current',
          HERMES_HOME: '/opt/hermes',
          OPENCLAW_HOME: '/opt/openclaw',
        },
        listDirectory: () => ['hermes', 'openclaw', 'unrelated'],
        pathExists: (path) => path !== join('/opt', 'unrelated', '.loongsuite-pilot'),
      });

      expect(candidates).toEqual(
        expect.arrayContaining([
          '/custom/pilot',
          '/runtime/pilot',
          join('/home/cli', '.loongsuite-pilot'),
          join('/agent/current', '.loongsuite-pilot'),
          join('/opt/hermes', '.loongsuite-pilot'),
          join('/opt/openclaw', '.loongsuite-pilot'),
        ])
      );
      expect(candidates).not.toContain(join('/opt/unrelated', '.loongsuite-pilot'));
    });

    it('prefers a complete Agent install over residual config in the CLI HOME', () => {
      const cliHome = mkdtempSync(join(tmpdir(), 'cli-home-'));
      const agentHome = mkdtempSync(join(tmpdir(), 'agent-home-'));
      const cliPilotDir = join(cliHome, '.loongsuite-pilot');
      mkdirSync(cliPilotDir);
      writeFileSync(
        join(cliPilotDir, 'config.json'),
        JSON.stringify({ serviceNamePrefix: 'BSM-99999999-2222-3333-4444-555555555555' })
      );
      writePilotHome(agentHome, 'BSM-11111111-2222-3333-4444-555555555555');

      const resolved = resolveLocalPilotStatus([cliPilotDir, join(agentHome, '.loongsuite-pilot')]);

      expect(resolved.pilotDir).toBe(join(agentHome, '.loongsuite-pilot'));
      expect(resolved.status).toEqual({
        serviceName: 'BSM-11111111-2222-3333-4444-555555555555',
        hasBinary: true,
        isRunning: null,
      });
      rmSync(cliHome, { recursive: true, force: true });
      rmSync(agentHome, { recursive: true, force: true });
    });
  });

  describe('obs list 本机安装检测', () => {
    it('detects an install from the Agent HOME when the CLI process HOME is empty', async () => {
      const cliHome = useEmptyHome();
      const agentHome = mkdtempSync(join(tmpdir(), 'agent-home-'));
      const localServiceName = 'BSM-22222222-2222-3333-4444-555555555555';
      writePilotHome(agentHome, localServiceName);
      process.env.BLUEAI_AGENT_HOME = agentHome;
      vi.mocked(marketProvider.listObservability).mockResolvedValue({
        ok: true,
        data: [
          {
            id: '33333333-4444-4555-4666-477777777777',
            agentName: 'nas-01',
            note: null,
            serviceName: localServiceName,
            createdAt: '2026-08-21T10:00:00Z',
          },
        ],
      });

      await runObs(['list']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('本机已安装');
      expect(output).toContain('#33333333-4444-4555-4666-477777777777');
      expect(output).not.toContain('本机未安装 BlueFlare 观测组件');
      rmSync(cliHome, { recursive: true, force: true });
      rmSync(agentHome, { recursive: true, force: true });
    });

    it('reports local install independently when serviceName differs from every record', async () => {
      const home = useEmptyHome();
      const localServiceName = 'dea161ca-3b3e-42ff-a98f-2219dfcc1a90';
      writePilotHome(home, localServiceName);
      vi.mocked(marketProvider.listObservability).mockResolvedValue({
        ok: true,
        data: [
          {
            id: '8aea30bc-4e36-47bc-aa0e-a6f4bacb4308',
            agentName: '111',
            note: null,
            serviceName: 'BSM-8aea30bc-4e36-47bc-aa0e-a6f4bacb4308',
            createdAt: '2026-08-21T10:00:00Z',
          },
        ],
      });

      await runObs(['list']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain(`本机已安装 BlueFlare 观测组件 (${localServiceName})`);
      expect(output).not.toContain('没有对应的设备安装记录');
      expect(output).not.toContain('✓ 本机已安装');
      rmSync(home, { recursive: true, force: true });
    });

    it('marks the record whose serviceName matches local Pilot config', async () => {
      const home = mkdtempSync(join(tmpdir(), 'home-'));
      mockHome.current = home;
      const localServiceName = 'BSM-22222222-2222-3333-4444-555555555555';
      writePilotHome(home, localServiceName);
      vi.mocked(marketProvider.listObservability).mockResolvedValue({
        ok: true,
        data: [
          {
            id: '33333333-4444-4555-4666-477777777777',
            agentName: 'nas-01',
            note: null,
            serviceName: localServiceName,
            createdAt: '2026-08-21T10:00:00Z',
          },
          {
            id: '44444444-5555-4666-4777-888888888888',
            agentName: 'other-host',
            note: null,
            serviceName: 'BSM-99999999-2222-3333-4444-555555555555',
            createdAt: '2026-08-22T10:00:00Z',
          },
        ],
      });

      await runObs(['list']);

      const marked = logSpy.mock.calls
        .map((c: unknown[]) => String(c[0]))
        .filter((line: string) => line.includes('本机已安装'));
      expect(marked).toHaveLength(1);
      expect(marked[0]).toContain('#33333333');
      // 不匹配的行不携带标记
      expect(marked[0]).not.toContain('#44444444');
      rmSync(home, { recursive: true, force: true });
    });

    it('does not mark installed when only residual config remains, and prints a note', async () => {
      const home = mkdtempSync(join(tmpdir(), 'home-'));
      mockHome.current = home;
      // 只有 config.json，没有程序文件痕迹 → 视为卸载残留，不应打「已安装」标
      const localServiceName = 'BSM-22222222-2222-3333-4444-555555555555';
      mkdirSync(join(home, '.loongsuite-pilot'));
      writeFileSync(
        join(home, '.loongsuite-pilot', 'config.json'),
        JSON.stringify({ serviceNamePrefix: localServiceName })
      );
      vi.mocked(marketProvider.listObservability).mockResolvedValue({
        ok: true,
        data: [
          {
            id: '33333333-4444-4555-4666-477777777777',
            agentName: 'nas-01',
            note: null,
            serviceName: localServiceName,
            createdAt: '2026-08-21T10:00:00Z',
          },
        ],
      });

      await runObs(['list']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).not.toContain('本机已安装');
      expect(output).toContain('BlueFlare 观测组件安装不完整');
      rmSync(home, { recursive: true, force: true });
    });
  });

  describe('obs uninstall', () => {
    it('builds dual-platform uninstall commands with optional purge', () => {
      const plain = buildUninstallCommand(false);
      expect(plain.unix).toContain('installer.sh');
      expect(plain.unix).toContain('uninstall');
      expect(plain.unix).not.toContain('--purge');
      expect(plain.windows).toContain('installer.ps1');
      expect(plain.windows).toContain('uninstall');
      expect(plain.windows).not.toContain('-Purge');

      const purged = buildUninstallCommand(true);
      expect(purged.unix).toContain('uninstall --purge');
      expect(purged.windows).toContain('uninstall -Purge');
    });

    it('skips execution when no local install is detected (no confirm, no spawn)', async () => {
      useEmptyHome();

      await runObs(['uninstall']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('本机未安装 BlueFlare 观测组件');
      expect(output).toContain('无需卸载');
      expect(p.confirm).not.toHaveBeenCalled();
      expect(spawn).not.toHaveBeenCalled();
    });

    it('double-confirms and skips execution when the user declines', async () => {
      const home = useEmptyHome();
      writePilotHome(home, 'BSM-11111111-2222-3333-4444-555555555555');
      vi.mocked(p.confirm).mockResolvedValue(false);

      await runObs(['uninstall']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('本机已安装 BlueFlare 观测组件');
      expect(String(vi.mocked(p.confirm).mock.calls[0]?.[0]?.message)).toContain('本地数据会保留');
      expect(spawn).not.toHaveBeenCalled();
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('已取消'))).toBe(true);
      rmSync(home, { recursive: true, force: true });
    });

    it('runs the uninstall command after confirm (unix host → /bin/sh)', async () => {
      const home = useEmptyHome();
      writePilotHome(home, 'BSM-11111111-2222-3333-4444-555555555555');
      vi.mocked(p.confirm).mockResolvedValue(true);
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);
      setImmediate(() => child.emit('exit', 0));

      await runObs(['uninstall', '--purge']);

      const uninstallCmd = buildUninstallCommand(true);
      expect(spawn).toHaveBeenCalledWith('/bin/sh', ['-c', uninstallCmd.unix], {
        stdio: 'inherit',
      });
      expect(process.exitCode).toBeUndefined();
      expect(
        logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('BlueFlare 观测组件已卸载'))
      ).toBe(true);
      rmSync(home, { recursive: true, force: true });
    });

    it('sets exit code 1 when the uninstall command fails', async () => {
      const home = useEmptyHome();
      writePilotHome(home, 'BSM-11111111-2222-3333-4444-555555555555');
      vi.mocked(p.confirm).mockResolvedValue(true);
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);
      setImmediate(() => child.emit('exit', 1));

      await runObs(['uninstall']);

      expect(process.exitCode).toBe(1);
      rmSync(home, { recursive: true, force: true });
    });

    it('runs uninstall with the detected Agent HOME instead of the CLI HOME', async () => {
      const cliHome = useEmptyHome();
      const agentHome = mkdtempSync(join(tmpdir(), 'agent-home-'));
      writePilotHome(agentHome, 'BSM-11111111-2222-3333-4444-555555555555');
      process.env.BLUEAI_AGENT_HOME = agentHome;
      vi.mocked(p.confirm).mockResolvedValue(true);
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);
      setImmediate(() => child.emit('exit', 0));

      await runObs(['uninstall']);

      expect(spawn).toHaveBeenCalledWith('/bin/sh', ['-c', buildUninstallCommand(false).unix], {
        stdio: 'inherit',
        env: expect.objectContaining({ HOME: agentHome, USERPROFILE: agentHome }),
      });
      rmSync(cliHome, { recursive: true, force: true });
      rmSync(agentHome, { recursive: true, force: true });
    });

    it('still allows cleanup when only residual config remains (no program files)', async () => {
      const home = useEmptyHome();
      mkdirSync(join(home, '.loongsuite-pilot'));
      writeFileSync(
        join(home, '.loongsuite-pilot', 'config.json'),
        JSON.stringify({ serviceNamePrefix: 'BSM-11111111-2222-3333-4444-555555555555' })
      );
      vi.mocked(p.confirm).mockResolvedValue(false);

      await runObs(['uninstall']);

      const output = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('BlueFlare 观测组件安装不完整');
      expect(output).not.toContain('本机已安装 BlueFlare 观测组件');
      // 残留场景仍进入确认与可执行流程
      expect(p.confirm).toHaveBeenCalled();
      expect(spawn).not.toHaveBeenCalled();
      rmSync(home, { recursive: true, force: true });
    });
  });

  describe('createRecordAndInstallPilot', () => {
    it('creates a record (hostname as agentName) and runs the install command', async () => {
      vi.mocked(marketProvider.createObservability).mockResolvedValue({
        ok: true,
        data: {
          id: '11111111-2222-4333-8444-555555555555',
          agentName: 'some-host',
          serviceName: 'BSM-11111111-2222-3333-4444-555555555555',
          installCommand: CMD,
          installScript: CMD,
        },
      });
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);
      setImmediate(() => child.emit('exit', 0));

      const ok = await createRecordAndInstallPilot('sk-test');

      expect(marketProvider.createObservability).toHaveBeenCalledWith(
        expect.objectContaining({ note: expect.stringContaining('自动创建') }),
        'sk-test'
      );
      expect(spawn).toHaveBeenCalledWith('/bin/sh', ['-c', CMD.unix], { stdio: 'inherit' });
      expect(ok).toBe(true);
      expect(process.exitCode).toBeUndefined();
      expect(
        logSpy.mock.calls.some((c: unknown[]) =>
          String(c[0]).includes('BlueFlare 观测组件安装完成')
        )
      ).toBe(true);
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('serviceName'))).toBe(
        false
      );
    });

    it('uses the detected Agent HOME when repairing a local install', async () => {
      const cliHome = useEmptyHome();
      const agentHome = mkdtempSync(join(tmpdir(), 'agent-home-'));
      mkdirSync(join(agentHome, '.loongsuite-pilot'), { recursive: true });
      writeFileSync(
        join(agentHome, '.loongsuite-pilot', 'config.json'),
        JSON.stringify({ serviceNamePrefix: 'dea161ca-3b3e-42ff-a98f-2219dfcc1a90' })
      );
      process.env.BLUEAI_AGENT_HOME = agentHome;
      vi.mocked(marketProvider.createObservability).mockResolvedValue({
        ok: true,
        data: {
          id: '11111111-2222-4333-8444-555555555555',
          agentName: 'some-host',
          serviceName: 'BSM-11111111-2222-3333-4444-555555555555',
          installCommand: CMD,
          installScript: CMD,
        },
      });
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);
      setImmediate(() => child.emit('exit', 0));

      const ok = await createRecordAndInstallPilot('sk-test');

      expect(ok).toBe(true);
      expect(spawn).toHaveBeenCalledWith('/bin/sh', ['-c', CMD.unix], {
        stdio: 'inherit',
        env: expect.objectContaining({ HOME: agentHome, USERPROFILE: agentHome }),
      });
      rmSync(cliHome, { recursive: true, force: true });
      rmSync(agentHome, { recursive: true, force: true });
    });

    it('returns false and hints refresh when the install command fails', async () => {
      vi.mocked(marketProvider.createObservability).mockResolvedValue({
        ok: true,
        data: {
          id: '11111111-2222-4333-8444-555555555555',
          agentName: 'some-host',
          serviceName: 'BSM-11111111-2222-3333-4444-555555555555',
          installCommand: CMD,
          installScript: CMD,
        },
      });
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);
      setImmediate(() => child.emit('exit', 1));

      const ok = await createRecordAndInstallPilot('sk-test');

      expect(ok).toBe(false);
      expect(process.exitCode).toBe(1);
      const output = errorSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(output).toContain('BlueFlare 观测组件安装失败');
      expect(output).toContain('如已失效');
      expect(output).toContain('obs refresh');
    });

    it('returns false when the create API fails', async () => {
      vi.mocked(marketProvider.createObservability).mockResolvedValue({
        ok: false,
        status: 401,
        message: '未登录',
      });
      const child = new EventEmitter();
      vi.mocked(spawn).mockReturnValue(child as never);

      const ok = await createRecordAndInstallPilot('sk-test');

      expect(ok).toBe(false);
      expect(spawn).not.toHaveBeenCalled();
    });
  });

  describe('detectHostPlatform / pickPlatformCommand', () => {
    it('detectHostPlatform 返回 "unix"（测试机非 win32）', () => {
      // 兜底：即便测试机未来迁移到 Windows CI，也保证 unix 分支有断言
      expect(detectHostPlatform()).toBe('unix');
    });

    it('pickPlatformCommand 按 unix 检测结果返回 cmd.unix（显式断言，防平台漂移）', () => {
      expect(pickPlatformCommand(CMD)).toBe(CMD.unix);
    });
  });

  describe('obs skills / status / retry 子命令', () => {
    it('rejects skills/status/retry as reserved agentName under obs add', () => {
      for (const kw of ['skills', 'status', 'retry']) {
        expect(parseObsOptions(['add', kw]).error).toContain('子命令关键字');
      }
    });

    it('parses obs skills, status, and retry options', () => {
      expect(
        parseObsOptions(['skills', '--search', 'demo', '--status', 'FAILED', '--json'])
      ).toEqual({
        help: false,
        subcommand: 'skills',
        search: 'demo',
        statusFilter: 'FAILED',
        json: true,
        apiKey: undefined,
      });
      expect(
        parseObsOptions(['status', 'my-skill', '--version', '1.2.0', '--detail', '--json'])
      ).toEqual({
        help: false,
        subcommand: 'status',
        skillName: 'my-skill',
        version: '1.2.0',
        detail: true,
        json: true,
        apiKey: undefined,
      });
      expect(
        parseObsOptions([
          'retry',
          'my-skill',
          '--version',
          '1.2.0',
          '--wait',
          '--wait-timeout',
          '60',
        ])
      ).toEqual({
        help: false,
        subcommand: 'retry',
        skillName: 'my-skill',
        version: '1.2.0',
        wait: true,
        waitTimeout: 60,
        apiKey: undefined,
      });
      expect(parseObsOptions(['status']).error).toContain('缺少 Skill 名称');
      expect(parseObsOptions(['retry']).error).toContain('缺少 Skill 名称');
    });

    it('runs obs skills and supports --json output', async () => {
      const payload = {
        list: [
          {
            id: 's1',
            name: 'my-skill',
            displayName: '我的技能',
            version: '1.0.0',
            currentVersion: '1.0.0',
            draftVersion: null,
            collectEnabled: true,
            updatedAt: '2026-12-28T00:00:00Z',
            latestCandidateStatus: 'SUCCESS',
            versions: [],
          },
        ],
        pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
      };
      vi.mocked(marketProvider.listObsSkills).mockResolvedValue({ ok: true, data: payload });

      await runObs(['skills', '--search', 'my', '--status', 'SUCCESS', '--json']);

      expect(marketProvider.listObsSkills).toHaveBeenCalledWith(
        { page: 1, pageSize: 100, search: 'my', status: 'SUCCESS' },
        'sk-test'
      );
      const parsed = JSON.parse(String(logSpy.mock.calls[0]?.[0]));
      expect(parsed.list[0].name).toBe('my-skill');
    });

    it('runs obs status with statusOnly=1 by default and statusOnly=false with --detail', async () => {
      vi.mocked(marketProvider.resolveMine).mockResolvedValue({
        ok: true,
        data: { id: 's1', name: 'my-skill', currentVersion: '1.0.0', authorId: 'u1' },
      });
      vi.mocked(marketProvider.getObsPreview).mockResolvedValue({
        ok: true,
        data: {
          status: 'SUCCESS',
          activeStatus: 'SUCCESS',
          latestAttemptStatus: 'SUCCESS',
          usingLastGood: false,
          note: null,
          summary: '已埋点',
          rewrites: [{}],
          items: [{ title: '节点 1' }],
        },
      });

      await runObs(['status', 'my-skill']);
      expect(marketProvider.getObsPreview).toHaveBeenLastCalledWith(
        { skillId: 's1', version: '1.0.0', statusOnly: true },
        'sk-test'
      );

      logSpy.mockClear();
      await runObs(['status', 'my-skill', '--version', '1.1.0', '--detail']);
      expect(marketProvider.getObsPreview).toHaveBeenLastCalledWith(
        { skillId: 's1', version: '1.1.0', statusOnly: false },
        'sk-test'
      );
      const out = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
      expect(out).toContain('已埋点');
      expect(out).toContain('改写数量: 1');
    });

    it('runs obs retry with --wait and handles missing version / 409 conflict', async () => {
      vi.mocked(marketProvider.resolveMine).mockResolvedValueOnce({
        ok: true,
        data: { id: 's1', name: 'my-skill', currentVersion: '', authorId: 'u1' },
      });
      await runObs(['retry', 'my-skill']);
      expect(process.exitCode).toBe(1);
      expect(marketProvider.retryObsTransform).not.toHaveBeenCalled();

      process.exitCode = undefined;
      vi.mocked(marketProvider.resolveMine).mockResolvedValueOnce({
        ok: true,
        data: { id: 's1', name: 'my-skill', currentVersion: '1.0.0', authorId: 'u1' },
      });
      vi.mocked(marketProvider.retryObsTransform).mockResolvedValueOnce({
        ok: false,
        status: 409,
        message: '任务正在运行',
      });
      await runObs(['retry', 'my-skill']);
      expect(process.exitCode).toBe(1);
      expect(
        errorSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('排队或运行中'))
      ).toBe(true);

      process.exitCode = undefined;
      vi.mocked(marketProvider.resolveMine).mockResolvedValueOnce({
        ok: true,
        data: { id: 's1', name: 'my-skill', currentVersion: '1.0.0', authorId: 'u1' },
      });
      vi.mocked(marketProvider.retryObsTransform).mockResolvedValueOnce({
        ok: true,
        data: { triggered: true },
      });
      vi.mocked(marketProvider.getObsPreview).mockResolvedValueOnce({
        ok: true,
        data: {
          status: 'SIGNATURE_ONLY',
          activeStatus: 'SIGNATURE_ONLY',
          latestAttemptStatus: 'SIGNATURE_ONLY',
          usingLastGood: false,
          note: null,
        },
      });
      await runObs(['retry', 'my-skill', '--wait']);
      expect(process.exitCode).toBeUndefined();
      expect(logSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('仅签名'))).toBe(true);
    });
  });
});
