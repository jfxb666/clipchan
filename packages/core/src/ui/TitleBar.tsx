import { ArrowLeft, Cloud, Minus, X } from 'lucide-react';
import type { AppMode, View } from '../state/store';
import { cn, formatRemaining } from './util';

const titles: Record<View, string> = {
  list: '历史', settings: '设置', wordcloud: '今日词云', optimize: 'AI 工坊',
  assist: 'AI 工坊', trash: '回收站', snippets: '片段', organize: '整理',
};

export function TitleBar({
  view, mode, ghostActive, ghostRemainingMs, onBack, onHide, onClose,
  favorite, onSwitchAi, onOpenWordCloud,
}: {
  view: View;
  mode: AppMode;
  ghostActive: boolean;
  ghostRemainingMs: number;
  onBack: () => void;
  onHide: () => void;
  onClose: () => void;
  favorite?: boolean;
  onSwitchAi?: (next: 'optimize' | 'assist') => void;
  onOpenWordCloud?: () => void;
}) {
  const widget = mode === 'widget';
  const title = widget ? '小组件' : view === 'list' && favorite ? '收藏' : titles[view];
  const tool = 'cc-no-drag shrink-0 rounded-button p-[6px] text-ink-2 hover:bg-surface-2 hover:text-ink';
  return (
    <header className="cc-drag flex h-[36px] shrink-0 items-center gap-tight border-b border-line bg-surface px-snug text-[12px]">
      {!widget && view !== 'list' && (
        <button type="button" title="返回列表" aria-label="返回列表" onClick={onBack} className={tool}>
          <ArrowLeft size={14} aria-hidden />
        </button>
      )}
      <span className="truncate font-semibold text-ink">{widget ? title : '剪贴板酱 · ' + title}</span>
      {!widget && (view === 'optimize' || view === 'assist') && onSwitchAi && (
        <div className="cc-no-drag flex shrink-0 items-center rounded-full bg-surface-2 p-[2px] text-[11px]">
          {(['optimize', 'assist'] as const).map((next) => (
            <button
              key={next}
              type="button"
              aria-pressed={view === next}
              disabled={view === next}
              onClick={() => onSwitchAi(next)}
              className={cn('rounded-full px-snug py-[3px]', view === next ? 'bg-surface text-ink shadow-card' : 'text-ink-2')}
            >
              {next === 'optimize' ? '提示词优化' : 'AI 助手'}
            </button>
          ))}
        </div>
      )}
      {!widget && view === 'organize' && onOpenWordCloud && (
        <button type="button" className="cc-no-drag cc-control bg-surface-2 text-ink" onClick={onOpenWordCloud}>
          <Cloud size={14} aria-hidden />今日词云
        </button>
      )}
      <div className="flex-1" />
      {ghostActive && (
        <span className="cc-no-drag flex shrink-0 items-center gap-[4px] rounded-full bg-accent-soft px-tight py-[3px] text-[11px] text-ink"
          title="幽灵模式中，暂停记录，结束后也不会补录">
          <span className="h-[7px] w-[7px] rounded-full bg-accent" />
          幽灵 · {formatRemaining(ghostRemainingMs)}
        </span>
      )}
      <button type="button" className={tool} title="最小化" aria-label="最小化" onClick={onHide}>
        <Minus size={14} aria-hidden />
      </button>
      <button type="button" className={tool} title="隐藏到托盘" aria-label="隐藏到托盘" onClick={onClose}>
        <X size={14} aria-hidden />
      </button>
    </header>
  );
}
