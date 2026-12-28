import type { ClipItemDTO, ListLayout } from '../types';
import { groupBySource } from './sourceGroups';
import { groupByDay } from './timeline';

/** 按列表实际渲染顺序返回记录 ID。瀑布流没有唯一的线性顺序，不分配速贴编号。 */
export function visibleOrderIds(items: ClipItemDTO[], layout: ListLayout): string[] | null {
  if (layout === 'masonry') return null;
  if (layout === 'list') return items.map((item) => item.id);
  const groups = layout === 'timeline' ? groupByDay(items) : groupBySource(items);
  return groups.flatMap((group) => group.items.map((item) => item.id));
}

/** 从 1 开始查找可见编号对应的记录。编号无效或布局不支持编号时返回 null。 */
export function itemIdAtVisibleIndex(
  items: ClipItemDTO[],
  layout: ListLayout,
  oneBasedIndex: number,
): string | null {
  if (!Number.isInteger(oneBasedIndex) || oneBasedIndex < 1 || oneBasedIndex > items.length) return null;
  return visibleOrderIds(items, layout)?.[oneBasedIndex - 1] ?? null;
}
