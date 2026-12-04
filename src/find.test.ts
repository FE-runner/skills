import { describe, it, expect, vi, afterEach } from 'vitest';
import { searchSkillsAPI } from './find.ts';

/** 构造市场搜索接口的响应信封 */
function mockSearchResponse(skills: Record<string, unknown>[]): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ code: 'SUCCESS', message: 'ok', data: { skills } }),
    }))
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('searchSkillsAPI', () => {
  it('把市场返回的作者姓名映射到结果', async () => {
    mockSearchResponse([
      {
        id: 'skill-1',
        name: 'demo',
        displayName: '演示技能',
        installs: 12,
        source: '',
        scope: 'public',
        authorId: 'u1',
        authorName: '李阳',
        description: '示例',
      },
    ]);

    const [skill] = await searchSkillsAPI('demo');

    expect(skill?.authorName).toBe('李阳');
    expect(skill?.authorId).toBe('u1');
  });

  it('旧版市场不返回 authorName 时为 undefined，不影响其它字段', async () => {
    mockSearchResponse([
      {
        id: 'skill-2',
        name: 'legacy',
        installs: 1,
        source: 'owner/repo',
      },
    ]);

    const [skill] = await searchSkillsAPI('legacy');

    expect(skill?.authorName).toBeUndefined();
    expect(skill?.source).toBe('owner/repo');
    expect(skill?.displayName).toBe('legacy');
  });
});
