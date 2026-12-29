import type { ClipItemDTO } from '../types';
import type { ClipCardProps } from './ClipCard';

/** 四种布局共用同一套行事件。数字键以原始列表位置为准，不随分组重新编号。 */
export interface ListBodyProps extends Omit<ClipCardProps, 'item' | 'selected' | 'current' | 'shortcutIndex'> {
  items: ClipItemDTO[];
  selectedIds: string[];
  term: string;
}

export function cardPropsFor({ items, selectedIds, ...shared }: ListBodyProps) {
  const selected = new Set(selectedIds);
  const shortcuts = new Map(items.slice(0, 9).map((item, index) => [item.id, index + 1]));
  return (item: ClipItemDTO): ClipCardProps => ({
    ...shared,
    item,
    selected: selected.has(item.id),
    current: selectedIds[0] === item.id,
    shortcutIndex: shortcuts.get(item.id),
  });
}
