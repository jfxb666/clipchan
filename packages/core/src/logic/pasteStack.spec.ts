import { describe, expect, it } from 'vitest';
import {
  clearPasteStack, createPasteStack, enqueueItems, peekNextItem, popNextItem, removeQueueItem, toggleStackOrder,
} from './pasteStack';

describe('顺序粘贴队列', () => {
  it('空队列不激活，空批次、空白 id 和取空均不产生进度', () => {
    const empty = createPasteStack();
    expect(empty).toEqual({ active: false, order: 'fifo', queue: [], totalQueued: 0 });
    expect(peekNextItem(empty)).toBeNull();
    expect(popNextItem(empty)).toEqual({ nextId: null, state: empty });
    expect(enqueueItems(empty, [])).toEqual(empty);
    expect(enqueueItems(empty, ['', '  '])).toEqual(empty);
  });

  it('同批与跨批都按首次入队顺序去重，既有项不挪位', () => {
    const ids = ['b', 'a', 'b'];
    const first = enqueueItems(createPasteStack(), ids);
    const second = enqueueItems(first, ['a', 'c', 'b', 'c', 'd']);
    expect(ids).toEqual(['b', 'a', 'b']);
    expect(first.queue).toEqual(['b', 'a']);
    expect(second).toEqual({ active: true, order: 'fifo', queue: ['b', 'a', 'c', 'd'], totalQueued: 4 });
    expect(enqueueItems(second, ['d', 'a'])).toEqual(second);
  });

  it.each(['fifo', 'lifo'] as const)('%s 多次预读不消费，最后一次出队即停用并保留累计数', (order) => {
    let state = enqueueItems(createPasteStack(order), ['a', 'b', 'c']);
    const expected = order === 'fifo' ? ['a', 'b', 'c'] : ['c', 'b', 'a'];
    for (const id of expected) {
      expect(state.active).toBe(true);
      expect(peekNextItem(state)).toBe(id);
      expect(peekNextItem(state)).toBe(id);
      const popped = popNextItem(state);
      expect(popped.nextId).toBe(id);
      expect(state.queue).toContain(id);
      state = popped.state;
    }
    expect(state).toEqual({ active: false, order, queue: [], totalQueued: 3 });
    expect(popNextItem(state).nextId).toBeNull();
  });

  it.each(['fifo', 'lifo'] as const)('%s 连续切换两次后严格还原状态和完整取出顺序', (order) => {
    const initial = enqueueItems(createPasteStack(order), ['a', 'b', 'c', 'd']);
    const original = removeQueueItem(initial, 'b');
    const reversed = toggleStackOrder(original);
    expect(reversed.order).toBe(order === 'fifo' ? 'lifo' : 'fifo');
    let restored = toggleStackOrder(reversed);
    expect(restored).toStrictEqual(original);
    expect(restored).toStrictEqual({ active: true, order, queue: ['a', 'c', 'd'], totalQueued: 4 });
    for (const expected of order === 'fifo' ? ['a', 'c', 'd'] : ['d', 'c', 'a']) {
      expect(peekNextItem(restored)).toBe(expected);
      const popped = popNextItem(restored);
      expect(popped.nextId).toBe(expected);
      restored = popped.state;
    }
    expect(restored).toStrictEqual({ active: false, order, queue: [], totalQueued: 4 });
  });

  it('中途切换方向只换取出端，追加记录仍放末尾', () => {
    const original = enqueueItems(createPasteStack(), ['a', 'b', 'c']);
    Object.freeze(original.queue);
    Object.freeze(original);
    const reversed = toggleStackOrder(original);
    expect(reversed.order).toBe('lifo');
    expect(reversed.queue).toEqual(['a', 'b', 'c']);
    expect(peekNextItem(reversed)).toBe('c');
    const appended = enqueueItems(reversed, ['d']);
    expect(peekNextItem(appended)).toBe('d');
    expect(peekNextItem(toggleStackOrder(appended))).toBe('a');
    expect(original.order).toBe('fifo');
  });

  it('移除末项也会停用，取过或移除的记录可再次入队并计数', () => {
    const initial = enqueueItems(createPasteStack('lifo'), ['a', 'b']);
    expect(removeQueueItem(initial, 'missing')).toEqual(initial);
    const afterPop = popNextItem(initial).state;
    const empty = removeQueueItem(afterPop, 'a');
    expect(afterPop.queue).toEqual(['a']);
    expect(empty).toEqual({ active: false, order: 'lifo', queue: [], totalQueued: 2 });
    expect(enqueueItems(empty, ['b', 'a'])).toEqual({
      active: true, order: 'lifo', queue: ['b', 'a'], totalQueued: 4,
    });
  });

  it('显式清空恢复 FIFO 和零计数，每次返回独立空数组', () => {
    expect(clearPasteStack()).toEqual(createPasteStack());
    expect(clearPasteStack().queue).not.toBe(clearPasteStack().queue);
  });
});
