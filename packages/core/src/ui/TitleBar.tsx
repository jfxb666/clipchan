import { Minus, X } from 'lucide-react';
import type { AppMode, View } from '../state/store';
import { formatRemaining } from './util';

/**
 * 自定义标题栏（spec §6.3 / §6.8）。
 * 左侧应用名 + 幽灵模式常驻状态点，右侧最小化 / 关闭（关闭 = 隐藏到托盘）。
 * 整条可拖动（.cc-drag），里面的按钮必须 .cc-no-drag。
 */
export function TitleBar({
  view,
  mode,
  ghostActive,
  ghostRemainingMs,
  onBack,
  onHide,
  onClose,
}: {
  view: View;
  mode: AppMode;
  ghostActive: boolean;
  ghostRemainingMs: number;
  onBack: () => void;
  onHide: () => void;
  onClose: () => void;
}) {
  const title =
    view === 'settings'
      ? '设置'
      : view === 'wordcloud'
        ? '今日词云'
        : view === 'optimize'
          ? '优化提示词'
          : view === 'assist'
            ? 'AI 助手'
            : view === 'trash'
              ? '回收站'
              : view === 'snippets'
                ? '片段'
                : '剪贴板酱';
  return (
    <header className="cc-drag flex h-[38px] shrink-0 items-center gap-tight border-b border-line px-base">
      <div className="flex min-w-0 items-center gap-tight">
        <span className="text-[13px] font-semibold text-ink">{title}</span>
        {view !== 'list' ? (
          <button
            type="button"
            onClick={onBack}
            className="cc-no-drag min-h-[24px] shrink-0 rounded-button px-tight text-[12px] text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            返回列表
          </button>
        ) : null}
        {mode === 'widget' ? <span className="text-[11px] text-ink-3">小组件</span> : null}
      </div>

      <div className="flex-1" />

      {/* 幽灵模式：常驻状态点与剩余时间（spec §6.8） */}
      {ghostActive ? (
        <span
          className="cc-no-drag flex shrink-0 items-center gap-tight rounded-full bg-accent-soft px-tight py-micro text-[12px] leading-[16px] text-danger"
          title="幽灵模式中，复制的任何内容都不会被记录，也不会在结束后补录"
        >
          <span className="h-[7px] w-[7px] rounded-full bg-danger" aria-hidden />
          幽灵模式 · 剩余 {formatRemaining(ghostRemainingMs)}
        </span>
      ) : null}

      <button
        type="button"
        title="最小化"
        onClick={onHide}
        aria-label="最小化"
        className="cc-no-drag flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-button text-ink-2 hover:bg-surface-2 hover:text-ink"
      >
        <Minus size={14} aria-hidden />
      </button>
      <button
        type="button"
        title="隐藏到托盘"
        onClick={onClose}
        aria-label="隐藏到托盘"
        className="cc-no-drag flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-button text-ink-2 hover:bg-accent-soft hover:text-danger"
      >
        <X size={14} aria-hidden />
      </button>
    </header>
  );
}
