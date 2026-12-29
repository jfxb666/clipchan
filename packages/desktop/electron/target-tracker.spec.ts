import { describe, expect, it } from 'vitest';
import { TargetTracker } from './target-tracker';

const SELF = 0x2002;

describe('TargetTracker.noteForeground（唤起时捕获的 pending 槽位）', () => {
  it('记下外部句柄 → consume 取到它，再取一次为 null（一次性消费）', () => {
    const t = new TargetTracker();
    t.noteForeground(0x1001, SELF);
    expect(t.consume()).toBe(0x1001);
    expect(t.consume()).toBeNull();
  });

  it('hwnd === selfHwnd → 视为无目标（粘回自己面板毫无意义）', () => {
    const t = new TargetTracker();
    t.noteForeground(SELF, SELF);
    expect(t.consume()).toBeNull();
  });

  it('非法句柄（0 / 负数 / 非整数）→ 清空 pending', () => {
    const t = new TargetTracker();
    t.noteForeground(0x1001, SELF);
    t.noteForeground(0, SELF);
    expect(t.consume()).toBeNull();

    t.noteForeground(0x1001, SELF);
    t.noteForeground(-1, SELF);
    expect(t.consume()).toBeNull();

    t.noteForeground(0x1001, SELF);
    t.noteForeground(1.5, SELF);
    expect(t.consume()).toBeNull();
  });
});

describe('TargetTracker.captureTarget（生产调用路径：show() 之前捕获）', () => {
  it('一次唤起后连续三次粘贴命中同一个外部窗口', async () => {
    const t = new TargetTracker({ foreground: { foreground: async () => 0x1001 } });
    expect(await t.captureTarget(SELF)).toBe('captured');
    expect(t.lastForeign()).toBe(0x1001);
    expect([t.consume(), t.consume(), t.consume()]).toEqual([0x1001, 0x1001, 0x1001]);
  });

  it('查到自己只清 pending，下一次外部捕获会替换旧目标', async () => {
    const values = [0x1001, 0x3003, SELF, 0x4004];
    const t = new TargetTracker({ foreground: { foreground: async () => values.shift() ?? 0 } });
    await t.captureTarget(SELF);
    await t.notePanelShown(SELF);
    expect(await t.captureTarget(SELF)).toBe('self');
    expect(t.consume()).toBe(0x3003);
    expect(await t.captureTarget(SELF)).toBe('captured');
    expect([t.consume(), t.consume()]).toEqual([0x4004, 0x4004]);
  });

  it('查到的是自己 → self，pending 保持为空', async () => {
    const t = new TargetTracker({ foreground: { foreground: async () => SELF } });
    expect(await t.captureTarget(SELF)).toBe('self');
    expect(t.consume()).toBeNull();
  });

  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('无效句柄 %s 不覆盖两槽', async (invalid) => {
    const values = [invalid, 0x1001, 0x3003, invalid];
    const t = new TargetTracker({ foreground: { foreground: async () => values.shift() ?? 0 } });
    expect(await t.captureTarget(SELF)).toBe('unavailable');
    expect(t.consume()).toBeNull();
    await t.captureTarget(SELF);
    await t.notePanelShown(SELF);
    expect(await t.captureTarget(SELF)).toBe('unavailable');
    expect(t.consume()).toBe(0x1001);
    expect(t.consume()).toBe(0x3003);
  });

  it('助手抛异常 / 没有来源 → unavailable，不抛异常', async () => {
    const thrown = new TargetTracker({
      foreground: {
        foreground: async () => {
          throw new Error('助手没了');
        },
      },
    });
    await expect(thrown.captureTarget(SELF)).resolves.toBe('unavailable');
    expect(thrown.consume()).toBeNull();

    const bare = new TargetTracker();
    await expect(bare.captureTarget(SELF)).resolves.toBe('unavailable');
    expect(bare.consume()).toBeNull();
  });
});

describe('TargetTracker.consume（一次优先目标，持续回退）', () => {
  it('优先返回 pending，其次回退 lastForeign', async () => {
    const t = new TargetTracker({ foreground: { foreground: async () => 0x3003 } });
    await t.notePanelShown(SELF);
    t.noteForeground(0x1001, SELF);
    expect(t.consume()).toBe(0x1001);
    expect(t.consume()).toBe(0x3003);
    expect(t.lastForeign()).toBe(0x3003);
  });

  it('仅靠面板失焦拿到的目标也支持重复粘贴', async () => {
    const t = new TargetTracker({ foreground: { foreground: async () => 0x3003 } });
    await t.notePanelShown(SELF);
    expect(t.consume()).toBe(0x3003);
    expect(t.consume()).toBe(0x3003);
  });

  it('两个槽位都空 → null', () => {
    const t = new TargetTracker();
    expect(t.consume()).toBeNull();
  });
});

describe('TargetTracker.notePanelShown（刷新 lastForeign）', () => {
  it('查到外部窗口 → 记下；查到 self / 0 / 非法句柄 → 保留旧值', async () => {
    const values = [0x3003, SELF, 0, -5];
    const t = new TargetTracker({ foreground: { foreground: async () => values.shift() ?? 0 } });
    await t.notePanelShown(SELF);
    expect(t.lastForeign()).toBe(0x3003);
    await t.notePanelShown(SELF); // self
    expect(t.lastForeign()).toBe(0x3003);
    await t.notePanelShown(SELF); // 0
    expect(t.lastForeign()).toBe(0x3003);
    await t.notePanelShown(SELF); // 负数
    expect(t.lastForeign()).toBe(0x3003);
  });

  it('lastForeign() 和 consume() 都保留最近的外部目标', async () => {
    const t = new TargetTracker({ foreground: { foreground: async () => 0x3003 } });
    await t.notePanelShown(SELF);
    expect(t.lastForeign()).toBe(0x3003);
    expect(t.lastForeign()).toBe(0x3003);
    expect(t.consume()).toBe(0x3003);
    expect(t.lastForeign()).toBe(0x3003);
  });

  it('没有 foreground 来源（助手不可用）时是 no-op 且不抛', async () => {
    const t = new TargetTracker();
    await expect(t.notePanelShown(SELF)).resolves.toBeUndefined();
    expect(t.lastForeign()).toBeNull();
  });

  it('前台查询抛异常时不抛、不记', async () => {
    const t = new TargetTracker({
      foreground: {
        foreground: async () => {
          throw new Error('助手没了');
        },
      },
    });
    await expect(t.notePanelShown(SELF)).resolves.toBeUndefined();
    expect(t.lastForeign()).toBeNull();
  });
});
