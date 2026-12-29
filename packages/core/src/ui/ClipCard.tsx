import { Fragment, memo, useEffect, useMemo, useState } from 'react';
import { ImageIcon, Sparkles, SquareArrowOutUpRight, Star } from 'lucide-react';
import type { ClipItemDTO, UiDensity } from '../types';
import { detectSmartMeta } from '../logic/smartDetect';
import { inspectorSource, inspectorSwatch, inspectorTime } from './inspectorLogic';
import { useClipStore } from '../state/store';
import { TypeBadge } from './TypeBadge';
import { guessLanguage, highlightToHtml, shouldHighlight } from './codeHighlight';
import { highlightSegments } from './highlight';
import { cn, formatTime } from './util';

/** 搜索命中片段：用 accent-soft 底衬，暗色主题下同一个变量会自己变深。 */
const HIT_CLASS = 'rounded-button bg-accent-soft text-ink';

/**
 * 列表卡片（spec §6.3 / §6.5）。
 * 交互铁律：**单击 = 选中，双击 = 粘贴**（单击即粘贴误触率太高）。
 * Ctrl / Shift + 单击 = 多选（供 Ctrl+M 拼接）。
 *
 * 长列表裁剪用 CSS content-visibility，不引虚拟滚动库（spec §8.1）。
 */
export interface ClipCardProps {
  item: ClipItemDTO;
  selected: boolean;
  current?: boolean;
  density?: UiDensity;
  now?: number;
  /** 瀑布流窄列将操作移至下一行，避免挤掉正文。 */
  stacked?: boolean;
  shortcutIndex?: number;
  onPinToScreen?: (id: string) => void;
  /** 当前搜索词：命中的片段加底衬，空串表示不高亮。 */
  term?: string;
  onSelect: (id: string, opts?: { multi?: boolean }) => void;
  onPaste: (id: string) => void;
  onTogglePin: (id: string) => void;
  onHover?: (id: string | null) => void;
  /** 打开优化面板并带出全文；未传则不渲染「优化」按钮。 */
  onOptimize?: (id: string) => void;
  /** 右键菜单入口：回调里带出屏幕坐标，菜单由上层定位。 */
  onContextMenu?: (id: string, x: number, y: number) => void;
  /** 拖出到外部应用（v0.6.0）：传入才让卡片可拖，不传则与旧版一致。 */
  onDragStart?: (id: string) => void;
}

function timeLabel(timestamp: number, now: number): string {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return minutes + ' 分钟前';
  return formatTime(timestamp, now);
}

export const ClipCard = memo(function ClipCard({
  item, selected, current = selected, term = '', density = 'compact', shortcutIndex, stacked, now = Date.now(),
  onSelect, onPaste, onTogglePin, onHover, onOptimize, onPinToScreen, onContextMenu, onDragStart,
}: ClipCardProps) {
  const { id, kind, preview } = item;
  const compact = density !== 'comfortable';
  const textItem = kind !== 'image' && kind !== 'files';
  const canDrag = !!onDragStart && !textItem;
  const flashEvent = useClipStore((s) => (s.flashId === id ? s.flashSeq : 0));
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    if (!flashEvent) return;
    setFlash(flashEvent);
    const timer = setTimeout(() => setFlash(0), 450);
    return () => clearTimeout(timer);
  }, [flashEvent]);

  // 列表只分析短预览，检查器另取全文。搜索命中高亮优先于代码语法色。
  const meta = useMemo(() => detectSmartMeta(preview, kind), [kind, preview]);
  const semantic = meta.json ? 'JSON' : meta.timestamp ? '时间戳' : meta.base64 ? 'Base64' : '';
  const swatch = meta.color && inspectorSwatch(meta.color);
  const segments = useMemo(() => highlightSegments(preview, term), [preview, term]);
  const html = useMemo(() => shouldHighlight(kind, preview, term)
    ? highlightToHtml(preview, guessLanguage(preview) ?? 'javascript') : null, [kind, preview, term]);
  const tool = 'cc-control shrink-0 bg-transparent px-[4px] text-ink-2 hover:bg-surface hover:text-ink';
  return (
    <div
      data-clip-id={id}
      data-current={current || undefined}
      aria-current={current || undefined}
      onClick={(event) => {
        const multi = event.ctrlKey || event.metaKey || event.shiftKey;
        onSelect(id, multi ? { multi: true } : undefined);
      }}
      onDoubleClick={() => onPaste(id)}
      draggable={canDrag}
      onDragStart={(event) => {
        event.preventDefault();
        if (canDrag) onDragStart(id);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu?.(id, event.clientX, event.clientY);
      }}
      onMouseEnter={() => onHover?.(id)}
      onMouseLeave={() => onHover?.(null)}
      title={canDrag ? '单击选中 · 双击粘贴 · 可拖到其它程序' : '单击选中 · 双击粘贴'}
      className={cn(
        'group relative flex min-w-0 flex-wrap cursor-default items-center gap-tight rounded-card border px-snug',
        compact ? 'py-tight' : 'py-snug',
        flash && flashEvent === flash ? 'cc-flash' : '',
        selected ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:border-line-strong',
      )}
      style={{ contentVisibility: 'auto', containIntrinsicSize: compact ? 'auto 33px' : 'auto 54px' }}
    >
      {selected && <span aria-hidden className="absolute left-0 w-[3px] rounded-full bg-primary" style={{ top: 6, bottom: 6 }} />}
      {shortcutIndex && shortcutIndex >= 1 && shortcutIndex <= 9 ? (
        <kbd className="cc-keycap shrink-0" title={'按 ' + shortcutIndex + ' 快速粘贴'}>{shortcutIndex}</kbd>
      ) : null}
      {kind === 'image' ? (
        <div className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-button bg-surface-2 text-ink-2',
          compact ? 'h-8 w-8' : 'h-[48px] w-[48px]')}>
          {item.thumbUrl ? (
            <img loading="lazy" draggable={false} src={item.thumbUrl} alt="图片" className="h-full w-full object-cover" />
          ) : <ImageIcon size={18} aria-hidden />}
        </div>
      ) : <TypeBadge kind={kind} />}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-[4px]">
          {swatch && (
            <span className="cc-swatch h-4 w-4 shrink-0 overflow-hidden rounded-[4px] border border-line" title={meta.color?.rgbLabel}>
              <span className="block h-full w-full" style={{ backgroundColor: swatch }} />
            </span>
          )}
          {semantic && (
            <span className="shrink-0 rounded-full bg-surface-2 px-[6px] text-[11px] font-semibold leading-[16px] text-ink">
              {semantic}
            </span>
          )}
          <p className={cn(
            'm-0 min-w-0 text-[13px] leading-[18px] text-ink',
            compact ? 'truncate' : 'line-clamp-2 break-all',
            kind === 'code' && 'font-mono',
          )}>
            {html !== null ? <span className="cc-hljs" dangerouslySetInnerHTML={{ __html: html }} /> :
              segments.map((segment, index) => segment.hit
                ? <mark key={index} className={HIT_CLASS}>{segment.text}</mark>
                : <Fragment key={index}>{segment.text}</Fragment>)}
          </p>
        </div>
        <div className={cn('flex min-w-0 items-center gap-[4px] text-[11px] leading-[15px]', selected ? 'text-ink' : 'text-ink-2')}>
          <span className="truncate" title={inspectorSource(item)}>{inspectorSource(item)}</span>
          <time className="shrink-0" title={inspectorTime(item.createdAt)}>· {timeLabel(item.createdAt, now)}</time>
          {item.sizeLabel && <span className="truncate">· {item.sizeLabel}</span>}
          {item.urlPreview && <span className="truncate" title={item.urlPreview.title || item.urlPreview.url}>· {item.urlPreview.domain}</span>}
          {item.truncated && <span className="shrink-0">· 已截断</span>}
        </div>
      </div>
      <div
        className={cn('flex shrink-0 items-center rounded-button group-hover:bg-surface-2 max-[520px]:w-full max-[520px]:justify-end',
          stacked && 'w-full justify-end', selected && 'bg-surface')}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {onPinToScreen && (
          <button type="button" className={tool} title="贴图置顶（Ctrl+T）" aria-label="贴图置顶" onClick={() => onPinToScreen(id)}>
            <SquareArrowOutUpRight size={14} aria-hidden />
          </button>
        )}
        <button
          type="button"
          title={item.pinned ? '取消收藏（Ctrl+D）' : '收藏（Ctrl+D）'}
          aria-label={item.pinned ? '取消收藏' : '收藏'}
          aria-pressed={item.pinned}
          onClick={() => onTogglePin(id)}
          className={cn(tool, item.pinned && 'text-warm-ink')}
        >
          <Star size={14} fill={item.pinned ? 'currentColor' : 'none'} aria-hidden />
        </button>
        {textItem && onOptimize && (
          <button type="button" className={tool} title="优化提示词" aria-label="优化提示词" onClick={() => onOptimize(id)}>
            <Sparkles size={14} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
});
