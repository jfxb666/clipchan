/**
 * 全文 / 大图查看器的纯逻辑：决定打开哪一种浮层、标题叫什么。
 * preview 是可选的：调用方通常传完整条目，但只传 kind 也必须能判定。
 */

import type { ClipItemDTO } from '../types';

const PREVIEW_LINE_LIMIT = 300;

/** 只收集可见行，计数时不为超长代码的其余每行创建字符串。末尾换行保留空行。 */
export function splitCodeLines(text: string, maxLines = PREVIEW_LINE_LIMIT) {
  const limit = Number.isFinite(maxLines) ? Math.max(0, Math.floor(maxLines)) : PREVIEW_LINE_LIMIT;
  const lines: string[] = [];
  let totalLines = 0;
  if (text.length > 0) {
    let start = 0;
    const separator = /\r\n?|\n/g;
    let match: RegExpExecArray | null;
    while ((match = separator.exec(text)) !== null) {
      if (totalLines < limit) lines.push(text.slice(start, match.index));
      totalLines++;
      start = separator.lastIndex;
    }
    if (totalLines < limit) lines.push(text.slice(start));
    totalLines++;
  }
  return { lines, totalLines, truncated: totalLines > lines.length };
}

/** 取到原文后传入实际展示的文本。摘要计数不能冒充原文长度，图片和文件不数字符。 */
export function inspectorMetaLabel(item: ClipItemDTO | null | undefined, text?: string): string {
  if (!item) return '';
  const size = item.sizeLabel?.trim();
  if (item.kind === 'image') {
    const { width = 0, height = 0 } = item;
    const dimensions = width > 0 && height > 0 && Number.isSafeInteger(width) && Number.isSafeInteger(height)
      ? width + ' × ' + height
      : '';
    return [dimensions, size].filter(Boolean).join(' · ') || '图片';
  }
  if (item.kind === 'files') {
    const count = item.fileCount;
    const label = count !== undefined && Number.isSafeInteger(count) && count >= 0 ? count + ' 个文件' : '文件';
    return [label, size].filter(Boolean).join(' · ');
  }
  // 按 Unicode 码点计数，避免将代理对（如 emoji）算成两个字。
  let length = 0;
  for (const _char of text ?? item.preview) length++;
  return (text === undefined && item.truncated ? '摘要 ' : '') + length + ' 字';
}

/** 桌面端的图片协议与移动端的内联图片。链接缓存里的外部地址不得当作图片加载。 */
export function localImageUrl(url?: string): string | undefined {
  const value = url?.trim();
  return value && /^(?:clipchan(?:-img)?:\/\/(?:image|thumb)\/|data:image\/|blob:)/i.test(value)
    ? value
    : undefined;
}

export type ViewerKind = 'image' | 'text' | 'none';

export interface ViewerSource {
  kind: string;
  thumbUrl?: string;
  truncated?: boolean;
  preview?: string;
}

/** 图片 → image；非图片且有可见内容 → text；其余 none。 */
export function viewerKindOf(item: ViewerSource | null | undefined): ViewerKind {
  if (!item) return 'none';
  if (item.kind === 'image') return 'image';
  const preview = typeof item.preview === 'string' ? item.preview.trim() : '';
  return preview.length > 0 ? 'text' : 'none';
}

export function viewerTitleOf(item: { kind: string; preview: string } | null | undefined): string {
  if (!item) return '';
  return item.kind === 'image' ? '图片' : '全文';
}

/** Space 只预览当前结果中的单条记录。文件的摘要只是描述，不能当作全文。 */
export function previewTargetId(items: ClipItemDTO[], selectedIds: string[]): string | null {
  if (selectedIds.length !== 1) return null;
  const item = items.find((it) => it.id === selectedIds[0]);
  if (!item || item.kind === 'files' || viewerKindOf(item) === 'none') return null;
  return item.id;
}

/** 同一条记录也可能快速关闭再打开，必须同时核对请求序号。 */
export function isCurrentViewerRequest(
  current: { id: string; requestId: number } | null,
  id: string,
  requestId: number,
): boolean {
  return current !== null && current.id === id && current.requestId === requestId;
}

export type ViewerContentState = 'loading' | 'image' | 'unavailable' | 'full' | 'partial';

/** 仅 full 允许全文操作。显式 kind 优先，兼容只传 imageUrl 的旧调用方。 */
export function viewerContentState({
  kind,
  loading,
  imageUrl,
  failedUrl,
  partial,
}: {
  kind?: 'text' | 'image';
  loading?: boolean;
  imageUrl?: string;
  failedUrl?: string | null;
  partial?: boolean;
}): ViewerContentState {
  if (loading) return 'loading';
  if (kind === 'image' || (kind === undefined && imageUrl !== undefined)) {
    return imageUrl?.trim() && failedUrl !== imageUrl ? 'image' : 'unavailable';
  }
  return partial ? 'partial' : 'full';
}
