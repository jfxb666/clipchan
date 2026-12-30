import { ChevronRight, ImageIcon, Star } from 'lucide-react';
import { useRef, type KeyboardEvent } from 'react';
import type { ClipItemDTO } from '../types';
import { SearchBar } from './SearchBar';
import { TypeBadge } from './TypeBadge';
import { cn, formatTime } from './util';
import { WIDGET_ROW_HEIGHT } from './widgetFit';

/**
 * 小组件形态（spec §6.4 / §6.6）。
 *
 * 与主面板是**同一个 BrowserWindow 换形态**（spec §6.6）：
 * 这里只是把内容换成紧凑版 —— 搜索框 + 最近 10 条 + 「查看全部记录」，
 * 侧栏收起、卡片压扁。React 状态（搜索词、选中项）与主面板共享同一个 store，
 * 所以来回切形态不会丢状态（验收 13）。
 */
export const WIDGET_PREVIEW_COUNT = 10;

/** 只取前 N 条（抽成纯函数是为了能单测，组件本身不需要 DOM 测试）。 */
export function visibleWidgetItems<T>(items: T[], count: number = WIDGET_PREVIEW_COUNT): T[] {
  if (!Number.isFinite(count) || count <= 0) return [];
  return items.slice(0, Math.floor(count));
}

/** 小组件里的一行（比主面板卡片更扁：单行预览 + 小徽章）。 */
function WidgetRow({
  item,
  selected,
  onSelect,
  onPaste,
  onTogglePin,
  rowRef,
}: {
  item: ClipItemDTO;
  selected: boolean;
  onSelect: (id: string) => void;
  onPaste: (id: string) => void;
  onTogglePin: (id: string) => void;
  rowRef?: (element: HTMLDivElement | null) => void;
}) {
  return (
    <div
      ref={rowRef}
      onClick={() => onSelect(item.id)}
      onDoubleClick={() => onPaste(item.id)}
      title="单击选中 · 双击粘贴"
      style={{ height: WIDGET_ROW_HEIGHT }}
      className={cn(
        'group flex min-w-0 cursor-default items-center gap-tight rounded-[10px] border pl-tight pr-micro shadow-card motion-safe:transition-colors',
        selected
          ? 'border-primary bg-primary-soft group-focus-visible/list:ring-2 group-focus-visible/list:ring-primary-soft'
          : 'border-line bg-surface hover:border-line-strong',
      )}
    >
      {item.kind === 'image' ? (
        <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-surface-2 text-ink-3">
          {item.thumbUrl ? (
            <img src={item.thumbUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImageIcon size={13} aria-hidden />
          )}
        </div>
      ) : (
        <TypeBadge kind={item.kind} className="shrink-0 scale-90" />
      )}

      <p className="min-w-0 flex-1 truncate text-[12px] leading-[1.5] text-ink">{item.preview}</p>

      <button
        type="button"
        title={item.pinned ? '取消收藏' : '收藏（Ctrl+D）'}
        aria-label="收藏"
        aria-pressed={item.pinned}
        onClick={(event) => {
          event.stopPropagation();
          onTogglePin(item.id);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-primary-soft focus-visible:outline-offset-[-1px] motion-safe:transition-colors',
          item.pinned
            ? 'bg-primary-soft text-primary'
            : 'text-ink-3 group-hover:text-primary',
        )}
      >
        <Star size={13} fill={item.pinned ? 'currentColor' : 'none'} aria-hidden />
      </button>
    </div>
  );
}

/**
 * 高度与 widgetFit.ts 保持一致。搜索走与主面板相同的 setQuery（120ms 防抖）。
 */
export function WidgetView({
  items,
  q,
  selectedIds,
  onSelect,
  onPaste,
  onTogglePin,
  onSearch,
  onShowAll,
  className,
}: {
  items: ClipItemDTO[];
  q: string;
  selectedIds: string[];
  onSelect: (id: string) => void;
  onPaste: (id: string) => void;
  onTogglePin: (id: string) => void;
  onSearch: (value: string) => void;
  onShowAll: () => void;
  className?: string;
}) {
  const visible = visibleWidgetItems(items);
  const hasMore = items.length > visible.length;
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  const selectedVisibleIndex = () => visible.findIndex((item) => selectedIds.includes(item.id));
  const focusRow = (id: string) => {
    rowRefs.current.get(id)?.scrollIntoView?.({ block: 'nearest' });
  };

  const handleSearchArrowDown = () => {
    const first = visible[0];
    if (!first) return;
    if (selectedVisibleIndex() < 0) onSelect(first.id);
    listRef.current?.focus();
  };

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const target = event.target as HTMLElement | null;
    if (
      target?.tagName === 'INPUT' ||
      target?.tagName === 'TEXTAREA' ||
      target?.isContentEditable === true
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.activeElement !== listRef.current) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (visible.length === 0) return;

      const currentIndex = selectedVisibleIndex();
      if (event.key === 'ArrowUp' && currentIndex === 0) {
        searchRef.current?.focus();
        return;
      }
      const nextIndex =
        currentIndex < 0
          ? event.key === 'ArrowDown'
            ? 0
            : visible.length - 1
          : event.key === 'ArrowDown'
            ? Math.min(visible.length - 1, currentIndex + 1)
            : Math.max(0, currentIndex - 1);
      const next = visible[nextIndex];
      if (!next) return;
      if (next.id !== visible[currentIndex]?.id) onSelect(next.id);
      focusRow(next.id);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const selected = visible[selectedVisibleIndex()];
      if (selected) onPaste(selected.id);
    }
  };

  return (
    <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col bg-bg', className)}>
      <div className="shrink-0 px-snug pt-snug">
        <SearchBar
          ref={searchRef}
          value={q}
          onChange={onSearch}
          onArrowDown={handleSearchArrowDown}
          placeholder="搜索…"
        />
      </div>

      {/*
        ★ 不再用 flex-1：窗口高度已按内容自适应（见 widgetFit.ts），
          列表再撑满剩余空间就会重新出现「下面一大片空白」（用户反馈）。
          这里让它按内容高度自然生长，超出窗口时自己滚动。
      */}
      <div
        ref={listRef}
        tabIndex={-1}
        onKeyDown={handleListKeyDown}
        className={cn(
          'cc-scroll group/list min-h-0 scroll-py-tight overflow-y-auto px-snug py-tight outline-none',
          visible.length === 0 && 'mt-auto',
        )}
      >
        {visible.length === 0 ? (
          <p className="rounded-button border border-line bg-surface px-tight py-base text-center text-[12px] text-ink-2 shadow-card">
            {q ? '没有匹配的记录' : '还没有记录'}
          </p>
        ) : (
          <div className="flex flex-col gap-[4px]">
            {visible.map((item) => (
              <WidgetRow
                key={item.id}
                item={item}
                selected={selectedIds.includes(item.id)}
                onSelect={onSelect}
                onPaste={onPaste}
                onTogglePin={onTogglePin}
                rowRef={(element) => {
                  if (element) rowRefs.current.set(item.id, element);
                  else rowRefs.current.delete(item.id);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* 条数提示放在固定状态条中，不额外占用第十行的高度。 */}
      <div className="mt-auto flex h-[30px] shrink-0 items-center gap-tight border-t border-line bg-surface pl-snug pr-tight text-[11px] text-ink-3">
        <span className={cn('tabular-nums', hasMore && 'hidden min-[320px]:inline')}>
          {formatTime(items[0]?.createdAt ?? Date.now())}
        </span>
        {hasMore ? (
          <span>仅显示最近 {WIDGET_PREVIEW_COUNT} 条</span>
        ) : null}
        <button
          type="button"
          onClick={onShowAll}
          className="cc-no-drag ml-auto flex h-6 shrink-0 items-center gap-[2px] rounded-full px-[6px] font-medium text-primary hover:bg-primary-soft focus-visible:outline-offset-0 motion-safe:transition-colors"
        >
          查看全部记录
          <ChevronRight size={12} aria-hidden />
        </button>
      </div>
    </div>
  );
}
