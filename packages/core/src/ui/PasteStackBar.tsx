import { ArrowDownUp, ClipboardPaste, Layers, SkipForward, X } from 'lucide-react';
import {
  canAdvanceStack,
  formatQueuePreview,
  stackBarOwnsKey,
  stackCountLabel,
  stackOrderLabel,
  toggleStackOrder,
  type StackBarOrder,
} from './pasteStackBarLogic';

export interface PasteStackBarProps {
  count: number;
  order: StackBarOrder;
  /** 宿主按当前顺序传入下一条的短摘要，不传原始文件路径。 */
  nextPreview?: string;
  busy?: boolean;
  onOrderChange: (order: StackBarOrder) => void;
  onPasteNext: () => void;
  onSkip: () => void;
  onClear: () => void;
}

export function PasteStackBar({
  count, order, nextPreview = '', busy, onOrderChange, onPasteNext, onSkip, onClear,
}: PasteStackBarProps) {
  const empty = !canAdvanceStack(count);
  const summary = empty ? '选择记录加入队列' : '下一条 · ' + (formatQueuePreview(nextPreview) || '暂无预览');
  const nextOrder = toggleStackOrder(order);
  const disabled = !canAdvanceStack(count, busy);
  return (
    <section
      aria-label="顺序粘贴队列"
      aria-busy={busy}
      className="cc-no-drag flex flex-wrap items-center gap-pane rounded-card border border-line bg-primary-soft px-tight py-[6px] text-[12px] text-ink"
      onKeyDown={(event) => {
        if (stackBarOwnsKey(event.key)) event.stopPropagation();
      }}
    >
      <span className="inline-flex items-center gap-[4px] font-semibold" role="status">
        <Layers size={15} aria-hidden />
        {stackCountLabel(count)}
      </span>
      <button
        type="button"
        className="cc-control bg-surface text-ink shadow-card"
        title={'切换到' + stackOrderLabel(nextOrder)}
        disabled={busy}
        onClick={() => onOrderChange(nextOrder)}
      >
        <ArrowDownUp size={13} aria-hidden />
        {stackOrderLabel(order)}
      </button>
      <span className="min-w-[96px] flex-1 truncate" title={summary}>{summary}</span>
      <div className="flex flex-wrap items-center gap-[4px]">
        <button
          type="button"
          className="cc-control bg-primary font-semibold text-on-primary"
          disabled={disabled}
          onClick={onPasteNext}
        >
          <ClipboardPaste size={14} aria-hidden />
          {busy ? '正在粘贴…' : '粘贴下一条'}
        </button>
        <button type="button" className="cc-control bg-transparent text-ink" disabled={disabled} onClick={onSkip}>
          <SkipForward size={14} aria-hidden />
          跳过当前
        </button>
        <button
          type="button"
          className="cc-control bg-surface text-danger-ink"
          disabled={busy}
          onClick={onClear}
        >
          <X size={14} aria-hidden />
          清空退出
        </button>
      </div>
    </section>
  );
}
