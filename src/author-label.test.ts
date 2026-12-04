import { describe, it, expect } from 'vitest';
import { resolveAuthorLabel } from './author-label.ts';

describe('resolveAuthorLabel', () => {
  it('返回市场安装落盘的作者姓名', () => {
    const label = resolveAuthorLabel({
      source: 'market/u1/demo',
      sourceType: 'market',
      authorId: 'u1',
      authorName: '李阳',
    });

    expect(label.author).toBe('李阳');
    expect(label.authorId).toBe('u1');
  });

  it('GitHub 技能回退为仓库所有者，且不带 authorId', () => {
    const label = resolveAuthorLabel({
      source: 'vercel-labs/agent-skills',
      sourceType: 'github',
    });

    expect(label.author).toBe('vercel-labs');
    expect(label.authorId).toBeUndefined();
  });

  it('旧版市场条目无姓名时留空但保留 authorId', () => {
    const label = resolveAuthorLabel({
      source: 'market/u1/demo',
      sourceType: 'market',
      authorId: 'u1',
    });

    expect(label.author).toBeNull();
    expect(label.authorId).toBe('u1');
  });

  it('姓名只有空白字符时按缺失处理', () => {
    const label = resolveAuthorLabel({
      source: 'market/u1/demo',
      sourceType: 'market',
      authorName: '   ',
    });

    expect(label.author).toBeNull();
  });

  it('无法推导来源（本地/COS）时返回 null', () => {
    expect(resolveAuthorLabel({ source: './local-skill', sourceType: 'local' }).author).toBeNull();
    expect(resolveAuthorLabel(undefined).author).toBeNull();
  });
});
