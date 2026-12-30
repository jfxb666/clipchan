import { ArrowLeft, Ghost, Minus, X } from 'lucide-react';
import type { AppMode, View } from '../state/store';
import { formatRemaining } from './util';

const TITLES: Record<View, string> = {
  list: '剪贴板酱',
  settings: '设置',
  wordcloud: '今日词云',
  optimize: '提示词优化',
  assist: 'AI 助手',
  trash: '回收站',
  snippets: '片段',
  organize: '整理',
};

/**
 * 高度与 ResizeHandles 的上边距一致。按钮独立于窗口拖动区。
 * 小组件最窄 240px，优先保留倒计时和窗口操作的完整热区。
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
  return (
    <header className="cc-drag flex h-[38px] shrink-0 items-center gap-micro border-b border-line bg-bg pl-snug pr-tight shadow-edge sm:gap-tight sm:pl-base">
      {view !== 'list' ? (
        <button
          type="button"
          onClick={onBack}
          title="返回列表"
          aria-label="返回列表"
          className="cc-no-drag inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-micro rounded-[7px] text-[12px] text-ink-2 hover:bg-surface-2 hover:text-ink motion-safe:transition-colors motion-safe:duration-150 sm:px-tight"
        >
          <ArrowLeft size={14} strokeWidth={1.75} aria-hidden />
          <span className="hidden sm:inline">返回列表</span>
        </button>
      ) : null}
      <div className="flex min-w-0 flex-1 items-center gap-tight">
        <h1 className="truncate text-[13px] font-semibold text-ink">{TITLES[view]}</h1>
        {mode === 'widget' ? (
          <span className={ghostActive ? 'sr-only' : 'shrink-0 text-[11px] text-ink-3'}>小组件</span>
        ) : null}
      </div>

      {ghostActive ? (
        <span
          className="cc-no-drag inline-flex h-6 shrink-0 items-center gap-micro whitespace-nowrap rounded-full bg-accent-soft px-tight text-[12px] font-medium tabular-nums text-danger"
          title="幽灵模式中，复制的任何内容都不会被记录，也不会在结束后补录"
        >
          <Ghost size={14} aria-hidden />
          <span className="sr-only sm:not-sr-only">幽灵模式 · 剩余</span>
          {formatRemaining(ghostRemainingMs)}
        </span>
      ) : null}

      <div className="flex shrink-0 items-center gap-0.5 text-ink-2">
        <button
          type="button"
          title="最小化"
          onClick={onHide}
          aria-label="最小化"
          className="cc-no-drag flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-surface-2 hover:text-ink motion-safe:transition-colors motion-safe:duration-150 sm:w-10"
        >
          <Minus size={16} strokeWidth={1.5} aria-hidden />
        </button>
        <button
          type="button"
          title="隐藏到托盘"
          onClick={onClose}
          aria-label="隐藏到托盘"
          className="cc-no-drag flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-accent-soft hover:text-danger motion-safe:transition-colors motion-safe:duration-150 sm:w-10"
        >
          <X size={16} strokeWidth={1.5} aria-hidden />
        </button>
      </div>
    </header>
  );
}
