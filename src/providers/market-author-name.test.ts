import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../auth.ts', () => ({
  getApiKey: vi.fn(() => 'sk-author-name'),
}));

import { MarketProvider } from './market.ts';

/** 构造 /api/skill/install 的成功响应信封 */
function stubInstallResponse(extra: Record<string, unknown>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: 'SUCCESS',
            data: {
              name: 'demo-skill',
              description: 'desc',
              content: '# demo-skill',
              installName: 'demo-skill',
              sourceUrl: 'https://market',
              version: '1.0.0',
              files: { 'SKILL.md': '# demo-skill' },
              skillFolderHash: 'hash',
              observabilityEnabled: false,
              ...extra,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    )
  );
}

describe('MarketProvider author name', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('把安装响应的 authorName 带到 MarketSkill', async () => {
    stubInstallResponse({ authorName: '李阳' });

    const result = await new MarketProvider().installById('skill-1');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.authorName).toBe('李阳');
    expect(result.data.skillId).toBe('skill-1');
  });

  it('旧版市场不返回 authorName 时字段缺失，不影响安装结果', async () => {
    stubInstallResponse({});

    const result = await new MarketProvider().installById('skill-1');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.authorName).toBeUndefined();
    expect(result.data.files.get('SKILL.md')).toBe('# demo-skill');
  });
});
