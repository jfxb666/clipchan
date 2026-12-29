import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PasteStackBar } from './PasteStackBar';
import {
  canAdvanceStack,
  formatQueuePreview,
  stackBarOwnsKey,
  stackCountLabel,
  stackOrderLabel,
  toggleStackOrder,
} from './pasteStackBarLogic';

describe('队列操作', () => {
  it('仅隔离原生按钮激活键', () => {
    expect(stackBarOwnsKey('Enter')).toBe(true);
    expect(stackBarOwnsKey(' ')).toBe(true);
    expect(stackBarOwnsKey('ArrowDown')).toBe(false);
    expect(stackBarOwnsKey('Escape')).toBe(false);
  });

  it('展示可用条数，空队与进行中不允许推进', () => {
    expect(stackCountLabel(12)).toBe('剩余 12 条');
    expect(canAdvanceStack(1)).toBe(true);
    expect(canAdvanceStack(12, true)).toBe(false);
    for (const count of [0, -1, NaN, Infinity, 0.5]) {
      expect(stackCountLabel(count)).toBe('剩余 0 条');
      expect(canAdvanceStack(count)).toBe(false);
    }
  });

  it('双向切换并展示当前顺序', () => {
    expect(stackOrderLabel('fifo')).toBe('顺序 FIFO');
    expect(stackOrderLabel(toggleStackOrder('fifo'))).toBe('逆序 LIFO');
    expect(toggleStackOrder('lifo')).toBe('fifo');
  });
});

describe('formatQueuePreview', () => {
  it('去首尾空白并将连续换行、制表符压为一个空格', () => {
    expect(formatQueuePreview(' \t 第一行 \r\n第二行  三 ')).toBe('第一行 第二行 三');
    expect(formatQueuePreview('  \n ')).toBe('');
  });

  it('省略号计入可见字符上限，只有超长才截断', () => {
    expect(formatQueuePreview('下一条', 3)).toBe('下一条');
    expect(formatQueuePreview('下一条', 2)).toBe('下…');
    expect(formatQueuePreview('下一条', 1)).toBe('…');
    expect(formatQueuePreview('下', 1)).toBe('下');
    expect(formatQueuePreview('下', 0)).toBe('');
    expect(formatQueuePreview('下', -2)).toBe('');
    expect(formatQueuePreview('下', NaN)).toBe('');
    expect(formatQueuePreview('字'.repeat(80))).toBe('字'.repeat(47) + '…');
  });

  it('不拆分组合字母、代理对或连接符序列', () => {
    expect(formatQueuePreview('e\u0301📎', 2)).toBe('e\u0301📎');
    expect(formatQueuePreview('👩‍💻写字', 2)).toBe('👩‍💻…');
  });
});

describe('队列条静态输出', () => {
  const render = (count: number, busy = false) => renderToStaticMarkup(createElement(PasteStackBar, {
    count, busy, order: 'fifo', nextPreview: '测试\n摘要',
    onOrderChange() {}, onPasteNext() {}, onSkip() {}, onClear() {},
  }));

  it('空队隐藏旧预览，仍可退出', () => {
    const html = render(0);
    expect(html).toContain('选择记录加入队列');
    expect(html).not.toContain('测试');
    expect(html.match(/ disabled=/g)).toHaveLength(2);
  });

  it('有内容时显示下一条，忙碌时锁住所有队列变更', () => {
    expect(render(3)).toContain('下一条 · 测试 摘要');
    expect(render(3)).not.toContain(' disabled=');
    expect(render(3, true).match(/ disabled=/g)).toHaveLength(4);
  });
});
