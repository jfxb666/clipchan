/** 队列只保存记录 id，实际投递成功后再由调用方提交出队。 */
export type PasteStackOrder = 'fifo' | 'lifo';

export interface PasteStackState {
  active: boolean;
  order: PasteStackOrder;
  /** 始终按入队时间排列，切换方向只改变取出端。 */
  queue: string[];
  /** 从上次清空起累计的实际入队次数，移除和出队均不回减。 */
  totalQueued: number;
}

export function createPasteStack(order: PasteStackOrder = 'fifo'): PasteStackState {
  return { active: false, order, queue: [], totalQueued: 0 };
}

export function enqueueItems(state: PasteStackState, ids: string[]): PasteStackState {
  const queued = new Set(state.queue);
  for (const id of ids) {
    if (id.trim()) queued.add(id);
  }
  const added = queued.size - state.queue.length;
  if (!added) return state;
  return { ...state, active: true, queue: [...queued], totalQueued: state.totalQueued + added };
}

export function removeQueueItem(state: PasteStackState, id: string): PasteStackState {
  const queue = state.queue.filter((entry) => entry !== id);
  if (queue.length === state.queue.length) return state;
  return { ...state, queue, active: queue.length > 0 };
}

export function toggleStackOrder(state: PasteStackState): PasteStackState {
  return { ...state, order: state.order === 'fifo' ? 'lifo' : 'fifo' };
}

export function peekNextItem(state: PasteStackState): string | null {
  return state.queue.at(state.order === 'fifo' ? 0 : -1) ?? null;
}

export function popNextItem(state: PasteStackState): { nextId: string | null; state: PasteStackState } {
  const nextId = peekNextItem(state);
  if (nextId === null) return { nextId, state };
  const queue = state.order === 'fifo' ? state.queue.slice(1) : state.queue.slice(0, -1);
  return { nextId, state: { ...state, queue, active: queue.length > 0 } };
}

export function clearPasteStack(): PasteStackState {
  return createPasteStack();
}
