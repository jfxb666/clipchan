export type StackBarOrder = 'fifo' | 'lifo';

export function stackCountLabel(count: number): string {
  const remaining = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  return '剩余 ' + remaining + ' 条';
}

export function stackOrderLabel(order: StackBarOrder): string {
  return order === 'fifo' ? '顺序 FIFO' : '逆序 LIFO';
}

export function toggleStackOrder(order: StackBarOrder): StackBarOrder {
  return order === 'fifo' ? 'lifo' : 'fifo';
}

const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' });

/** 将多行摘要压成一行。上限含省略号，保留组合字符与 emoji 序列。 */
export function formatQueuePreview(text: string, maxLen = 48): string {
  if (!Number.isFinite(maxLen) || maxLen < 1) return '';
  const limit = Math.floor(maxLen);
  const line = text.replace(/\s+/gu, ' ').trim();
  if (line.length <= limit) return line;
  let count = 0;
  let last = 0;
  for (const { index } of graphemes.segment(line)) {
    if (count === limit) return line.slice(0, last) + '…';
    last = index;
    count++;
  }
  return line;
}

export function canAdvanceStack(count: number, busy = false): boolean {
  return Number.isFinite(count) && count >= 1 && !busy;
}

/** 队列按钮的原生激活键不能再次触发工作台快捷键。 */
export function stackBarOwnsKey(key: string): boolean {
  return key === 'Enter' || key === ' ';
}
