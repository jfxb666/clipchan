import type { ClipItemDTO, Kind } from '../types';
import { guessLanguage, highlightToHtml, HIGHLIGHT_MAX_CHARS } from './codeHighlight';
import { editTextActions } from './textEdit';
import { formatClock } from './util';

/** 展示契约。每种识别结果独立可选，不触发识别、外链请求或平台调用。 */
export interface InspectorSmartMeta {
  color?: { hex: string; rgbLabel: string; hslLabel: string; alpha?: number };
  json?: { rootType: string; itemCount: number };
  timestamp?: { unit: string; ms: number; iso: string; local: string };
  url?: {
    protocol: string;
    host: string;
    pathname: string;
    params: readonly (readonly [string, string] | { key: string; value: string })[];
  };
  base64?: { decoded: string };
  stats?: { chars: number; lines: number; words: number };
}

export interface InspectorTransformPreview {
  id: string;
  label: string;
  output: string;
  ok: boolean;
  error?: string;
}

export function inspectorSource(item: Pick<ClipItemDTO, 'sourceApp' | 'source'>): string {
  const name = item.sourceApp?.trim().split(/[\\/]/).at(-1)?.replace(/\.exe$/i, '').trim();
  return name || (item.source === 'merge' ? '合并记录' : '剪贴板');
}

export function inspectorTime(ms: number): string {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return '时间未知';
  const pad = (n: number) => String(n).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') + ' ' + formatClock(ms);
}

export function inspectorMetrics(
  item: Pick<ClipItemDTO, 'kind' | 'width' | 'height' | 'sizeLabel' | 'fileCount'>,
  fullText: string,
  stats?: InspectorSmartMeta['stats'],
): string {
  if (item.kind === 'image') {
    const dimensions = item.width && item.height ? item.width + ' × ' + item.height : '图片';
    return [dimensions, item.sizeLabel].filter(Boolean).join(' · ');
  }
  if (item.kind === 'files') {
    const count = item.fileCount == null ? '文件' : item.fileCount + ' 个文件';
    return [count, item.sizeLabel].filter(Boolean).join(' · ');
  }
  if (stats) return stats.chars + ' 字 · ' + stats.lines + ' 行';
  // 按 Unicode 码点计数，CRLF 记一次换行，不为长文本创建逐行副本。
  let chars = 0;
  let lines = fullText ? 1 : 0;
  let previous = '';
  for (const char of fullText) {
    chars++;
    if (char === '\r' || (char === '\n' && previous !== '\r')) lines++;
    previous = char;
  }
  return chars + ' 字 · ' + lines + ' 行';
}

/** 色块仅接收标准十六进制颜色。已有内嵌透明度时不重复叠加 alpha。 */
export function inspectorSwatch({ hex, alpha }: NonNullable<InspectorSmartMeta['color']>): string | null {
  const color = hex.trim();
  if (!/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(color)) return null;
  if (color.length === 5 || color.length === 9 || alpha == null || !Number.isFinite(alpha)) return color;
  const rgb = color.length === 4 ? color.replace(/[\da-f]/gi, '$&$&') : color;
  const opacity = Math.min(1, Math.max(0, alpha));
  return rgb + Math.round(opacity * 255).toString(16).padStart(2, '0');
}

export function inspectorUrl({ protocol, host, pathname, params }: NonNullable<InspectorSmartMeta['url']>) {
  return {
    address: protocol.replace(/:?(?:\/\/)?$/, '') + '://' + host + pathname,
    params: params.map((pair) => 'key' in pair ? pair : { key: pair[0], value: pair[1] }),
  };
}

export function inspectorJsonLabel({ rootType, itemCount }: NonNullable<InspectorSmartMeta['json']>): string {
  if (rootType === 'array') return '数组 · ' + itemCount + ' 个元素';
  if (rootType === 'object') return '对象 · ' + itemCount + ' 个字段';
  return rootType + ' · ' + itemCount + ' 项';
}

export function inspectorTimestampLabel(unit: string): string {
  if (unit === 'seconds' || unit === 's') return '时间戳 · 秒';
  if (unit === 'ms') return '时间戳 · 毫秒';
  return '时间戳 · ' + unit;
}

/** 高清图加载失败后仅尝试未失败的缩略图，避免两张坏图反复切换。 */
export function inspectorImageSource(full: string | undefined, thumb: string | undefined, failed: readonly string[]) {
  return [full, thumb].find((url) => url && !failed.includes(url));
}

export function inspectorHighlight(kind: Kind, text: string, isJson = false): string | null {
  if (!text || text.length > HIGHLIGHT_MAX_CHARS || (kind !== 'code' && !isJson)) return null;
  return highlightToHtml(text, isJson ? 'json' : guessLanguage(text) ?? 'javascript');
}

export function inspectorContent(kind: Kind, loading: boolean, editing: boolean) {
  if (loading) return 'loading';
  if (kind === 'image' || kind === 'files') return kind;
  return editing ? 'editing' : 'text';
}

export function canUseTransform(preview: InspectorTransformPreview): boolean {
  return preview.ok && preview.output.length > 0;
}

export function inspectorKey(event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  repeat?: boolean;
}, target: 'editor' | 'button' | 'pane', draft: string | null) {
  if (event.isComposing || event.keyCode === 229 || event.repeat || event.altKey) return 'none';
  const ctrl = event.ctrlKey || event.metaKey;
  if (draft !== null) {
    if (event.key === 'Escape') return 'cancel';
    if (ctrl && !event.shiftKey && event.key === 'Enter' && editTextActions(draft).canPaste) return 'pasteEdited';
    return 'none';
  }
  if (target === 'editor') return 'none';
  if (ctrl && !event.shiftKey && event.key.toLowerCase() === 't') return 'pin';
  if (target === 'button') return 'none';
  if (ctrl && event.shiftKey && event.key === 'Enter') return 'plain';
  if (ctrl || event.shiftKey) return 'none';
  if (event.key === ' ') return 'close';
  if (event.key === 'Enter') return 'paste';
  return 'none';
}
