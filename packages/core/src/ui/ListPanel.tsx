import { useEffect, useRef, useState } from 'react';
import type { KindFilter, ListLayout } from '../types';
import { ClipCard } from './ClipCard';
import { EmptyState } from './EmptyState';
import { shouldShowFirstRun } from './firstRun';
import { cardPropsFor, type ListBodyProps } from './listBody';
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
          className="flex motion-safe:animate-pulse items-start gap-snug rounded-card border border-line bg-surface p-snug"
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
  items, kind, q, selectedIds, loading, layout = 'list', onLoadMore, hasAnyItems = true, ...row
}: Omit<ListBodyProps, 'term'> & {
  kind: KindFilter;
  q: string;
  loading: boolean;
  layout?: ListLayout;
  onLoadMore: () => void;
  hasAnyItems?: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);

  const current = selectedIds[0];
  useEffect(() => {
    const list = scrollRef.current;
    if (!list) return;
    const target = list.querySelector<HTMLElement>('[data-current]');
    if (target) target.scrollIntoView({ block: 'nearest' });
    else list.scrollTo({ top: 0 });
  }, [current, kind, q, layout]);

  const showSkeleton = items.length === 0 && loading;
  const bodyProps: ListBodyProps = { items, selectedIds, term: q, now, ...row };
  const card = cardPropsFor(bodyProps);

  return (
    <div
      ref={scrollRef}
      aria-label="剪贴板记录"
      role="region"
      aria-busy={loading}
      className="cc-scroll min-h-0 min-w-0 flex-1 overflow-y-auto px-snug py-tight"
      style={{ scrollPaddingTop: layout === 'timeline' || layout === 'source' ? 32 : 8 }}
      onScroll={(event) => {
        const el = event.currentTarget;
        const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (distanceToBottom < LOAD_MORE_THRESHOLD_PX) onLoadMore();
      }}
    >
      {showSkeleton ? (
        <ListSkeleton />
      ) : items.length === 0 ? (
        <EmptyState kind={kind} q={q} showFirstRun={shouldShowFirstRun(kind, q, hasAnyItems)} />
      ) : (
        <>
          {layout === 'timeline' ? (
            <TimelineList {...bodyProps} />
          ) : layout === 'masonry' ? (
            <MasonryList {...bodyProps} />
          ) : layout === 'source' ? (
            <SourceGroupList {...bodyProps} />
          ) : (
            <div className="flex flex-col gap-[4px]">
              {items.map((item) => (
                <ClipCard key={item.id} {...card(item)} />
              ))}
            </div>
          )}
          {loading ? (
            <p className="py-snug text-center text-[11px] text-ink-3">正在加载更多…</p>
          ) : null}
        </>
      )}
    </div>
  );
}
