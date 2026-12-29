/**
 * 面板粘贴的**目标窗口跟踪**（spec §7.2「目标窗口」与 §7.2 末段）。
 *
 * 设计依据（照抄旧版 `legacy/src/MainForm.cs:818-828` 的语义，见 `legacy/src/PastePolicy.cs`）：
 * - 自动粘贴的目标默认是**唤起面板那一刻**的前台窗口（旧版 `_preWindow`）；
 * - 本次唤起的目标优先使用一次；连续粘贴时回退到最近的外部目标，
 *   每次投递仍由原生助手校验窗口是否有效、可见；
 * - 小组件常驻 / 关掉「失焦隐藏」时，「唤起那一刻」早就过去了，所以要额外维护
 *   `lastForeignForeground`：面板显示时与面板失焦时各查一次前台窗口，
 *   结果**不是 Clipchan 自己**的 hwnd 才记下来；
 * - 目标 = 唤起时记下的句柄；为空或等于自身 hwnd 时回退到 lastForeignForeground；
 *   两者都不可用 → `null`（上层返回 `{ok:false, reason:'no-target'}`，诚实回退）。
 *
 * 本文件不 import electron，可被 vitest 直接单测。
 */

/** 前台窗口查询的窄接口（`HelperClient.foreground()` 结构上就满足）。 */
export interface ForegroundSource {
  foreground(): Promise<number>;
}

export interface TargetTrackerDeps {
  /** 前台窗口查询来源；缺省时 `captureTarget` / `notePanelShown` 退化为 no-op（助手不可用的降级路径）。 */
  foreground?: ForegroundSource;
}

/**
 * 一次「唤起时捕获目标」的结果。
 *
 * ★ 为什么要把这三种情况分开报给上层：`unavailable`（超时 / 助手没了 / 查不到）绝不能
 *   顺手把已有目标清成 0；只有 `self` 才清空本次目标。
 */
export type CaptureOutcome = 'captured' | 'self' | 'unavailable';

/** 句柄是否是一个真实可用的窗口句柄（0 / 非整数 / 负数一律视为「没有」）。 */
function isHandle(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * 目标窗口跟踪器：`consume()` 只消费本次唤起的优先目标。
 *
 * 槽位：
 * - `pending`：唤起面板那一刻记下的前台窗口（旧版 `_preWindow`）；
 * - `lastForeign`：最近一次「不是 Clipchan 自己」的前台窗口（小组件 / 不隐藏场景用）。
 */
export class TargetTracker {
  private readonly foreground: ForegroundSource | null;

  private pending = 0;
  private lastForeignHwnd = 0;

  constructor(deps: TargetTrackerDeps = {}) {
    this.foreground = deps.foreground ?? null;
  }

  /**
   * 记下「唤起面板那一刻」的前台窗口。
   *
   * - 查不到（0 / 非法）→ 清空 pending（宁可没有目标，也不留陈旧句柄）；
   * - 等于自身 hwnd → 视为无目标（`PastePolicy.ShouldAttemptAutoPaste` 的
   *   `target == self` 分支：粘回自己面板毫无意义）。
   */
  noteForeground(hwnd: number, selfHwnd: number): void {
    if (!isHandle(hwnd)) {
      this.pending = 0;
      return;
    }
    if (isHandle(selfHwnd) && hwnd === selfHwnd) {
      this.pending = 0;
      return;
    }
    this.pending = hwnd;
  }

  /**
   * 唤起面板**之前**捕获目标窗口，同步更新优先目标与连续粘贴的回退目标。
   *
   * ★ 为什么必须在上层 `show()` 之前 await 这一下：面板一旦到前台，助手查到的 FG 就是
   *   面板自己（历史上就是这么把目标弄丢的）。查不到时**两个槽位都不动**，保留旧值。
   */
  async captureTarget(selfHwnd: number): Promise<CaptureOutcome> {
    const source = this.foreground;
    if (!source) return 'unavailable';
    let hwnd = 0;
    try {
      hwnd = await source.foreground();
    } catch {
      return 'unavailable';
    }
    if (!isHandle(hwnd)) return 'unavailable';
    if (isHandle(selfHwnd) && hwnd === selfHwnd) {
      this.noteForeground(hwnd, selfHwnd);
      return 'self';
    }
    this.noteForeground(hwnd, selfHwnd);
    this.lastForeignHwnd = hwnd;
    return 'captured';
  }

  /**
   * 面板显示 / 面板失焦时刷新 `lastForeignForeground`。
   *
   * 只在「查到了、且不是自己」时覆盖；查到的是自己或查询失败都保留上一次的值
   * （spec §7.2：结果不是 Clipchan 自己的 hwnd 就记下来）。
   * 永不抛异常 —— 助手不可用时只当作查不到。
   */
  async notePanelShown(selfHwnd: number): Promise<void> {
    const source = this.foreground;
    if (!source) return;
    let hwnd = 0;
    try {
      hwnd = await source.foreground();
    } catch {
      return;
    }
    if (!isHandle(hwnd)) return;
    if (isHandle(selfHwnd) && hwnd === selfHwnd) return;
    this.lastForeignHwnd = hwnd;
  }

  /** 首次投递优先用唤起时的目标，后续投递沿用最近的外部前台窗口。 */
  consume(): number | null {
    const pending = this.pending;
    this.pending = 0;
    return isHandle(pending) ? pending : this.lastForeign();
  }

  /** 看一眼当前记下的外部前台窗口（只读，不清空）；没有则 null。 */
  lastForeign(): number | null {
    return isHandle(this.lastForeignHwnd) ? this.lastForeignHwnd : null;
  }
}
