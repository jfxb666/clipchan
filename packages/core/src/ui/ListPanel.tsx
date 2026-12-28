import { useEffect, useImperativeHandle, useRef, type RefObject } from 'react';
import type { ClipItemDTO, KindFilter, ListLayout } from '../types';
import { ClipCard } from './ClipCard';
import { EmptyState } from './EmptyState';
import { shouldShowFirstRun } from './firstRun';
import type { ListBodyProps } from './listBody';
import { MasonryList } from './MasonryList';
import { SourceGroupList } from './SourceGroupList';
import { TimelineList } from './TimelineList';

/** 触底阈值：滚动位置距底小于该值时拉下一页（spec §6.3 / §8.1）。 */
export const LOAD_MORE_THRESHOLD_PX = 200;

/** 骨架条数量：够填满一屏即可，多画只是浪费。 */
export const LIST_SKELETON_ROWS = 4;

/**
 * 首屏骨架。store 的 load() 一进来就 set({loading:true})，此时 items 还是空数组 ——
 * 直接渲染 EmptyState 会先闪一下「还没有记录」，等数据回来又跳成列表（冷启动闪烁）。
 */
function ListSkeleton() {
  return (
    <div className="flex flex-col gap-tight" aria-hidden>
      {Array.from({ length: LIST_SKELETON_ROWS }, (_, index) => (
        <div
          key={index}
          className="flex animate-pulse items-start gap-snug rounded-card border border-line bg-surface p-snug"
        >
          <div className="h-4 w-8 shrink-0 rounded-[4px] bg-surface-2" />
          <div className="min-w-0 flex-1">
            <div className="h-3 w-3/4 rounded-[4px] bg-surface-2" />
            <div className="mt-tight h-3 w-1/3 rounded-[4px] bg-surface-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * 卡片列表（spec §6.3）：8px 间距，滚到底自动拉下一页。
 * 长列表靠每张卡片的 content-visibility 裁剪，不用虚拟滚动库。
 *
 * v0.4.0：list 视图内部多了三种排列方式（时间轴 / 瀑布流 / 按来源分组）。
 * ★ 布局只换「同一批 items 怎么排」，滚动容器与触底分页三种布局共用。
 */
export function ListPanel({
  items,
  kind,
  q,
  selectedIds,
  loading,
  searchPending = false,
  searchError = null,
  onRetrySearch,
  layout = 'list',
  onSelect,
  onPaste,
  onTogglePin,
  onHover,
  onOptimize,
  onLoadMore,
  onContextMenu,
  onDragStart,
  hasAnyItems = true,
  listRef,
  filterKey,
  hasOrgFilter = false,
  onClearFilters,
}: {
  items: ClipItemDTO[];
  kind: KindFilter;
  q: string;
  selectedIds: string[];
  loading: boolean;
  /** 搜索条件已变、等待新结果（含防抖期间）：旧行只作弱化展示，不可选中或提交。 */
  searchPending?: boolean;
  /** 当前搜索首屏失败原因；非空时展示重试入口。 */
  searchError?: string | null;
  onRetrySearch?: () => void;
  /** 布局模式（v0.4.0）；缺省 'list'，这样 App 未接线时行为不变。 */
  layout?: ListLayout;
  onSelect: (id: string, opts?: { multi?: boolean }) => void;
  onPaste: (id: string) => void;
  onTogglePin: (id: string) => void;
  onHover?: (id: string | null) => void;
  /** 打开优化面板并带出全文（计划 Task 7 Step 6）。 */
  onOptimize?: (id: string) => void;
  onLoadMore: () => void;
  /** 右键菜单入口；未传则卡片不响应右键。 */
  onContextMenu?: (id: string, x: number, y: number) => void;
  /** 拖出到外部应用（v0.6.0）；未传则卡片不可拖。 */
  onDragStart?: (id: string) => void;
  /**
   * 库里到底有没有记录（不是当前筛选后的条数）。
   * ★ 默认 true：没接线时宁可不显示首次引导，也不要对着一个有记录的库喊「去复制点什么」。
   */
  hasAnyItems?: boolean;
  /** 预览关闭后可聚焦原滚动容器。 */
  listRef?: RefObject<HTMLDivElement | null>;
  /** 包含标签和文件夹条件的稳定标识。 */
  filterKey?: string;
  hasOrgFilter?: boolean;
  onClearFilters?: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(listRef, () => scrollRef.current, []);

  // 只在筛选或布局变化时回顶，分页、选中和预览回焦保留原位置。
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [filterKey, kind, q, layout]);

  const showSkeleton = items.length === 0 && (loading || searchPending) && searchError === null;
  const bodyProps: ListBodyProps = {
    items,
    selectedIds,
    term: q,
    onSelect,
    onPaste,
    onTogglePin,
    onHover,
    onOptimize,
    onContextMenu,
    onDragStart,
  };

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label="剪贴板历史列表"
      tabIndex={-1}
      className="cc-scroll min-h-0 flex-1 scroll-py-micro overflow-y-auto px-base py-tight focus-visible:outline-offset-[-2px]"
      onScroll={(event) => {
        if (searchPending || searchError !== null) return;
        const el = event.currentTarget;
        const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (distanceToBottom < LOAD_MORE_THRESHOLD_PX) onLoadMore();
      }}
    >
      {searchError !== null ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-snug px-base py-comfortable text-center"
        >
          <p className="text-[12px] text-danger">{searchError || '未能刷新结果'}</p>
          {onRetrySearch ? (
            <button
              type="button"
              onClick={onRetrySearch}
              className="rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2 hover:text-ink"
            >
              重试
            </button>
          ) : null}
        </div>
      ) : showSkeleton ? (
        <ListSkeleton />
      ) : items.length === 0 ? (
        <EmptyState
          kind={kind}
          q={q}
          hasOrgFilter={hasOrgFilter}
          onClearFilters={onClearFilters}
          showFirstRun={shouldShowFirstRun(kind, q, hasAnyItems, hasOrgFilter)}
        />
      ) : (
        <>
          {searchPending ? (
            <p role="status" className="pb-tight text-center text-[11px] text-ink-3">
              正在搜索…
            </p>
          ) : null}
          <div
            aria-busy={searchPending || undefined}
            className={searchPending ? 'pointer-events-none opacity-60 transition-opacity' : undefined}
          >
            {layout === 'timeline' ? (
              <TimelineList {...bodyProps} />
            ) : layout === 'masonry' ? (
              <MasonryList {...bodyProps} />
            ) : layout === 'source' ? (
              <SourceGroupList {...bodyProps} />
            ) : (
              <div className="flex flex-col gap-tight">
                {items.map((item) => (
                  <ClipCard
                    key={item.id}
                    item={item}
                    selected={selectedIds.includes(item.id)}
                    term={q}
                    onSelect={onSelect}
                    onPaste={onPaste}
                    onTogglePin={onTogglePin}
                    onHover={onHover}
                    onOptimize={onOptimize}
                    onContextMenu={onContextMenu}
                    onDragStart={onDragStart}
                  />
                ))}
              </div>
            )}
          </div>
          {loading && !searchPending ? (
            <p className="py-snug text-center text-[11px] text-ink-3">正在加载更多…</p>
          ) : null}
        </>
      )}
    </div>
  );
}
