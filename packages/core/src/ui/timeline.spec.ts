/**
 * 时间轴分组纯逻辑单测（不渲染 TimelineList.tsx：仓库没有 jsdom）。
 * 全部时间戳都用本地时区构造，因为 dayKeyOf / dayLabelOf 走的就是本地日历。
 */
import { describe, expect, it, vi } from 'vitest';
import type { ClipItemDTO } from '../types';
import { dayKeyOf, dayLabelOf, formatCardAge, groupByDay, subscribeCardClock } from './timeline';

/** 固定「现在」：2026-10-20 15:30（本地时区），避免用例随真实时间飘。 */
const NOW = new Date(2026, 9, 20, 15, 30, 0).getTime();

/** 本地时区造时间戳：月份从 1 开始，便于对照「M月D日」。 */
function at(year: number, month: number, day: number, hour = 12): number {
  return new Date(year, month - 1, day, hour, 0, 0).getTime();
}

function dto(patch: Partial<ClipItemDTO> & { id: string }): ClipItemDTO {
  return { kind: 'text', preview: '', createdAt: 0, pinned: false, source: 'capture', ...patch };
}

describe('formatCardAge', () => {
  it.each([
    [0, '刚刚'],
    [59_000, '刚刚'],
    [59_999, '刚刚'],
    [60_000, '1 分钟前'],
    [119_999, '1 分钟前'],
    [59 * 60_000, '59 分钟前'],
    [60 * 60_000 - 1, '59 分钟前'],
    [60 * 60_000, '14:30'],
  ] as const)('过去 %i 毫秒显示「%s」', (elapsed, label) => {
    expect(formatCardAge(NOW - elapsed, NOW)).toBe(label);
  });

  it('跨日或跨年仍先看时差，满一小时沿用原本的本地日期格式', () => {
    const midnight = at(2027, 1, 1, 0);
    expect(formatCardAge(midnight - 1, midnight)).toBe('刚刚');
    expect(formatCardAge(midnight - 180_000, midnight)).toBe('3 分钟前');
    expect(formatCardAge(midnight - 3_600_000, midnight)).toBe('昨天 23:00');
    expect(formatCardAge(at(2026, 10, 19, 9), NOW)).toBe('昨天 09:00');
    expect(formatCardAge(at(2026, 3, 5), NOW)).toBe('3月5日');
    expect(formatCardAge(at(2025, 12, 31), NOW)).toBe('2025年12月31日');
  });

  it('系统时间回拨后，未来记录即便相差不足一分钟也显示原时间', () => {
    expect(formatCardAge(NOW, NOW - 1)).toBe('15:30');
    expect(formatCardAge(NOW + 120_000, NOW)).toBe('15:32');
    expect(formatCardAge(at(2027, 1, 1), NOW)).toBe('2027年1月1日');
  });

  it('零是有效的纪元时间，不能将缺值隐式转换成零', () => {
    expect(formatCardAge(0, 0)).toBe('刚刚');
    expect(formatCardAge(null as unknown as number, NOW)).toBe('时间未知');
  });

  it.each([NaN, Infinity, -Infinity, 9e15, -9e15])('无效时间戳 %s 不参与时差计算', (bad) => {
    expect(formatCardAge(bad, NOW)).toBe('时间未知');
    expect(formatCardAge(NOW, bad)).toBe('时间未知');
  });
});

describe('卡片共享时钟', () => {
  it('200 条记录只挂一个分钟定时器，重新聚焦立即校时，最后一次退订释放资源', () => {
    vi.useFakeTimers({ now: NOW });
    const target = new EventTarget();
    const add = vi.spyOn(target, 'addEventListener');
    const remove = vi.spyOn(target, 'removeEventListener');
    vi.stubGlobal('window', target);
    const tick = vi.fn(() => formatCardAge(NOW));
    const unsubscribe: Array<() => void> = [];
    try {
      for (let i = 0; i < 200; i++) unsubscribe.push(subscribeCardClock(() => tick()));
      expect(vi.getTimerCount()).toBe(1);
      expect(add).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(59_999);
      expect(tick).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(tick).toHaveBeenCalledTimes(200);
      expect(tick).toHaveLastReturnedWith('1 分钟前');
      unsubscribe.splice(0, 199).forEach((stop) => stop());
      expect(vi.getTimerCount()).toBe(1);
      vi.setSystemTime(NOW + 180_000);
      target.dispatchEvent(new Event('focus'));
      expect(tick).toHaveBeenCalledTimes(201);
      expect(tick).toHaveLastReturnedWith('3 分钟前');
      unsubscribe.pop()!();
      expect(vi.getTimerCount()).toBe(0);
      expect(remove.mock.calls).toEqual(add.mock.calls);
      target.dispatchEvent(new Event('focus'));
      expect(tick).toHaveBeenCalledTimes(201);
    } finally {
      unsubscribe.forEach((stop) => stop());
      add.mockRestore();
      remove.mockRestore();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe('dayKeyOf', () => {
  it('输出 YYYY-MM-DD 且月日补零', () => {
    expect(dayKeyOf(at(2026, 1, 5))).toBe('2026-01-05');
    expect(dayKeyOf(at(2026, 12, 31, 23))).toBe('2026-12-31');
    // 同一天不同时刻必须是同一个 key，否则时间轴会把一天拆成两组。
    expect(dayKeyOf(at(2026, 10, 20, 0))).toBe(dayKeyOf(at(2026, 10, 20, 23)));
  });
});

describe('dayLabelOf', () => {
  it('今天 / 昨天 / 同年 / 跨年四种写法', () => {
    expect(dayLabelOf(at(2026, 10, 20, 0), NOW)).toBe('今天');
    expect(dayLabelOf(at(2026, 10, 19, 23), NOW)).toBe('昨天');
    expect(dayLabelOf(at(2026, 3, 5), NOW)).toBe('3月5日');
    expect(dayLabelOf(at(2025, 12, 31), NOW)).toBe('2025年12月31日');
  });
});

describe('groupByDay', () => {
  it('按首次出现顺序分组，组内保持传入顺序', () => {
    const items = [
      dto({ id: 'a', createdAt: at(2026, 10, 19, 9) }),
      dto({ id: 'b', createdAt: at(2026, 10, 20, 9) }),
      dto({ id: 'c', createdAt: at(2026, 10, 19, 18) }),
    ];

    const groups = groupByDay(items, NOW);

    // 组的先后顺序 = 首次出现顺序（不是按时间排序，列表已由 SQL 排好）。
    expect(groups.map((group) => group.key)).toEqual(['2026-10-19', '2026-10-20']);
    expect(groups.map((group) => group.label)).toEqual(['昨天', '今天']);
    expect(groups[0]!.items.map((item) => item.id)).toEqual(['a', 'c']);
    expect(groups[1]!.items.map((item) => item.id)).toEqual(['b']);
  });

  it('空列表返回空数组，不造空分组', () => {
    expect(groupByDay([], NOW)).toEqual([]);
  });
});
