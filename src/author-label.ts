import { parseOwnerRepo } from './source-parser.ts';

/**
 * 能推导作者的最小 lock 条目形状（全局 lock 与本地 lock 共用）。
 */
export interface AuthorSourceEntry {
  source: string;
  sourceType: string;
  /** 市场安装时落盘的作者姓名 */
  authorName?: string;
  /** 市场技能作者 ID（不透明用户 ID） */
  authorId?: string;
}

export interface AuthorLabel {
  /**
   * 展示用作者：市场技能取作者姓名；GitHub 技能回退为仓库所有者；
   * 无法推导（本地/COS/旧版市场条目等）时为 null。
   */
  author: string | null;
  /** 市场作者 ID；仅市场技能且已知时返回，供需要精确定位的场景使用 */
  authorId?: string;
}

/**
 * 由 lock 条目推导展示用作者。
 *
 * `authorName` 缺失的两类原因不同，处理方式也不同：
 * - GitHub 技能本来就没有作者姓名字段，用 `owner/repo` 的 owner 兜底；
 * - 旧版市场安装（市场尚未返回作者姓名）无法离线补全，只能留空，重装后由 `authorName` 填充。
 */
export function resolveAuthorLabel(entry?: AuthorSourceEntry): AuthorLabel {
  if (!entry) return { author: null };

  const { authorId, sourceType } = entry;
  const authorName = entry.authorName?.trim() ?? '';
  if (authorName) {
    return { author: authorName, ...(authorId ? { authorId } : {}) };
  }

  if (sourceType === 'github') {
    const owner = parseOwnerRepo(entry.source)?.owner ?? '';
    if (owner) return { author: owner };
  }

  return { author: null, ...(authorId ? { authorId } : {}) };
}
