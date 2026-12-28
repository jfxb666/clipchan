/**
 * 全文 / 大图查看器的纯逻辑：决定打开哪一种浮层、标题叫什么。
 * preview 是可选的：调用方通常传完整条目，但只传 kind 也必须能判定。
 */

import type { ClipItemDTO } from '../types';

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
