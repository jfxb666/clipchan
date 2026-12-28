import { describe, expect, it } from 'vitest';
import type { ClipItemDTO } from '../types';
import { itemIdAtVisibleIndex, visibleOrderIds } from './visibleOrder';

// 1、2 置顶，2 和 9 同属上一天。来源和日期分组都会改变原始列表的顺序。
const items: ClipItemDTO[] = Array.from({ length: 9 }, (_, index) => {
  const n = index + 1;
  return {
    id: String(n),
    kind: 'text',
    preview: String(n),
    pinned: n <= 2,
    createdAt: new Date(2026, 9, n === 2 || n === 9 ? 19 : 20, 18 - index).getTime(),
    source: 'capture',
    sourceApp: [1, 7, 9].includes(n) ? 'Code.exe' : 'chrome.exe',
  };
});

describe('可见顺序与数字速贴', () => {
  it('按来源分组后，编号 2 对应同来源的记录 7', () => {
    expect(visibleOrderIds(items, 'source')).toEqual(['1', '7', '9', '2', '3', '4', '5', '6', '8']);
    expect(itemIdAtVisibleIndex(items, 'source', 2)).toBe('7');
    expect(items[1]?.id).toBe('2');
  });

  it('时间轴按日期首次出现的顺序分组，组内保持列表顺序', () => {
    expect(visibleOrderIds(items, 'timeline')).toEqual(['1', '3', '4', '5', '6', '7', '8', '2', '9']);
    expect(itemIdAtVisibleIndex(items, 'timeline', 2)).toBe('3');
  });

  it('普通列表保持原顺序，首尾编号都能查找', () => {
    expect(visibleOrderIds(items, 'list')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(itemIdAtVisibleIndex(items, 'list', 1)).toBe('1');
    expect(itemIdAtVisibleIndex(items, 'list', 9)).toBe('9');
  });

  it('瀑布流不分配编号', () => {
    expect(visibleOrderIds(items, 'masonry')).toBeNull();
    expect(itemIdAtVisibleIndex(items, 'masonry', 1)).toBeNull();
  });

  it('空列表没有可查找的编号', () => {
    expect(visibleOrderIds([], 'list')).toEqual([]);
    expect(itemIdAtVisibleIndex([], 'list', 1)).toBeNull();
  });

  it.each([0, -1, 1.5, NaN, Infinity, 10])('非法或越界编号 %s 返回 null', (index) => {
    expect(itemIdAtVisibleIndex(items, 'source', index)).toBeNull();
  });
});
